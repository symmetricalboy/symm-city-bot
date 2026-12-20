"""
Telegram OpenID Connect (OIDC) Web Login & Persistent Web Session Auth (`/api/auth/*`).

Supports standalone browser access at `https://symm.city` outside the Telegram client wrapper via:
  1. Official Telegram Login OIDC JS library (`telegram-login.js` -> signed `id_token` verification)
  2. Standard OIDC Authorization Code + PKCE (`S256`) flow (`https://oauth.telegram.org/auth` ->
     server-side `POST https://oauth.telegram.org/token` with HTTP Basic `client_id:client_secret`)
  3. Cryptographic JWT signature & claims verification against `https://oauth.telegram.org/.well-known/jwks.json`
     across RS256, ES256, EdDSA (Ed25519), and ES256K (secp256k1)
  4. HMAC-SHA256 signed persistent web session tokens (`websess:<payload>.<sig>`) accepted across all
     Mini App REST APIs and real-time WebSockets.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import time
from typing import Any
from urllib.parse import urlparse

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, ed25519, padding, rsa
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from fastapi import APIRouter, HTTPException
import httpx
from pydantic import BaseModel, Field

from database import db

logger = logging.getLogger(__name__)

TELEGRAM_OIDC_ISSUER = "https://oauth.telegram.org"
TELEGRAM_OIDC_AUTH_URL = "https://oauth.telegram.org/auth"
TELEGRAM_OIDC_TOKEN_URL = "https://oauth.telegram.org/token"
TELEGRAM_OIDC_JWKS_URL = "https://oauth.telegram.org/.well-known/jwks.json"

WEB_SESSION_PREFIX = "websess:"
WEB_SESSION_TTL_SECONDS = 30 * 86400  # 30 days
JWKS_CACHE_TTL_SECONDS = 3600

oidc_auth_router = APIRouter(prefix="/api/auth", tags=["auth"])

_jwks_cache: dict[str, Any] = {"fetched_at": 0.0, "keys": []}


def _b64url_decode(data: str) -> bytes:
    padded = data + "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode(padded.encode("ascii"))


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def get_oidc_client_id() -> str:
    return (os.getenv("TELEGRAM_OIDC_CLIENT_ID") or "").strip()


def get_oidc_client_secret() -> str:
    return (os.getenv("TELEGRAM_OIDC_CLIENT_SECRET") or "").strip()


def _get_web_session_signing_key() -> bytes:
    secret = get_oidc_client_secret() or (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
    if not secret:
        raise RuntimeError("Missing TELEGRAM_OIDC_CLIENT_SECRET / TELEGRAM_BOT_TOKEN for session signing.")
    return hmac.new(
        b"SymmCityWebSessionKeyV1",
        secret.encode("utf-8"),
        hashlib.sha256,
    ).digest()


def mint_web_session_token(
    *,
    user_id: int,
    display_name: str,
    username: str | None = None,
    picture: str | None = None,
    ttl_seconds: int = WEB_SESSION_TTL_SECONDS,
) -> str:
    now = int(time.time())
    payload = {
        "v": 1,
        "uid": int(user_id),
        "name": (display_name or f"User {user_id}").strip()[:120],
        "uname": (username or "").strip().lstrip("@")[:64] or None,
        "pic": (picture or "").strip()[:400] or None,
        "iat": now,
        "exp": now + int(ttl_seconds),
    }
    payload_b64 = _b64url_encode(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    )
    key = _get_web_session_signing_key()
    sig_hex = hmac.new(key, payload_b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{WEB_SESSION_PREFIX}{payload_b64}.{sig_hex}"


def verify_web_session_token(raw_token: str) -> dict[str, Any]:
    if not raw_token or not raw_token.startswith(WEB_SESSION_PREFIX):
        raise HTTPException(status_code=401, detail="Malformed web session token.")

    body = raw_token[len(WEB_SESSION_PREFIX) :]
    if "." not in body:
        raise HTTPException(status_code=401, detail="Malformed web session signature.")
    payload_b64, received_sig = body.rsplit(".", 1)
    if not payload_b64 or not received_sig:
        raise HTTPException(status_code=401, detail="Invalid web session token format.")

    try:
        key = _get_web_session_signing_key()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail="Server auth signing key not configured.") from exc

    expected_sig = hmac.new(key, payload_b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected_sig, received_sig):
        raise HTTPException(status_code=401, detail="Invalid web session signature — please log in again.")

    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Corrupted web session payload.") from exc

    now = int(time.time())
    exp = int(payload.get("exp") or 0)
    if exp <= now:
        raise HTTPException(
            status_code=401,
            detail="Your Telegram web login expired — please sign in again.",
        )

    uid = int(payload["uid"])
    return {
        "user_id": uid,
        "display_name": payload.get("name") or payload.get("uname") or f"User {uid}",
        "username": payload.get("uname"),
        "picture": payload.get("pic"),
        "auth_source": "web_oidc",
    }


def _build_public_key_from_jwk(jwk: dict[str, Any]):
    kty = jwk.get("kty")
    if kty == "RSA":
        n_int = int.from_bytes(_b64url_decode(jwk["n"]), "big")
        e_int = int.from_bytes(_b64url_decode(jwk["e"]), "big")
        return rsa.RSAPublicNumbers(e_int, n_int).public_key()
    if kty == "EC":
        crv_name = jwk.get("crv")
        if crv_name == "P-256":
            curve: ec.EllipticCurve = ec.SECP256R1()
        elif crv_name == "secp256k1":
            curve = ec.SECP256K1()
        else:
            raise ValueError(f"Unsupported EC curve in JWK: {crv_name}")
        x_int = int.from_bytes(_b64url_decode(jwk["x"]), "big")
        y_int = int.from_bytes(_b64url_decode(jwk["y"]), "big")
        return ec.EllipticCurvePublicNumbers(x_int, y_int, curve).public_key()
    if kty == "OKP" and jwk.get("crv") == "Ed25519":
        return ed25519.Ed25519PublicKey.from_public_bytes(_b64url_decode(jwk["x"]))
    raise ValueError(f"Unsupported JWK key type: {kty}")


def _verify_jws_with_jwk(
    *,
    jwk: dict[str, Any],
    alg: str,
    signing_input: bytes,
    signature: bytes,
) -> None:
    pub_key = _build_public_key_from_jwk(jwk)
    if alg == "RS256" and isinstance(pub_key, rsa.RSAPublicKey):
        pub_key.verify(signature, signing_input, padding.PKCS1v15(), hashes.SHA256())
        return
    if alg in ("ES256", "ES256K") and isinstance(pub_key, ec.EllipticCurvePublicKey):
        if len(signature) != 64:
            raise ValueError("Invalid ECDSA JWS signature length.")
        r_int = int.from_bytes(signature[:32], "big")
        s_int = int.from_bytes(signature[32:], "big")
        der_sig = encode_dss_signature(r_int, s_int)
        pub_key.verify(der_sig, signing_input, ec.ECDSA(hashes.SHA256()))
        return
    if alg == "EdDSA" and isinstance(pub_key, ed25519.Ed25519PublicKey):
        pub_key.verify(signature, signing_input)
        return
    raise ValueError(f"Algorithm {alg} incompatible with JWK key type.")


async def _get_telegram_jwks(*, force_refresh: bool = False) -> list[dict[str, Any]]:
    now = time.time()
    if (
        not force_refresh
        and _jwks_cache["keys"]
        and (now - float(_jwks_cache["fetched_at"])) < JWKS_CACHE_TTL_SECONDS
    ):
        return _jwks_cache["keys"]

    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(TELEGRAM_OIDC_JWKS_URL)
        resp.raise_for_status()
        data = resp.json()

    keys = data.get("keys")
    if not isinstance(keys, list) or not keys:
        raise RuntimeError("Telegram OIDC JWKS endpoint returned no keys.")
    _jwks_cache["keys"] = keys
    _jwks_cache["fetched_at"] = now
    return keys


async def verify_telegram_oidc_id_token(
    id_token: str,
    *,
    expected_nonce: str | None = None,
) -> dict[str, Any]:
    client_id = get_oidc_client_id()
    if not client_id:
        raise HTTPException(
            status_code=500,
            detail="Telegram OIDC Client ID is not configured on the server.",
        )

    parts = (id_token or "").strip().split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=401, detail="Malformed OIDC ID token.")

    header_b64, payload_b64, sig_b64 = parts
    try:
        header = json.loads(_b64url_decode(header_b64).decode("utf-8"))
        claims = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        signature = _b64url_decode(sig_b64)
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Could not decode OIDC ID token.") from exc

    alg = str(header.get("alg") or "")
    kid = header.get("kid")
    if alg not in {"RS256", "ES256", "EdDSA", "ES256K"}:
        raise HTTPException(status_code=401, detail=f"Unsupported OIDC signing algorithm: {alg}")

    keys = await _get_telegram_jwks(force_refresh=False)
    candidates = [k for k in keys if (not kid or k.get("kid") == kid)]
    if not candidates:
        keys = await _get_telegram_jwks(force_refresh=True)
        candidates = [k for k in keys if (not kid or k.get("kid") == kid)] or keys

    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    verified = False
    for jwk in candidates:
        try:
            _verify_jws_with_jwk(
                jwk=jwk,
                alg=alg,
                signing_input=signing_input,
                signature=signature,
            )
            verified = True
            break
        except Exception:
            continue

    if not verified:
        raise HTTPException(status_code=401, detail="Invalid Telegram OIDC ID token signature.")

    iss = str(claims.get("iss") or "").rstrip("/")
    if iss != TELEGRAM_OIDC_ISSUER:
        raise HTTPException(status_code=401, detail="Invalid OIDC token issuer.")

    aud = claims.get("aud")
    aud_list = [str(a) for a in aud] if isinstance(aud, list) else [str(aud or "")]
    if str(client_id) not in aud_list:
        raise HTTPException(status_code=401, detail="OIDC token audience mismatch.")

    now = int(time.time())
    exp = int(claims.get("exp") or 0)
    iat = int(claims.get("iat") or 0)
    if exp <= now - 60:
        raise HTTPException(status_code=401, detail="OIDC ID token has expired.")
    if iat > now + 300:
        raise HTTPException(status_code=401, detail="OIDC ID token issued in the future.")

    if expected_nonce:
        token_nonce = str(claims.get("nonce") or "")
        if not token_nonce or not hmac.compare_digest(token_nonce, expected_nonce):
            raise HTTPException(status_code=401, detail="OIDC nonce mismatch.")

    raw_uid = claims.get("id") if claims.get("id") is not None else claims.get("sub")
    if raw_uid is None or not str(raw_uid).lstrip("-").isdigit():
        raise HTTPException(status_code=401, detail="OIDC ID token missing numeric Telegram user ID.")
    uid = int(raw_uid)
    if uid <= 0:
        raise HTTPException(status_code=401, detail="Invalid Telegram user ID in OIDC token.")

    full_name = (
        str(claims.get("name") or "").strip()
        or " ".join(
            p
            for p in [
                str(claims.get("given_name") or "").strip(),
                str(claims.get("family_name") or "").strip(),
            ]
            if p
        ).strip()
        or str(claims.get("preferred_username") or "").strip()
        or f"User {uid}"
    )
    username = str(claims.get("preferred_username") or "").strip().lstrip("@") or None
    picture = str(claims.get("picture") or "").strip() or None

    return {
        "user_id": uid,
        "display_name": full_name,
        "username": username,
        "picture": picture,
    }


def _is_allowed_redirect_uri(redirect_uri: str) -> bool:
    try:
        parsed = urlparse(redirect_uri)
    except Exception:
        return False
    if parsed.scheme not in {"https", "http"} or not parsed.netloc:
        return False
    host = (parsed.hostname or "").lower()
    if host in {"symm.city", "www.symm.city", "localhost", "127.0.0.1"}:
        return True
    if host.endswith(".up.railway.app"):
        return True
    configured = (os.getenv("MINI_APP_URL") or "").strip()
    if configured:
        cfg_host = (urlparse(configured).hostname or "").lower()
        if cfg_host and host == cfg_host:
            return True
    return False


async def _finalize_web_login(user_info: dict[str, Any]) -> dict[str, Any]:
    uid = int(user_info["user_id"])
    disp = user_info["display_name"]
    uname = user_info.get("username")
    if db.pool:
        try:
            await db.update_user_display_name(uid, disp, uname)
        except Exception as exc:
            logger.warning("Could not update user display name on OIDC login: %s", exc)

    session_token = mint_web_session_token(
        user_id=uid,
        display_name=disp,
        username=uname,
        picture=user_info.get("picture"),
    )
    return {
        "ok": True,
        "session_token": session_token,
        "user": user_info,
    }


class OidcIdTokenLoginRequest(BaseModel):
    id_token: str = Field(min_length=20, max_length=12000)
    expected_nonce: str | None = Field(default=None, max_length=256)


class OidcCodeExchangeRequest(BaseModel):
    code: str = Field(min_length=4, max_length=4096)
    redirect_uri: str = Field(min_length=8, max_length=512)
    code_verifier: str | None = Field(default=None, max_length=256)
    expected_nonce: str | None = Field(default=None, max_length=256)


@oidc_auth_router.get("/config")
async def get_auth_config():
    cid = get_oidc_client_id()
    return {
        "ok": True,
        "oidc_enabled": bool(cid),
        "client_id": cid or None,
        "authorization_endpoint": TELEGRAM_OIDC_AUTH_URL,
        "scopes": ["openid", "profile"],
        "chat_url": "https://t.me/symmcity",
    }


@oidc_auth_router.post("/oidc/id-token")
async def login_with_oidc_id_token(req: OidcIdTokenLoginRequest):
    user_info = await verify_telegram_oidc_id_token(
        req.id_token,
        expected_nonce=req.expected_nonce,
    )
    return await _finalize_web_login(user_info)


@oidc_auth_router.post("/oidc/exchange")
async def exchange_oidc_authorization_code(req: OidcCodeExchangeRequest):
    client_id = get_oidc_client_id()
    client_secret = get_oidc_client_secret()
    if not client_id or not client_secret:
        raise HTTPException(
            status_code=500,
            detail="Telegram OIDC credentials are not configured on the server.",
        )

    if not _is_allowed_redirect_uri(req.redirect_uri):
        raise HTTPException(status_code=400, detail="Disallowed redirect_uri.")

    basic_raw = f"{client_id}:{client_secret}".encode("utf-8")
    basic_b64 = base64.b64encode(basic_raw).decode("ascii")

    form_data: dict[str, str] = {
        "grant_type": "authorization_code",
        "code": req.code.strip(),
        "redirect_uri": req.redirect_uri.strip(),
        "client_id": client_id,
    }
    if req.code_verifier:
        form_data["code_verifier"] = req.code_verifier.strip()

    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(
                TELEGRAM_OIDC_TOKEN_URL,
                data=form_data,
                headers={
                    "Authorization": f"Basic {basic_b64}",
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Accept": "application/json",
                },
            )
    except Exception as exc:
        logger.error("Telegram OIDC token request failed: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="Could not reach Telegram OIDC token server.",
        ) from exc

    if resp.status_code >= 400:
        detail_msg = "Telegram OIDC code exchange failed."
        try:
            err_json = resp.json()
            err_desc = err_json.get("error_description") or err_json.get("error")
            if err_desc:
                detail_msg = f"Telegram OIDC error: {err_desc}"
        except Exception:
            pass
        raise HTTPException(status_code=401, detail=detail_msg)

    token_payload = resp.json()
    id_token = token_payload.get("id_token")
    if not id_token or not isinstance(id_token, str):
        raise HTTPException(status_code=401, detail="Telegram OIDC response did not include an id_token.")

    user_info = await verify_telegram_oidc_id_token(
        id_token,
        expected_nonce=req.expected_nonce,
    )
    return await _finalize_web_login(user_info)
