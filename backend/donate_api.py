"""
FastAPI Backend for symm.city Store Donations via Stripe Checkout (`/api/donate/*`).

Allows citizens to donate any whole US dollar amount via Stripe Checkout and awards
a thank-you gift of 10,000 CXP per whole dollar donated, backed by an idempotent
PostgreSQL ledger (`stripe_donations`) and verified both on Checkout return
(`/api/donate/verify`) and via Stripe Webhook (`/api/donate/webhook`).
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import time
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Request
import httpx
from pydantic import BaseModel, Field

from achievements_engine import schedule_achievement_check
from database import db
from group_announcer import announce_stripe_donation, schedule_group_announcement
from triad_api import get_authenticated_user, get_mini_app_url

logger = logging.getLogger(__name__)

donate_router = APIRouter(prefix="/api/donate", tags=["donate"])

STRIPE_API_BASE = "https://api.stripe.com/v1"
CXP_PER_DOLLAR = 10_000
MIN_DONATION_USD = 1
MAX_DONATION_USD = 1_000


def _get_stripe_secret_key() -> str:
    return (os.getenv("STRIPE_SECRET_KEY") or "").strip()


def _get_stripe_publishable_key() -> str:
    return (os.getenv("STRIPE_PUBLISHABLE_KEY") or "").strip()


def _get_stripe_webhook_secret() -> str:
    return (os.getenv("STRIPE_WEBHOOK_SECRET") or "").strip()


def _is_stripe_live_mode(secret_key: str) -> bool:
    return secret_key.startswith("sk_live_") or secret_key.startswith("rk_live_")


def _resolve_return_origin(requested_origin: str | None) -> str:
    """Restrict Stripe redirect origins to known symm.city origins."""
    default_url = (get_mini_app_url() or "https://symm.city").rstrip("/")
    allowed_hosts = {"symm.city", "www.symm.city"}
    try:
        parsed_default = urlparse(default_url)
        if parsed_default.hostname:
            allowed_hosts.add(parsed_default.hostname.lower())
    except Exception:
        pass

    if requested_origin:
        try:
            parsed = urlparse(requested_origin.strip())
            host = (parsed.hostname or "").lower()
            if parsed.scheme in ("https", "http") and (
                host in allowed_hosts or host in ("localhost", "127.0.0.1")
            ):
                port_part = f":{parsed.port}" if parsed.port else ""
                return f"{parsed.scheme}://{host}{port_part}"
        except Exception:
            pass

    return default_url


def _verify_stripe_webhook_signature(
    payload_bytes: bytes, sig_header: str, webhook_secret: str
) -> bool:
    if not sig_header or not webhook_secret:
        return False
    parts: dict[str, list[str]] = {}
    for item in sig_header.split(","):
        if "=" in item:
            k, v = item.split("=", 1)
            parts.setdefault(k.strip(), []).append(v.strip())
    timestamps = parts.get("t") or []
    signatures = parts.get("v1") or []
    if not timestamps or not signatures:
        return False
    try:
        ts = int(timestamps[0])
    except ValueError:
        return False
    # Allow 5-minute clock skew
    if abs(int(time.time()) - ts) > 300:
        return False
    signed_payload = f"{ts}.".encode("utf-8") + payload_bytes
    expected = hmac.new(
        webhook_secret.encode("utf-8"),
        signed_payload,
        hashlib.sha256,
    ).hexdigest()
    return any(hmac.compare_digest(expected, sig) for sig in signatures)


async def _fetch_stripe_checkout_session(
    session_id: str, secret_key: str
) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(
            f"{STRIPE_API_BASE}/checkout/sessions/{session_id}",
            headers={"Authorization": f"Bearer {secret_key}"},
        )
    try:
        data = resp.json()
    except Exception:
        data = {}
    if resp.status_code != 200:
        err_msg = (data.get("error") or {}).get("message") or f"Stripe HTTP {resp.status_code}"
        raise HTTPException(status_code=502, detail=f"Stripe verification error: {err_msg}")
    return data


async def _fulfill_paid_checkout_session(
    session_data: dict[str, Any],
    *,
    expected_user_id: int | None = None,
) -> dict[str, Any]:
    session_id = str(session_data.get("id") or "").strip()
    if not session_id:
        raise HTTPException(status_code=400, detail="Missing Stripe session ID.")

    payment_status = str(session_data.get("payment_status") or "").lower()
    if payment_status != "paid":
        return {
            "ok": True,
            "paid": False,
            "already_completed": False,
            "status": payment_status or "unpaid",
            "amount_usd": 0,
            "cxp_reward": 0,
            "new_cxp": None,
        }

    metadata = session_data.get("metadata") or {}
    meta_uid_raw = metadata.get("user_id") or session_data.get("client_reference_id")
    try:
        owner_user_id = int(meta_uid_raw)
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=400, detail="Donation session is missing citizen metadata."
        )

    if expected_user_id is not None and owner_user_id != expected_user_id:
        raise HTTPException(
            status_code=403,
            detail="This donation checkout session belongs to another citizen.",
        )

    amount_total_cents = int(session_data.get("amount_total") or 0)
    amount_usd = max(1, amount_total_cents // 100)
    cxp_reward = amount_usd * CXP_PER_DOLLAR
    livemode = bool(session_data.get("livemode", False))
    if _is_stripe_live_mode(_get_stripe_secret_key()) and not livemode:
        raise HTTPException(
            status_code=400,
            detail="Test-mode Stripe session cannot credit CXP in live mode.",
        )

    result = await db.complete_stripe_donation(
        session_id=session_id,
        user_id=owner_user_id,
        amount_usd=amount_usd,
        cxp_reward=cxp_reward,
        livemode=livemode,
    )

    if not result["already_completed"]:
        user_row = await db.get_user(owner_user_id)
        display_name = (
            (user_row.get("display_name") if user_row else None)
            or (user_row.get("username") if user_row else None)
            or f"Citizen {owner_user_id}"
        )
        schedule_group_announcement(
            announce_stripe_donation(
                display_name=display_name,
                amount_usd=result["amount_usd"],
                cxp_reward=result["cxp_reward"],
                livemode=livemode,
            )
        )
        schedule_achievement_check(owner_user_id)

    return {
        "ok": True,
        "paid": True,
        "already_completed": bool(result["already_completed"]),
        "status": "completed",
        "amount_usd": int(result["amount_usd"]),
        "cxp_reward": int(result["cxp_reward"]),
        "new_cxp": int(result["new_cxp"]),
    }


class CreateDonationCheckoutRequest(BaseModel):
    amount_usd: int = Field(ge=MIN_DONATION_USD, le=MAX_DONATION_USD)
    return_origin: str | None = Field(default=None, max_length=200)


class VerifyDonationRequest(BaseModel):
    session_id: str = Field(min_length=8, max_length=128)


@donate_router.get("/status")
async def get_donate_status(user: dict[str, Any] = Depends(get_authenticated_user)):
    user_id = int(user["user_id"])
    secret_key = _get_stripe_secret_key()
    pub_key = _get_stripe_publishable_key()
    configured = bool(secret_key)
    livemode = _is_stripe_live_mode(secret_key) if configured else False
    history = await db.get_user_stripe_donations(user_id, limit=15)

    return {
        "ok": True,
        "configured": configured,
        "livemode": livemode,
        "publishable_key": pub_key,
        "cxp_per_dollar": CXP_PER_DOLLAR,
        "min_usd": MIN_DONATION_USD,
        "max_usd": MAX_DONATION_USD,
        "total_usd": history["total_usd"],
        "total_cxp": history["total_cxp"],
        "donation_count": history["donation_count"],
        "recent": history["recent"],
    }


@donate_router.post("/checkout")
async def create_donation_checkout(
    payload: CreateDonationCheckoutRequest,
    user: dict[str, Any] = Depends(get_authenticated_user),
):
    secret_key = _get_stripe_secret_key()
    if not secret_key:
        raise HTTPException(
            status_code=503,
            detail="Stripe donations are not configured on the server yet.",
        )

    user_id = int(user["user_id"])
    amount_usd = int(payload.amount_usd)
    cxp_reward = amount_usd * CXP_PER_DOLLAR
    origin = _resolve_return_origin(payload.return_origin)
    success_url = f"{origin}/?donate=success&session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{origin}/?donate=cancelled"

    form_data = {
        "mode": "payment",
        "success_url": success_url,
        "cancel_url": cancel_url,
        "client_reference_id": str(user_id),
        "line_items[0][price_data][currency]": "usd",
        "line_items[0][price_data][unit_amount]": str(amount_usd * 100),
        "line_items[0][price_data][product_data][name]": f"symm.city Community Donation (${amount_usd})",
        "line_items[0][price_data][product_data][description]": (
            f"Support symm.city and receive a thank-you gift of +{cxp_reward:,} CXP!"
        ),
        "line_items[0][quantity]": "1",
        "metadata[user_id]": str(user_id),
        "metadata[amount_usd]": str(amount_usd),
        "metadata[cxp_reward]": str(cxp_reward),
        "metadata[source]": "symm_city_mini_app",
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{STRIPE_API_BASE}/checkout/sessions",
            headers={"Authorization": f"Bearer {secret_key}"},
            data=form_data,
        )

    try:
        data = resp.json()
    except Exception:
        data = {}

    if resp.status_code not in (200, 201) or not data.get("url") or not data.get("id"):
        err_msg = (data.get("error") or {}).get("message") or f"Stripe HTTP {resp.status_code}"
        logger.error("Stripe checkout creation failed: %s", err_msg)
        raise HTTPException(
            status_code=502,
            detail=f"Could not start Stripe Checkout: {err_msg}",
        )

    session_id = str(data["id"])
    checkout_url = str(data["url"])
    livemode = bool(data.get("livemode", _is_stripe_live_mode(secret_key)))

    await db.create_stripe_donation(
        session_id=session_id,
        user_id=user_id,
        amount_usd=amount_usd,
        cxp_reward=cxp_reward,
        livemode=livemode,
    )

    return {
        "ok": True,
        "session_id": session_id,
        "checkout_url": checkout_url,
        "amount_usd": amount_usd,
        "cxp_reward": cxp_reward,
        "livemode": livemode,
    }


@donate_router.post("/verify")
async def verify_donation_checkout(
    payload: VerifyDonationRequest,
    user: dict[str, Any] = Depends(get_authenticated_user),
):
    secret_key = _get_stripe_secret_key()
    if not secret_key:
        raise HTTPException(
            status_code=503,
            detail="Stripe donations are not configured on the server yet.",
        )

    user_id = int(user["user_id"])
    session_id = payload.session_id.strip()
    session_data = await _fetch_stripe_checkout_session(session_id, secret_key)
    return await _fulfill_paid_checkout_session(
        session_data, expected_user_id=user_id
    )


@donate_router.post("/webhook")
async def stripe_donation_webhook(request: Request):
    secret_key = _get_stripe_secret_key()
    if not secret_key:
        raise HTTPException(status_code=503, detail="Stripe not configured.")

    raw_body = await request.body()
    webhook_secret = _get_stripe_webhook_secret()
    if webhook_secret:
        sig_header = request.headers.get("stripe-signature", "")
        if not _verify_stripe_webhook_signature(raw_body, sig_header, webhook_secret):
            raise HTTPException(status_code=400, detail="Invalid Stripe signature.")

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload.")

    event_type = str(event.get("type") or "")
    if event_type in (
        "checkout.session.completed",
        "checkout.session.async_payment_succeeded",
    ):
        obj = (event.get("data") or {}).get("object") or {}
        session_id = str(obj.get("id") or "").strip()
        if session_id:
            # Always re-fetch from Stripe API to guarantee authenticity even if webhook secret isn't set
            verified_session = await _fetch_stripe_checkout_session(
                session_id, secret_key
            )
            await _fulfill_paid_checkout_session(verified_session)

    return {"received": True}
