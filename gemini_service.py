"""
Minimal async Gemini API client wrapper for symm.city bot translations.
Uses `gemini-4-hydrogen` (`thinking_level="low"`, `store=False`) via the GA Interactions API
with transient transport/server retry and downward-only fallback to `gemini-3.5-flash-lite`.
"""

import asyncio
import logging
import os
from typing import Any

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

logger = logging.getLogger(__name__)

GEMINI_TRANSLATION_MODEL = os.getenv("GEMINI_MODEL", "gemini-4-hydrogen")
GEMINI_FALLBACK_MODELS: tuple[str, ...] = (
    "gemini-4-hydrogen",
    "gemini-3.5-flash-lite",
)
GEMINI_ATTEMPTS_PER_MODEL = 2

_client: genai.Client | None = None
_client_key: str | None = None


def get_gemini_client() -> genai.Client | None:
    """Return a cached `genai.Client` initialized with `GEMINI_API_KEY`, refreshing if env changed."""
    global _client, _client_key
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key:
        return None
    if _client is None or _client_key != api_key:
        try:
            _client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(timeout=60_000),
            )
            _client_key = api_key
        except Exception as e:
            logger.error("Failed to initialize Gemini client: %s", e)
            _client = None
    return _client


def reset_gemini_client() -> None:
    """Discard cached `genai.Client` so subsequent calls establish fresh HTTP connections."""
    global _client
    _client = None


class EmptyInteractionOutputError(RuntimeError):
    """Raised when an interaction completes without usable text output."""


def _get_model_sequence(start_model: str | None = None) -> list[str]:
    primary = (start_model or GEMINI_TRANSLATION_MODEL).strip() or "gemini-4-hydrogen"
    if primary in GEMINI_FALLBACK_MODELS:
        idx = GEMINI_FALLBACK_MODELS.index(primary)
        return list(GEMINI_FALLBACK_MODELS[idx:])
    return [primary, *GEMINI_FALLBACK_MODELS]


def _normalize_thinking_level(model_name: str, thinking_level: str | None) -> str | None:
    if not thinking_level:
        return None
    lvl = thinking_level.strip().lower()
    if model_name.startswith("gemini-4-") and lvl == "minimal":
        return "low"
    return lvl


def _is_unrecoverable_auth_error(err: BaseException) -> bool:
    err_name = type(err).__name__.lower()
    err_msg = str(err).upper()
    if "authenticationerror" in err_name:
        return True
    if "401" in err_msg and ("UNAUTHENTICATED" in err_msg or "API KEY NOT VALID" in err_msg):
        return True
    if "API_KEY_INVALID" in err_msg:
        return True
    return False


def _should_reset_client_on_error(err: BaseException) -> bool:
    if isinstance(err, asyncio.TimeoutError):
        return True
    err_name = type(err).__name__.lower()
    return any(
        k in err_name
        for k in ("timeout", "connect", "pool", "protocol", "readerror", "remoteprotocol", "network")
    )


def extract_interaction_text(interaction: Any) -> str:
    """Safely extract combined model text output across all `model_output` steps of an Interaction."""
    parts: list[str] = []
    for step in getattr(interaction, "steps", None) or []:
        if getattr(step, "type", None) == "model_output":
            for item in getattr(step, "content", None) or []:
                if getattr(item, "type", None) == "text" and getattr(item, "text", None):
                    parts.append(item.text)
    joined = "".join(parts).strip()

    out = getattr(interaction, "output_text", None)
    out_clean = out.strip() if isinstance(out, str) else ""
    return joined if len(joined) >= len(out_clean) else out_clean


async def generate_text(
    prompt: str,
    *,
    system_instruction: str | None = None,
    thinking_level: str = "low",
    model: str = GEMINI_TRANSLATION_MODEL,
) -> str:
    """
    Generate translation text asynchronously via the Interactions API (`gemini-4-hydrogen`
    with `thinking_level="low"` and downward-only fallback to `gemini-3.5-flash-lite`).
    """
    if not get_gemini_client():
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    models_to_try = _get_model_sequence(model)
    last_err: BaseException | None = None
    attempt_timeout = 45.0

    for model_idx, candidate_model in enumerate(models_to_try):
        norm_thinking = _normalize_thinking_level(candidate_model, thinking_level)

        for attempt in range(GEMINI_ATTEMPTS_PER_MODEL):
            client = get_gemini_client()
            if not client:
                raise RuntimeError("GEMINI_API_KEY is not configured.")

            req_kwargs: dict[str, Any] = {
                "model": candidate_model,
                "input": prompt,
                "store": False,
            }
            if norm_thinking:
                req_kwargs["generation_config"] = {"thinking_level": norm_thinking}
            if system_instruction:
                req_kwargs["system_instruction"] = system_instruction

            try:
                interaction = await asyncio.wait_for(
                    client.aio.interactions.create(**req_kwargs, timeout=attempt_timeout),
                    timeout=attempt_timeout + 5.0,
                )
                status = getattr(interaction, "status", None)
                if status in ("failed", "cancelled"):
                    err_detail = getattr(interaction, "error", None) or status
                    raise EmptyInteractionOutputError(
                        f"Interaction returned status={status} ({err_detail})"
                    )

                text = extract_interaction_text(interaction)
                if not text:
                    raise EmptyInteractionOutputError(
                        f"Model {candidate_model} returned empty text (status={status})"
                    )
                return text

            except asyncio.CancelledError:
                raise
            except Exception as err:
                if _is_unrecoverable_auth_error(err):
                    raise
                last_err = err
                if _should_reset_client_on_error(err):
                    reset_gemini_client()

                logger.warning(
                    "Gemini translation call on %s failed (attempt %d/%d): %s",
                    candidate_model,
                    attempt + 1,
                    GEMINI_ATTEMPTS_PER_MODEL,
                    err,
                )
                if attempt + 1 < GEMINI_ATTEMPTS_PER_MODEL:
                    await asyncio.sleep(1.0 * (attempt + 1))
                elif model_idx + 1 < len(models_to_try):
                    await asyncio.sleep(0.3)

    assert last_err is not None
    raise last_err
