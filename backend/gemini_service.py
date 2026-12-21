"""
Unified async Gemini API client wrapper for symm.city bot.
Uses:
  - `gemini-helium` (Gemini Helium, with `gemini-4-helium` alias normalization and downward-only
    fallback to `gemini-3.5-flash-lite`) via the GA Interactions API (`client.aio.interactions.create`)
    at `thinking_level="high"` for AI chat, agentic memory retrieval, continuous chat digestion,
    vision inspection, and message translations
  - `gemini-nano-banana-3` (Nano Banana 3) at `thinking_level="high"` for contextual image generation
    & conversational editing
  - `gemini-embedding-2` (`768` dimensions) via `client.aio.models.embed_content`
"""

import asyncio
import base64
import json
import logging
import os
from typing import Any, Awaitable, Callable

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

logger = logging.getLogger(__name__)

DEFAULT_CHAT_MODEL = "gemini-helium"
_MODEL_ID_ALIASES: dict[str, str] = {
    "gemini-4-helium": "gemini-helium",
}


def _normalize_model_id(model_name: str | None) -> str:
    """Normalize friendly or `models/`-prefixed Gemini model names to their canonical API model ID."""
    raw = (model_name or "").strip()
    if not raw:
        return DEFAULT_CHAT_MODEL
    lower = raw.lower()
    if lower.startswith("models/"):
        lower = lower[len("models/") :]
    return _MODEL_ID_ALIASES.get(lower, lower)


GEMINI_CHAT_MODEL = _normalize_model_id(os.getenv("GEMINI_MODEL", DEFAULT_CHAT_MODEL))
GEMINI_TRANSLATION_MODEL = GEMINI_CHAT_MODEL
GEMINI_FALLBACK_MODELS: tuple[str, ...] = (
    "gemini-helium",
    "gemini-3.5-flash-lite",
)
GEMINI_ATTEMPTS_PER_MODEL = 2
GEMINI_IMAGE_MODEL = os.getenv("GEMINI_IMAGE_MODEL", "gemini-nano-banana-3")
GEMINI_EMBEDDING_MODEL = os.getenv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-2")
GEMINI_EMBEDDING_DIM = 768

VALID_ASPECT_RATIOS = {
    "1:1",
    "2:3",
    "3:2",
    "3:4",
    "4:3",
    "4:5",
    "5:4",
    "9:16",
    "16:9",
    "21:9",
    "1:4",
    "4:1",
    "1:8",
    "8:1",
}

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
                http_options=types.HttpOptions(timeout=300_000),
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
    """Raised when an interaction completes or terminates without usable text or tool calls."""

    def __init__(self, message: str, *, status: str | None = None):
        super().__init__(message)
        self.status = status


def _get_chat_model_sequence(start_model: str | None = None) -> list[str]:
    """
    Build the ordered downward-only model fallback chain starting at `start_model`:
    `gemini-helium` -> `gemini-3.5-flash-lite`.
    """
    primary = _normalize_model_id(start_model or GEMINI_CHAT_MODEL)
    if primary in GEMINI_FALLBACK_MODELS:
        idx = GEMINI_FALLBACK_MODELS.index(primary)
        return list(GEMINI_FALLBACK_MODELS[idx:])
    return [primary, *GEMINI_FALLBACK_MODELS]


def _normalize_thinking_level_for_model(
    model_name: str, thinking_level: str | None
) -> str | None:
    """
    Clamp `thinking_level` to values supported by the target model.
    `gemini-helium` supports `minimal`, `low`, `medium`, `high`, and `xhigh`.
    `gemini-3.5-flash-lite` supports `minimal`, `low`, `medium`, and `high`.
    """
    if not thinking_level:
        return None
    norm_model = _normalize_model_id(model_name)
    lvl = thinking_level.strip().lower()
    if norm_model == "gemini-3.8-flash" or norm_model.startswith("gemini-4-"):
        if lvl == "minimal":
            lvl = "low"
    if norm_model in (
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-4-carbon",
    ):
        if lvl == "xhigh":
            lvl = "high"
    return lvl


def _step_down_thinking_level(thinking_level: str | None) -> str:
    """Step `thinking_level` down one notch on retry after an incomplete thinking pass."""
    lvl = (thinking_level or "high").strip().lower()
    if lvl == "xhigh":
        return "high"
    if lvl == "high":
        return "medium"
    if lvl == "medium":
        return "low"
    return "minimal"


def _timeout_for_chat_model(model_name: str, base_timeout_sec: float) -> float:
    """Scale per-attempt deadline by model tier."""
    norm_model = _normalize_model_id(model_name)
    if norm_model in ("gemini-3.5-flash-lite", "gemini-3.1-flash-lite"):
        return max(60.0, round(base_timeout_sec * 0.75, 1))
    return base_timeout_sec


def _is_unrecoverable_auth_error(err: BaseException) -> bool:
    """Return True only for invalid/missing API key errors where retrying other models cannot help."""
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
    """Return True if `err` indicates a timeout or transport/connection pool issue."""
    if isinstance(err, asyncio.TimeoutError):
        return True
    err_name = type(err).__name__.lower()
    return any(
        k in err_name
        for k in ("timeout", "connect", "pool", "protocol", "readerror", "remoteprotocol", "network")
    )


async def _create_interaction_with_timeout(
    kwargs: dict[str, Any],
    *,
    timeout_sec: float = 240.0,
    max_attempts: int = 2,
) -> Any:
    """
    Call `client.aio.interactions.create(**kwargs)` for single-model endpoints (e.g. Nano Banana 3)
    with explicit SDK + asyncio deadlines and transient transport/server retries.
    """
    last_err: BaseException | None = None
    for attempt in range(max_attempts):
        client = get_gemini_client()
        if not client:
            raise RuntimeError("GEMINI_API_KEY is not configured.")
        try:
            return await asyncio.wait_for(
                client.aio.interactions.create(**kwargs, timeout=timeout_sec),
                timeout=timeout_sec + 10.0,
            )
        except asyncio.CancelledError:
            raise
        except asyncio.TimeoutError as err:
            last_err = err
            logger.warning(
                "Gemini interactions.create(%s) timed out after %.1fs (attempt %d/%d); resetting client pool.",
                kwargs.get("model"),
                timeout_sec,
                attempt + 1,
                max_attempts,
            )
            reset_gemini_client()
            if attempt + 1 < max_attempts:
                await asyncio.sleep(1.5 * (attempt + 1))
        except Exception as err:
            if _is_unrecoverable_auth_error(err):
                raise
            last_err = err
            if _should_reset_client_on_error(err):
                reset_gemini_client()
            err_msg = str(err).upper()
            is_transient_server = any(
                code in err_msg
                for code in (
                    "429",
                    "500",
                    "502",
                    "503",
                    "504",
                    "RESOURCE_EXHAUSTED",
                    "UNAVAILABLE",
                    "INTERNAL",
                )
            )
            if attempt + 1 < max_attempts and (
                _should_reset_client_on_error(err) or is_transient_server
            ):
                logger.warning(
                    "Transient error on Gemini %s (attempt %d/%d: %s); retrying.",
                    kwargs.get("model"),
                    attempt + 1,
                    max_attempts,
                    err,
                )
                await asyncio.sleep(1.5 * (attempt + 1))
                continue
            raise
    assert last_err is not None
    raise last_err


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


def _decode_image_part(img_obj: Any) -> tuple[bytes | None, str]:
    """Decode an `ImageContent` object's `data` field (`str` base64 or `bytes`) to `(bytes, mime_type)`."""
    if not img_obj:
        return None, "image/png"
    raw_data = getattr(img_obj, "data", None)
    mime = getattr(img_obj, "mime_type", None) or "image/png"
    if not raw_data:
        return None, mime
    if isinstance(raw_data, (bytes, bytearray)):
        return bytes(raw_data), mime
    if isinstance(raw_data, str):
        return base64.b64decode(raw_data), mime
    return None, mime


def extract_interaction_image(interaction: Any) -> tuple[bytes | None, str]:
    """Safely extract the last generated image `(bytes, mime_type)` from an Interaction object."""
    out_img = getattr(interaction, "output_image", None)
    if out_img:
        b, m = _decode_image_part(out_img)
        if b:
            return b, m

    for step in reversed(getattr(interaction, "steps", None) or []):
        if getattr(step, "type", None) == "model_output":
            for item in reversed(getattr(step, "content", None) or []):
                if getattr(item, "type", None) == "image":
                    b, m = _decode_image_part(item)
                    if b:
                        return b, m
    return None, "image/png"


async def _create_chat_interaction_with_fallback(
    base_kwargs: dict[str, Any],
    *,
    start_model: str | None = None,
    base_timeout_sec: float = 120.0,
    attempts_per_model: int = GEMINI_ATTEMPTS_PER_MODEL,
    require_text_or_tool: bool = True,
    require_text_only: bool = False,
    validator: Callable[[Any, str], Any] | None = None,
) -> tuple[Any, str, Any]:
    """
    Execute a chat/reasoning/vision/JSON interaction with automatic per-model retries and
    downward-only model fallback (`gemini-helium` -> `gemini-3.5-flash-lite`).
    Returns `(interaction, used_model, validated_value)`.
    """
    if not get_gemini_client():
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    models_to_try = _get_chat_model_sequence(start_model or base_kwargs.get("model"))
    raw_gen_cfg = dict(base_kwargs.get("generation_config") or {})
    requested_thinking = raw_gen_cfg.get("thinking_level")

    last_err: BaseException | None = None

    for model_idx, candidate_model in enumerate(models_to_try):
        current_thinking = _normalize_thinking_level_for_model(
            candidate_model, requested_thinking
        )
        attempt_timeout = _timeout_for_chat_model(candidate_model, base_timeout_sec)

        for attempt in range(attempts_per_model):
            client = get_gemini_client()
            if not client:
                raise RuntimeError("GEMINI_API_KEY is not configured.")

            req_kwargs = dict(base_kwargs)
            req_kwargs["model"] = candidate_model
            if raw_gen_cfg or current_thinking:
                gen_cfg = dict(raw_gen_cfg)
                if current_thinking:
                    gen_cfg["thinking_level"] = current_thinking
                req_kwargs["generation_config"] = gen_cfg

            try:
                interaction = await asyncio.wait_for(
                    client.aio.interactions.create(**req_kwargs, timeout=attempt_timeout),
                    timeout=attempt_timeout + 10.0,
                )

                status = getattr(interaction, "status", None)
                if status in ("failed", "cancelled"):
                    err_detail = getattr(interaction, "error", None) or status
                    raise EmptyInteractionOutputError(
                        f"Interaction returned status={status} ({err_detail})",
                        status=status,
                    )

                steps = getattr(interaction, "steps", None) or []
                function_calls = [
                    s for s in steps if getattr(s, "type", None) == "function_call"
                ]
                text = extract_interaction_text(interaction)

                if require_text_only and not text:
                    raise EmptyInteractionOutputError(
                        f"Model {candidate_model} returned empty text (status={status}, tool_calls={len(function_calls)})",
                        status=status,
                    )
                if require_text_or_tool and not function_calls and not text:
                    raise EmptyInteractionOutputError(
                        f"Model {candidate_model} returned neither text nor tool calls (status={status})",
                        status=status,
                    )

                validated = validator(interaction, text) if validator else text

                if model_idx > 0 or attempt > 0:
                    logger.warning(
                        "Gemini interaction succeeded via %s on attempt %d/%d.",
                        candidate_model,
                        attempt + 1,
                        attempts_per_model,
                    )
                return interaction, candidate_model, validated

            except asyncio.CancelledError:
                raise
            except Exception as err:
                if _is_unrecoverable_auth_error(err):
                    raise

                last_err = err
                is_timeout = isinstance(err, asyncio.TimeoutError)
                is_empty_or_incomplete = isinstance(err, EmptyInteractionOutputError)

                if _should_reset_client_on_error(err):
                    reset_gemini_client()

                next_action = (
                    f"retrying {candidate_model}"
                    if (attempt + 1 < attempts_per_model)
                    else (
                        f"falling back to {models_to_try[model_idx + 1]}"
                        if (model_idx + 1 < len(models_to_try))
                        else "all fallback models exhausted"
                    )
                )
                logger.warning(
                    "Gemini %s failed (attempt %d/%d, timeout=%.0fs, thinking=%s): %s -> %s",
                    candidate_model,
                    attempt + 1,
                    attempts_per_model,
                    attempt_timeout,
                    current_thinking or "default",
                    f"TimeoutError after {attempt_timeout:.0f}s" if is_timeout else err,
                    next_action,
                )

                if attempt + 1 < attempts_per_model:
                    is_incomplete_pass = (
                        is_empty_or_incomplete
                        and getattr(err, "status", None) == "incomplete"
                    )
                    if is_incomplete_pass and current_thinking in (
                        "xhigh",
                        "high",
                        "medium",
                        "low",
                    ):
                        current_thinking = _normalize_thinking_level_for_model(
                            candidate_model, _step_down_thinking_level(current_thinking)
                        )
                    await asyncio.sleep(1.5 * (attempt + 1))
                elif model_idx + 1 < len(models_to_try):
                    await asyncio.sleep(0.4)

    assert last_err is not None
    raise last_err


async def generate_text(
    prompt: str,
    *,
    system_instruction: str | None = None,
    thinking_level: str = "high",
    model: str = GEMINI_CHAT_MODEL,
) -> str:
    """
    Generate text asynchronously via the Interactions API (`gemini-helium` at `thinking_level="high"`,
    with downward-only fallback to `gemini-3.5-flash-lite`). Used for translations and direct text prompts.
    """
    norm_model = _normalize_model_id(model)
    kwargs: dict[str, Any] = {
        "model": norm_model,
        "input": prompt,
        "store": False,
        "generation_config": {
            "thinking_level": thinking_level,
        },
    }
    if system_instruction:
        kwargs["system_instruction"] = system_instruction

    _, _, text = await _create_chat_interaction_with_fallback(
        kwargs,
        start_model=norm_model,
        base_timeout_sec=120.0,
        require_text_only=True,
    )
    return text


async def describe_images(
    prompt: str,
    images: list[tuple[bytes, str]],
    *,
    thinking_level: str = "high",
    model: str = GEMINI_CHAT_MODEL,
) -> str:
    """Inspect one or more chat images and answer `prompt` in text using `gemini-helium`."""
    norm_model = _normalize_model_id(model)
    content: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
    for img_bytes, mime_type in images[:6]:
        content.append(
            {
                "type": "image",
                "data": base64.b64encode(img_bytes).decode("ascii"),
                "mime_type": mime_type or "image/jpeg",
            }
        )

    _, _, text = await _create_chat_interaction_with_fallback(
        {
            "model": norm_model,
            "input": [{"type": "user_input", "content": content}],
            "store": False,
            "generation_config": {"thinking_level": thinking_level},
        },
        start_model=norm_model,
        base_timeout_sec=120.0,
        require_text_only=True,
    )
    return text


async def generate_or_edit_image_bytes(
    prompt: str,
    *,
    reference_images: list[tuple[bytes, str]] | None = None,
    aspect_ratio: str | None = None,
    thinking_level: str = "high",
    model: str = GEMINI_IMAGE_MODEL,
) -> dict[str, Any]:
    """
    Generate a new image or edit/combine up to 14 reference images using
    `gemini-nano-banana-3` (Nano Banana 3) at `thinking_level="high"` via the GA Interactions API.
    """
    content_blocks: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
    for img_bytes, mime_type in (reference_images or [])[:14]:
        content_blocks.append(
            {
                "type": "image",
                "data": base64.b64encode(img_bytes).decode("ascii"),
                "mime_type": mime_type or "image/jpeg",
            }
        )

    kwargs: dict[str, Any] = {
        "model": model,
        "input": content_blocks,
        "store": False,
        "generation_config": {
            "thinking_level": thinking_level,
        },
    }
    if aspect_ratio and aspect_ratio in VALID_ASPECT_RATIOS:
        kwargs["response_format"] = {
            "type": "image",
            "aspect_ratio": aspect_ratio,
        }

    interaction = await _create_interaction_with_timeout(kwargs, timeout_sec=240.0)
    img_bytes, img_mime = extract_interaction_image(interaction)
    model_text = extract_interaction_text(interaction)
    return {
        "image_bytes": img_bytes,
        "mime_type": img_mime,
        "model_text": model_text,
    }


def _parse_json_response_text(_interaction: Any, raw_text: str) -> Any:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```json"):
        cleaned = cleaned[7:]
    elif cleaned.startswith("```"):
        cleaned = cleaned[3:]
    if cleaned.endswith("```"):
        cleaned = cleaned[:-3]
    return json.loads(cleaned.strip())


async def generate_json(
    prompt: str,
    schema: dict[str, Any],
    *,
    system_instruction: str | None = None,
    thinking_level: str = "high",
    model: str = GEMINI_CHAT_MODEL,
) -> Any:
    """
    Generate schema-constrained structured JSON asynchronously (`gemini-helium`
    with automatic retry & fallback to `gemini-3.5-flash-lite`).
    """
    norm_model = _normalize_model_id(model)
    kwargs: dict[str, Any] = {
        "model": norm_model,
        "input": prompt,
        "store": False,
        "generation_config": {
            "thinking_level": thinking_level,
        },
        "response_format": {
            "type": "text",
            "mime_type": "application/json",
            "schema": schema,
        },
    }
    if system_instruction:
        kwargs["system_instruction"] = system_instruction

    _, _, parsed = await _create_chat_interaction_with_fallback(
        kwargs,
        start_model=norm_model,
        base_timeout_sec=120.0,
        require_text_only=True,
        validator=_parse_json_response_text,
    )
    return parsed


async def run_agentic_interaction(
    input_text: str,
    *,
    system_instruction: str,
    tools: list[dict[str, Any]],
    tool_executor: Callable[[str, dict[str, Any]], Awaitable[Any]],
    input_images: list[tuple[bytes, str]] | None = None,
    thinking_level: str = "high",
    max_tool_rounds: int = 4,
    model: str = GEMINI_CHAT_MODEL,
) -> str:
    """
    Execute an async multimodal-input + function-calling interaction in stateless mode (`store=False`)
    using `gemini-helium` (with retry & downward-only fallback to `gemini-3.5-flash-lite`).
    """
    if not get_gemini_client():
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    user_content: list[dict[str, Any]] = [{"type": "text", "text": input_text}]
    for img_bytes, mime_type in (input_images or [])[:6]:
        user_content.append(
            {
                "type": "image",
                "data": base64.b64encode(img_bytes).decode("ascii"),
                "mime_type": mime_type or "image/jpeg",
            }
        )

    history: list[dict[str, Any]] = [
        {
            "type": "user_input",
            "content": user_content,
        }
    ]

    active_model = _normalize_model_id(model)

    for _round in range(max_tool_rounds):
        req_kwargs: dict[str, Any] = {
            "model": active_model,
            "system_instruction": system_instruction,
            "input": history,
            "store": False,
            "generation_config": {
                "thinking_level": thinking_level,
            },
        }
        if tools:
            req_kwargs["tools"] = tools

        interaction, active_model, text = await _create_chat_interaction_with_fallback(
            req_kwargs,
            start_model=active_model,
            base_timeout_sec=120.0,
            require_text_or_tool=True,
            require_text_only=False,
        )
        steps = getattr(interaction, "steps", None) or []

        function_calls = [s for s in steps if getattr(s, "type", None) == "function_call"]
        if not function_calls:
            return text

        for step in steps:
            if hasattr(step, "model_dump"):
                history.append(step.model_dump(exclude_none=True))
            elif isinstance(step, dict):
                history.append(step)

        for fc in function_calls:
            fn_name = getattr(fc, "name", "") or ""
            raw_args = getattr(fc, "arguments", None) or {}
            if isinstance(raw_args, str):
                try:
                    fn_args = json.loads(raw_args)
                except Exception:
                    fn_args = {}
            elif isinstance(raw_args, dict):
                fn_args = raw_args
            else:
                fn_args = {}

            try:
                tool_res = await tool_executor(fn_name, fn_args)
            except Exception as e:
                logger.warning("Tool %s execution error: %s", fn_name, e)
                tool_res = {"error": str(e)}

            res_str = (
                tool_res
                if isinstance(tool_res, str)
                else json.dumps(tool_res, ensure_ascii=False, default=str)
            )
            history.append(
                {
                    "type": "function_result",
                    "name": fn_name,
                    "call_id": getattr(fc, "id", ""),
                    "result": [{"type": "text", "text": res_str}],
                }
            )

    # All `max_tool_rounds` rounds made tool calls; run a dedicated final text synthesis turn
    synthesis_history: list[dict[str, Any]] = [
        *history,
        {
            "type": "user_input",
            "content": [
                {
                    "type": "text",
                    "text": (
                        "You have completed your tool lookups. Using the context and tool "
                        "results gathered above, write your final response to the user now "
                        "without calling any more tools."
                    ),
                }
            ],
        },
    ]
    synth_kwargs: dict[str, Any] = {
        "model": active_model,
        "system_instruction": system_instruction,
        "input": synthesis_history,
        "store": False,
        "generation_config": {
            "thinking_level": thinking_level,
        },
    }
    if tools:
        synth_kwargs["tools"] = tools

    _, _, final_text = await _create_chat_interaction_with_fallback(
        synth_kwargs,
        start_model=active_model,
        base_timeout_sec=120.0,
        require_text_or_tool=True,
        require_text_only=True,
    )
    return final_text


async def embed_texts(
    texts: list[str],
    *,
    model: str = GEMINI_EMBEDDING_MODEL,
    dimensionality: int = GEMINI_EMBEDDING_DIM,
) -> list[list[float] | None]:
    """
    Generate individual 768-dim embeddings via `gemini-embedding-2` (`embed_content`).
    Note: Passing a list of strings to `gemini-embedding-2` aggregates them into a single
    multimodal embedding, so each text is embedded in its own `embed_content` call concurrently.
    """
    if not texts:
        return []
    if not get_gemini_client():
        return [None] * len(texts)

    sem = asyncio.Semaphore(8)

    async def _embed_single(text: str) -> list[float] | None:
        if not text or not text.strip():
            return None
        async with sem:
            for attempt in range(2):
                client = get_gemini_client()
                if not client:
                    return None
                try:
                    resp = await asyncio.wait_for(
                        client.aio.models.embed_content(
                            model=model,
                            contents=text,
                            config=types.EmbedContentConfig(
                                output_dimensionality=dimensionality
                            ),
                        ),
                        timeout=20.0,
                    )
                    embeddings = getattr(resp, "embeddings", None) or []
                    if embeddings and getattr(embeddings[0], "values", None):
                        vals = list(embeddings[0].values)
                        return vals[:dimensionality] if len(vals) > dimensionality else vals
                    return None
                except Exception as e:
                    if _is_unrecoverable_auth_error(e):
                        logger.error("Embedding auth error: %s", e)
                        return None
                    if _should_reset_client_on_error(e):
                        reset_gemini_client()
                    logger.warning(
                        "Embedding generation failed (attempt %d/2): %s", attempt + 1, e
                    )
                    if attempt == 0:
                        await asyncio.sleep(0.8)
            return None

    return list(await asyncio.gather(*(_embed_single(t) for t in texts)))
