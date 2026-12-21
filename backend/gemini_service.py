"""
Unified async Gemini API client wrapper for symm.city bot.
Uses:
  - `gemini-helium` (Gemini Helium, with `gemini-4-helium` alias normalization and downward-only
    fallback to `gemini-3.5-flash-lite`) via the GA Interactions API (`client.aio.interactions.create`)
    at `thinking_level="medium"` for real AI chat banter, nuanced reasoning, and final synthesis
  - `gemini-3.5-flash-lite` at `thinking_level="minimal"` / `"low"` for fast message translations,
    multi-hop URL crawling/extraction subagents (`explore_urls_chained`), audio/fallback document
    inspection, and background memory digestion, dossier compilation, & curation
  - `gemini-nano-banana-3` (Nano Banana 3) at `thinking_level="high"` for contextual image generation
    & conversational editing
  - `gemini-embedding-2` (`768` dimensions) via `client.aio.models.embed_content`
"""

import asyncio
import base64
import io
import ipaddress
import json
import logging
import mimetypes
import os
import posixpath
import re
import xml.etree.ElementTree as ET
import zipfile
from typing import Any, Awaitable, Callable
from urllib.parse import urlparse, urlunparse

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

logger = logging.getLogger(__name__)

DEFAULT_CHAT_MODEL = "gemini-helium"
DEFAULT_LIGHT_MODEL = "gemini-3.5-flash-lite"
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
GEMINI_LIGHT_MODEL = _normalize_model_id(os.getenv("GEMINI_LIGHT_MODEL", DEFAULT_LIGHT_MODEL))
GEMINI_TRANSLATION_MODEL = _normalize_model_id(
    os.getenv("GEMINI_TRANSLATION_MODEL", GEMINI_LIGHT_MODEL)
)
GEMINI_BACKGROUND_MODEL = _normalize_model_id(
    os.getenv("GEMINI_BACKGROUND_MODEL", GEMINI_LIGHT_MODEL)
)
DEFAULT_ASK_THINKING_LEVEL = (
    os.getenv("GEMINI_ASK_THINKING_LEVEL") or "medium"
).strip().lower()
DEFAULT_ASK_MAX_OUTPUT_TOKENS = max(
    1024, int(os.getenv("GEMINI_ASK_MAX_OUTPUT_TOKENS") or "4096")
)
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


def extract_interaction_citations(interaction: Any, max_citations: int = 5) -> list[dict[str, str]]:
    """
    Extract deduplicated `url_citation` source links (`{"title": ..., "url": ...}`)
    from `model_output` content annotations produced by `google_search` or `url_context`.
    """
    citations: list[dict[str, str]] = []
    seen_urls: set[str] = set()
    for step in getattr(interaction, "steps", None) or []:
        if getattr(step, "type", None) != "model_output":
            continue
        for item in getattr(step, "content", None) or []:
            if getattr(item, "type", None) != "text":
                continue
            for ann in getattr(item, "annotations", None) or []:
                ann_type = (
                    ann.get("type")
                    if isinstance(ann, dict)
                    else getattr(ann, "type", None)
                )
                if ann_type != "url_citation":
                    continue
                raw_url = (
                    ann.get("url")
                    if isinstance(ann, dict)
                    else getattr(ann, "url", None)
                ) or ""
                url = str(raw_url).strip()
                if not (url.startswith("http://") or url.startswith("https://")):
                    continue
                if url in seen_urls:
                    continue
                seen_urls.add(url)
                raw_title = (
                    ann.get("title")
                    if isinstance(ann, dict)
                    else getattr(ann, "title", None)
                ) or ""
                title = str(raw_title).strip()
                if not title:
                    try:
                        title = (urlparse(url).netloc or url).lstrip("www.")
                    except Exception:
                        title = url
                citations.append({"title": title[:80], "url": url})
                if len(citations) >= max_citations:
                    return citations
    return citations


# Native rich binary document MIME types supported directly by Interactions `DocumentContent`
NATIVE_DOCUMENT_MIMES: dict[str, str] = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".doc": "application/msword",
    ".odt": "application/vnd.oasis.opendocument.text",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".xls": "application/vnd.ms-excel",
    ".ods": "application/vnd.oasis.opendocument.spreadsheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".ppt": "application/vnd.ms-powerpoint",
    ".odp": "application/vnd.oasis.opendocument.presentation",
}

NATIVE_DOCUMENT_MIME_SET: set[str] = set(NATIVE_DOCUMENT_MIMES.values())

NATIVE_AUDIO_MIMES: dict[str, str] = {
    ".mp3": "audio/mp3",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".opus": "audio/ogg",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
}

TEXT_FILE_EXTENSIONS: set[str] = {
    ".txt",
    ".text",
    ".md",
    ".markdown",
    ".rst",
    ".json",
    ".jsonl",
    ".ndjson",
    ".geojson",
    ".csv",
    ".tsv",
    ".yaml",
    ".yml",
    ".toml",
    ".ini",
    ".cfg",
    ".conf",
    ".env",
    ".properties",
    ".xml",
    ".svg",
    ".html",
    ".htm",
    ".xhtml",
    ".css",
    ".scss",
    ".less",
    ".js",
    ".mjs",
    ".cjs",
    ".ts",
    ".tsx",
    ".jsx",
    ".vue",
    ".svelte",
    ".py",
    ".pyi",
    ".ipynb",
    ".sql",
    ".sh",
    ".bash",
    ".zsh",
    ".fish",
    ".ps1",
    ".bat",
    ".cmd",
    ".rs",
    ".go",
    ".java",
    ".kt",
    ".kts",
    ".c",
    ".h",
    ".cpp",
    ".hpp",
    ".cc",
    ".cs",
    ".php",
    ".rb",
    ".swift",
    ".dart",
    ".lua",
    ".r",
    ".pl",
    ".graphql",
    ".gql",
    ".proto",
    ".glsl",
    ".wgsl",
    ".frag",
    ".vert",
    ".log",
    ".out",
    ".diff",
    ".patch",
    ".ics",
    ".vcf",
    ".srt",
    ".vtt",
    ".tex",
    ".bib",
}

MAX_INLINE_TEXT_CHARS = 220_000


def _try_decode_text_bytes(raw: bytes) -> str | None:
    """Attempt lossless/clean text decoding for UTF-8, UTF-16 BOM, or Latin-1 text files (rejecting binary NULs)."""
    if not raw:
        return ""
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return raw.decode("utf-16")
        except Exception:
            pass
    if b"\x00" in raw[:8192]:
        return None
    for enc in ("utf-8-sig", "utf-8"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    # Check if mostly printable Latin-1 / CP1252 text
    sample = raw[:8192]
    non_ctrl = sum(1 for b in sample if b >= 32 or b in (9, 10, 13))
    if sample and (non_ctrl / len(sample)) >= 0.94:
        return raw.decode("latin-1", errors="replace")
    return None


def _extract_zip_preview(raw: bytes, file_name: str) -> str:
    """Safely inspect a `.zip` archive and extract readable text/JSON/code file previews with zip-bomb bounds."""
    lines: list[str] = [f"ZIP Archive Listing for `{file_name}` ({len(raw):,} bytes):"]
    extracted_blocks: list[str] = []
    total_chars = 0
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        infos = zf.infolist()
        lines.append(f"Total entries: {len(infos)}")
        for info in infos[:60]:
            flag = "/" if info.is_dir() else f" ({info.file_size:,} bytes)"
            lines.append(f"  - {info.filename}{flag}")
        if len(infos) > 60:
            lines.append(f"  ... (+{len(infos) - 60} more entries)")

        files_read = 0
        for info in infos:
            if info.is_dir() or files_read >= 20 or total_chars >= 150_000:
                continue
            if info.file_size > 250_000:
                continue
            ext = posixpath.splitext(info.filename.lower())[1]
            base = posixpath.basename(info.filename.lower())
            if ext in TEXT_FILE_EXTENSIONS or base in {"dockerfile", "makefile", "readme", "license"} or not ext:
                try:
                    entry_bytes = zf.read(info)
                except Exception:
                    continue
                decoded = _try_decode_text_bytes(entry_bytes)
                if decoded is None:
                    continue
                files_read += 1
                remain = max(4_000, 160_000 - total_chars)
                snippet = decoded[:remain]
                trunc = " [truncated]" if len(decoded) > remain else ""
                extracted_blocks.append(
                    f"\n--- ZIP ENTRY: {info.filename} ({info.file_size:,} bytes){trunc} ---\n{snippet}"
                )
                total_chars += len(snippet)

    return "\n".join(lines + extracted_blocks)


def _extract_pdf_text_local(
    raw: bytes, max_chars: int = MAX_INLINE_TEXT_CHARS
) -> str | None:
    """Extract text locally from a PDF using `pypdf` without shipping raw base64 bytes to vision."""
    try:
        from pypdf import PdfReader
    except ImportError:
        logger.debug("pypdf not installed; skipping local PDF extraction.")
        return None

    try:
        reader = PdfReader(io.BytesIO(raw), strict=False)
        if reader.is_encrypted:
            try:
                reader.decrypt("")
            except Exception:
                return None

        num_pages = len(reader.pages)
        if num_pages == 0:
            return None

        chunks: list[str] = []
        total_chars = 0
        non_ws_chars = 0
        max_pages = min(num_pages, 200)

        for idx in range(max_pages):
            try:
                page_txt = (reader.pages[idx].extract_text() or "").strip()
            except Exception:
                page_txt = ""
            if not page_txt:
                continue
            non_ws_chars += len(re.sub(r"\s+", "", page_txt))
            block = f"--- Page {idx + 1} of {num_pages} ---\n{page_txt}"
            chunks.append(block)
            total_chars += len(block)
            if total_chars >= max_chars + 4_000:
                break

        # If virtually zero selectable text exists across pages, treat as scanned image PDF
        if non_ws_chars < 25:
            return None

        if num_pages > max_pages and total_chars < max_chars:
            chunks.append(f"\n[... {num_pages - max_pages} additional page(s) omitted ...]")
        return "\n\n".join(chunks)
    except Exception as exc:
        logger.debug("Local pypdf extraction failed: %s", exc)
        return None


def _extract_docx_text_local(
    raw: bytes, max_chars: int = MAX_INLINE_TEXT_CHARS
) -> str | None:
    """Extract paragraphs and tables locally from a `.docx` Word document using `python-docx`."""
    try:
        import docx

        doc = docx.Document(io.BytesIO(raw))
        parts: list[str] = []
        total_chars = 0

        for para in doc.paragraphs:
            txt = (para.text or "").strip()
            if txt:
                parts.append(txt)
                total_chars += len(txt) + 1
                if total_chars >= max_chars + 4_000:
                    break

        if total_chars < max_chars + 4_000 and doc.tables:
            for t_idx, table in enumerate(doc.tables[:40], 1):
                t_rows: list[str] = []
                for row in table.rows[:300]:
                    cells: list[str] = []
                    prev_cell_obj = None
                    for cell in row.cells[:40]:
                        if cell is prev_cell_obj:
                            continue
                        prev_cell_obj = cell
                        cells.append(
                            re.sub(r"\s+", " ", (cell.text or "").strip())
                        )
                    if any(cells):
                        t_rows.append(" | ".join(cells))
                if t_rows:
                    t_block = f"--- Table {t_idx} ---\n" + "\n".join(t_rows)
                    parts.append(t_block)
                    total_chars += len(t_block)
                    if total_chars >= max_chars + 4_000:
                        break

        joined = "\n".join(parts).strip()
        if joined:
            return joined
    except Exception as exc:
        logger.debug("python-docx extraction fallback: %s", exc)

    # Fallback XML extraction for `.docx` via zipfile
    return _extract_zip_xml_office_text_local(raw, ".docx", max_chars=max_chars)


def _extract_xlsx_text_local(
    raw: bytes, max_chars: int = MAX_INLINE_TEXT_CHARS
) -> str | None:
    """Extract worksheet tables locally from `.xlsx` / `.xlsm` workbooks using `openpyxl`."""
    try:
        import openpyxl
    except ImportError:
        logger.debug("openpyxl not installed; skipping local XLSX extraction.")
        return None

    wb = None
    try:
        wb = openpyxl.load_workbook(
            io.BytesIO(raw), read_only=True, data_only=True
        )
        sections: list[str] = []
        total_chars = 0

        for sheet_name in wb.sheetnames[:25]:
            ws = wb[sheet_name]
            row_lines: list[str] = []
            row_count = 0
            for row in ws.iter_rows(values_only=True):
                row_count += 1
                if row_count > 2_000:
                    row_lines.append("[... remaining rows omitted ...]")
                    break
                if not row:
                    continue
                trimmed = list(row[:60])
                while trimmed and trimmed[-1] is None:
                    trimmed.pop()
                if not trimmed:
                    continue
                formatted_cells = [
                    "" if v is None else str(v).replace("\t", " ").replace("\n", " ").strip()
                    for v in trimmed
                ]
                if not any(formatted_cells):
                    continue
                line = "\t".join(formatted_cells)
                row_lines.append(line)
                total_chars += len(line) + 1
                if total_chars >= max_chars + 4_000:
                    break

            if row_lines:
                sections.append(f"--- Sheet: {sheet_name} ---\n" + "\n".join(row_lines))
            if total_chars >= max_chars + 4_000:
                break

        joined = "\n\n".join(sections).strip()
        return joined or None
    except Exception as exc:
        logger.debug("Local openpyxl extraction failed: %s", exc)
        return None
    finally:
        if wb is not None:
            try:
                wb.close()
            except Exception:
                pass


def _extract_zip_xml_office_text_local(
    raw: bytes, ext: str, max_chars: int = MAX_INLINE_TEXT_CHARS
) -> str | None:
    """Extract readable text from ZIP-based XML Office/OpenDocument files (`.pptx`, `.odt`, `.ods`, `.odp`, `.docx`)."""
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            names = set(zf.namelist())
            sections: list[str] = []
            total_chars = 0

            def _xml_bytes_to_text(xml_bytes: bytes) -> str:
                root = ET.fromstring(xml_bytes)
                lines: list[str] = []
                buf: list[str] = []
                for elem in root.iter():
                    local = elem.tag.rsplit("}", 1)[-1] if "}" in elem.tag else elem.tag
                    if elem.text and elem.text.strip():
                        buf.append(elem.text.strip())
                    if local in ("p", "tr", "table-row", "br", "h") and buf:
                        lines.append(" ".join(buf))
                        buf = []
                if buf:
                    lines.append(" ".join(buf))
                return "\n".join(lines).strip()

            if ext == ".pptx" or any(n.startswith("ppt/slides/slide") for n in names):
                slide_files = sorted(
                    (
                        n
                        for n in names
                        if re.match(r"^ppt/slides/slide\d+\.xml$", n)
                    ),
                    key=lambda s: int(re.findall(r"\d+", s)[-1]),
                )
                for idx, sf in enumerate(slide_files[:150], 1):
                    txt = _xml_bytes_to_text(zf.read(sf))
                    if txt:
                        blk = f"--- Slide {idx} ---\n{txt}"
                        sections.append(blk)
                        total_chars += len(blk)
                        if total_chars >= max_chars + 4_000:
                            break
            elif "word/document.xml" in names:
                txt = _xml_bytes_to_text(zf.read("word/document.xml"))
                if txt:
                    sections.append(txt)
            elif "content.xml" in names:
                txt = _xml_bytes_to_text(zf.read("content.xml"))
                if txt:
                    sections.append(txt)

            joined = "\n\n".join(sections).strip()
            return joined or None
    except Exception as exc:
        logger.debug("ZIP-XML Office extraction failed (%s): %s", ext, exc)
        return None


def parse_chat_file_payload(
    raw_bytes: bytes,
    file_name: str | None = None,
    mime_type: str | None = None,
    *,
    max_text_chars: int = MAX_INLINE_TEXT_CHARS,
) -> dict[str, Any]:
    """
    Convert raw bytes of a Telegram chat file into an Interactions-ready representation:
      - `kind="text"`: UTF-8 text/JSON/CSV/code/markdown/log/SVG/ZIP OR locally extracted PDF/Word/Excel/PowerPoint/ODF text
      - `kind="document"`: Fallback Gemini `DocumentContent` only for scanned image-only PDFs or legacy binary Office docs
      - `kind="audio"`: Native Gemini `AudioContent` (`audio/mp3`, `audio/wav`, `audio/ogg`, etc.)
      - `kind="binary"`: Unsupported raw binary summary (size + filename + MIME)
    """
    fname = (file_name or "attachment").strip() or "attachment"
    lower_name = fname.lower()
    ext = os.path.splitext(lower_name)[1]
    raw_mime = (mime_type or "").split(";")[0].strip().lower()
    guessed_mime = (mimetypes.guess_type(fname)[0] or "").lower()
    eff_mime = raw_mime if raw_mime and raw_mime != "application/octet-stream" else (guessed_mime or raw_mime or "application/octet-stream")
    size_bytes = len(raw_bytes)

    # 1. Rich binary documents (PDF, DOCX, XLSX, PPTX, ODT/ODS/ODP) -> extract locally first!
    native_doc_mime = NATIVE_DOCUMENT_MIMES.get(ext) or (
        eff_mime if eff_mime in NATIVE_DOCUMENT_MIME_SET else None
    )
    is_xlsm = ext == ".xlsm" or eff_mime == "application/vnd.ms-excel.sheet.macroenabled.12"
    if native_doc_mime or is_xlsm:
        local_doc_text: str | None = None
        if ext == ".pdf" or native_doc_mime == "application/pdf":
            local_doc_text = _extract_pdf_text_local(raw_bytes, max_chars=max_text_chars)
        elif ext == ".docx" or native_doc_mime == NATIVE_DOCUMENT_MIMES[".docx"]:
            local_doc_text = _extract_docx_text_local(raw_bytes, max_chars=max_text_chars)
        elif ext in (".xlsx", ".xlsm") or native_doc_mime == NATIVE_DOCUMENT_MIMES[".xlsx"] or is_xlsm:
            local_doc_text = _extract_xlsx_text_local(raw_bytes, max_chars=max_text_chars)
        elif ext in (".pptx", ".odt", ".ods", ".odp") or native_doc_mime in (
            NATIVE_DOCUMENT_MIMES[".pptx"],
            NATIVE_DOCUMENT_MIMES[".odt"],
            NATIVE_DOCUMENT_MIMES[".ods"],
            NATIVE_DOCUMENT_MIMES[".odp"],
        ):
            local_doc_text = _extract_zip_xml_office_text_local(
                raw_bytes, ext or ".pptx", max_chars=max_text_chars
            )

        if local_doc_text:
            truncated = len(local_doc_text) > max_text_chars
            return {
                "kind": "text",
                "file_name": fname,
                "mime_type": native_doc_mime or eff_mime,
                "size_bytes": size_bytes,
                "total_chars": len(local_doc_text),
                "truncated": truncated,
                "extracted_locally": True,
                "text": local_doc_text[:max_text_chars],
            }

    # 2. ZIP archives -> safe directory listing + inline text/code extraction
    if ext == ".zip" or eff_mime in ("application/zip", "application/x-zip-compressed"):
        try:
            zip_text = _extract_zip_preview(raw_bytes, fname)
            return {
                "kind": "text",
                "file_name": fname,
                "mime_type": "application/zip",
                "size_bytes": size_bytes,
                "truncated": len(zip_text) >= max_text_chars,
                "text": zip_text[:max_text_chars],
            }
        except Exception as ze:
            logger.debug("ZIP preview fallback for %s: %s", fname, ze)

    # 3. Fallback native document block only for scanned image-only PDFs or legacy binary `.doc`/`.xls`/`.ppt`
    if native_doc_mime and size_bytes <= 15 * 1024 * 1024:
        return {
            "kind": "document",
            "file_name": fname,
            "mime_type": native_doc_mime,
            "size_bytes": size_bytes,
            "content_block": {
                "type": "document",
                "data": base64.b64encode(raw_bytes).decode("ascii"),
                "mime_type": native_doc_mime,
            },
        }

    # 3. Native audio files (MP3, WAV, OGG/voice, M4A, FLAC)
    native_audio_mime = NATIVE_AUDIO_MIMES.get(ext) or (
        eff_mime if eff_mime.startswith("audio/") else None
    )
    if native_audio_mime and size_bytes <= 25 * 1024 * 1024:
        return {
            "kind": "audio",
            "file_name": fname,
            "mime_type": native_audio_mime,
            "size_bytes": size_bytes,
            "content_block": {
                "type": "audio",
                "data": base64.b64encode(raw_bytes).decode("ascii"),
                "mime_type": native_audio_mime,
            },
        }

    # 4. Text / JSON / CSV / Markdown / Code / Config / Log / XML / HTML / SVG (or any valid UTF-8 file)
    is_known_text = (
        ext in TEXT_FILE_EXTENSIONS
        or eff_mime.startswith("text/")
        or eff_mime in (
            "application/json",
            "application/ld+json",
            "application/x-ndjson",
            "application/xml",
            "application/javascript",
            "application/typescript",
            "application/x-yaml",
            "application/toml",
            "application/sql",
            "image/svg+xml",
        )
    )
    decoded = _try_decode_text_bytes(raw_bytes)
    if decoded is not None or is_known_text:
        text_body = decoded if decoded is not None else raw_bytes.decode("utf-8", errors="replace")
        # For `.ipynb` Jupyter notebooks, keep raw JSON or compact huge base64 output blobs if massive
        truncated = len(text_body) > max_text_chars
        sliced = text_body[:max_text_chars]
        return {
            "kind": "text",
            "file_name": fname,
            "mime_type": eff_mime,
            "size_bytes": size_bytes,
            "total_chars": len(text_body),
            "truncated": truncated,
            "text": sliced,
        }

    # 5. Fallback metadata for non-text binary executables/blobs
    return {
        "kind": "binary",
        "file_name": fname,
        "mime_type": eff_mime,
        "size_bytes": size_bytes,
        "text": (
            f"[Binary file `{fname}` ({eff_mime}, {size_bytes:,} bytes) — "
            f"this binary format cannot be decoded as UTF-8 text or PDF/Office/Audio.]"
        ),
    }


def format_inline_file_text_block(parsed_file: dict[str, Any]) -> str:
    """Format a `kind=='text'` (or `too_large` / `binary`) parsed file dict for direct model reading."""
    fname = parsed_file.get("file_name") or "attachment"
    mime = parsed_file.get("mime_type") or "text/plain"
    sz = int(parsed_file.get("size_bytes") or 0)
    trunc_note = (
        f" [Showing first {len(parsed_file.get('text') or ''):,} of {int(parsed_file.get('total_chars') or 0):,} chars]"
        if parsed_file.get("truncated")
        else ""
    )
    body = parsed_file.get("text") or ""
    return (
        f"=== ATTACHED FILE: {fname} ({mime}, {sz:,} bytes){trunc_note} ===\n"
        f"{body}\n"
        f"=== END OF FILE: {fname} ==="
    )


async def analyze_native_file_payload(
    prompt: str,
    parsed_file: dict[str, Any],
    *,
    thinking_level: str = "low",
    model: str = GEMINI_LIGHT_MODEL,
    max_output_tokens: int | None = 3072,
) -> str:
    """Inspect a fallback native `document` (e.g. scanned PDF) or `audio` block with `gemini-3.5-flash-lite`."""
    norm_model = _normalize_model_id(model)
    fname = parsed_file.get("file_name") or "attachment"
    block = parsed_file.get("content_block")
    if not block:
        return format_inline_file_text_block(parsed_file)

    content: list[dict[str, Any]] = [
        {
            "type": "text",
            "text": f"File name: {fname} ({parsed_file.get('mime_type')}, {int(parsed_file.get('size_bytes') or 0):,} bytes)\nTask: {prompt}",
        },
        block,
    ]
    gen_cfg: dict[str, Any] = {"thinking_level": thinking_level}
    if max_output_tokens:
        gen_cfg["max_output_tokens"] = int(max_output_tokens)
    _, _, text = await _create_chat_interaction_with_fallback(
        {
            "model": norm_model,
            "input": [{"type": "user_input", "content": content}],
            "store": False,
            "generation_config": gen_cfg,
        },
        start_model=norm_model,
        base_timeout_sec=120.0,
        require_text_only=True,
    )
    return text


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
    stateless_fallback_input: Any | None = None,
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
    requested_max_tokens = raw_gen_cfg.get("max_output_tokens")

    last_err: BaseException | None = None

    for model_idx, candidate_model in enumerate(models_to_try):
        current_thinking = _normalize_thinking_level_for_model(
            candidate_model, requested_thinking
        )
        current_max_tokens = int(requested_max_tokens) if requested_max_tokens else None
        attempt_timeout = _timeout_for_chat_model(candidate_model, base_timeout_sec)

        for attempt in range(attempts_per_model):
            client = get_gemini_client()
            if not client:
                raise RuntimeError("GEMINI_API_KEY is not configured.")

            req_kwargs = dict(base_kwargs)
            req_kwargs["model"] = candidate_model
            # If retrying or falling back to another model while using stateful `previous_interaction_id`,
            # switch transparently to the full client-side `stateless_fallback_input` history.
            if (
                (model_idx > 0 or attempt > 0)
                and "previous_interaction_id" in req_kwargs
                and stateless_fallback_input is not None
            ):
                req_kwargs.pop("previous_interaction_id", None)
                req_kwargs["input"] = stateless_fallback_input

            if raw_gen_cfg or current_thinking or current_max_tokens:
                gen_cfg = dict(raw_gen_cfg)
                if current_thinking:
                    gen_cfg["thinking_level"] = current_thinking
                if current_max_tokens:
                    gen_cfg["max_output_tokens"] = current_max_tokens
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
                    if is_incomplete_pass:
                        if current_thinking in (
                            "xhigh",
                            "high",
                            "medium",
                            "low",
                        ):
                            current_thinking = _normalize_thinking_level_for_model(
                                candidate_model, _step_down_thinking_level(current_thinking)
                            )
                        if current_max_tokens:
                            current_max_tokens = min(16384, current_max_tokens * 2)
                    await asyncio.sleep(1.5 * (attempt + 1))
                elif model_idx + 1 < len(models_to_try):
                    await asyncio.sleep(0.4)

    assert last_err is not None
    raise last_err


async def generate_text(
    prompt: str,
    *,
    system_instruction: str | None = None,
    thinking_level: str = "minimal",
    model: str = GEMINI_TRANSLATION_MODEL,
    max_output_tokens: int | None = 2048,
    store: bool = False,
) -> str:
    """
    Generate text asynchronously via the Interactions API (defaulting to `gemini-3.5-flash-lite`
    at `thinking_level="minimal"` for fast translations and lightweight direct text prompts).
    """
    norm_model = _normalize_model_id(model)
    gen_cfg: dict[str, Any] = {
        "thinking_level": thinking_level,
    }
    if max_output_tokens:
        gen_cfg["max_output_tokens"] = int(max_output_tokens)
    kwargs: dict[str, Any] = {
        "model": norm_model,
        "input": prompt,
        "store": store,
        "generation_config": gen_cfg,
    }
    if system_instruction:
        kwargs["system_instruction"] = system_instruction

    _, _, text = await _create_chat_interaction_with_fallback(
        kwargs,
        start_model=norm_model,
        base_timeout_sec=90.0,
        require_text_only=True,
    )
    return text


async def describe_images(
    prompt: str,
    images: list[tuple[bytes, str]],
    *,
    thinking_level: str = "medium",
    model: str = GEMINI_CHAT_MODEL,
    max_output_tokens: int | None = 2048,
) -> str:
    """Inspect one or more chat images and answer `prompt` in text."""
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

    gen_cfg: dict[str, Any] = {"thinking_level": thinking_level}
    if max_output_tokens:
        gen_cfg["max_output_tokens"] = int(max_output_tokens)

    _, _, text = await _create_chat_interaction_with_fallback(
        {
            "model": norm_model,
            "input": [{"type": "user_input", "content": content}],
            "store": False,
            "generation_config": gen_cfg,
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
    use_google_search: bool = True,
    thinking_level: str = "high",
    model: str = GEMINI_IMAGE_MODEL,
) -> dict[str, Any]:
    """
    Generate a new image or edit/combine up to 14 reference images using
    `gemini-nano-banana-3` (Nano Banana 3) at `thinking_level="high"` via the GA Interactions API,
    with optional Google Search grounding (`tools=[{"type": "google_search"}]`).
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
    if use_google_search:
        kwargs["tools"] = [{"type": "google_search"}]
    if aspect_ratio and aspect_ratio in VALID_ASPECT_RATIOS:
        kwargs["response_format"] = {
            "type": "image",
            "aspect_ratio": aspect_ratio,
        }

    try:
        interaction = await _create_interaction_with_timeout(kwargs, timeout_sec=240.0)
    except Exception as first_err:
        if use_google_search and "tools" in kwargs:
            logger.warning(
                "Grounded Nano Banana 3 call failed (%s); retrying without google_search tool.",
                first_err,
            )
            fallback_kwargs = {k: v for k, v in kwargs.items() if k != "tools"}
            interaction = await _create_interaction_with_timeout(
                fallback_kwargs, timeout_sec=240.0
            )
        else:
            raise

    img_bytes, img_mime = extract_interaction_image(interaction)
    model_text = extract_interaction_text(interaction)
    citations = extract_interaction_citations(interaction)
    return {
        "image_bytes": img_bytes,
        "mime_type": img_mime,
        "model_text": model_text,
        "citations": citations,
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
    use_web_grounding: bool = False,
    citations_out: list[dict[str, str]] | None = None,
    thinking_level: str = "low",
    model: str = GEMINI_BACKGROUND_MODEL,
    max_output_tokens: int | None = 4096,
    store: bool = False,
) -> Any:
    """
    Generate schema-constrained structured JSON asynchronously (defaulting to `gemini-3.5-flash-lite`
    at `thinking_level="low"` without web grounding for background jobs, with optional grounding for URL subagents).
    """
    norm_model = _normalize_model_id(model)
    gen_cfg: dict[str, Any] = {
        "thinking_level": thinking_level,
    }
    if max_output_tokens:
        gen_cfg["max_output_tokens"] = int(max_output_tokens)
    kwargs: dict[str, Any] = {
        "model": norm_model,
        "input": prompt,
        "store": store,
        "generation_config": gen_cfg,
        "response_format": {
            "type": "text",
            "mime_type": "application/json",
            "schema": schema,
        },
    }
    if system_instruction:
        kwargs["system_instruction"] = system_instruction
    if use_web_grounding:
        kwargs["tools"] = [{"type": "google_search"}, {"type": "url_context"}]

    try:
        inter, _, parsed = await _create_chat_interaction_with_fallback(
            kwargs,
            start_model=norm_model,
            base_timeout_sec=150.0 if use_web_grounding else 120.0,
            require_text_only=True,
            validator=_parse_json_response_text,
        )
        if citations_out is not None:
            existing_urls = {c.get("url") for c in citations_out}
            for cit in extract_interaction_citations(inter, max_citations=6):
                if cit["url"] not in existing_urls:
                    existing_urls.add(cit["url"])
                    citations_out.append(cit)
        return parsed
    except Exception as first_err:
        if use_web_grounding and "tools" in kwargs:
            logger.warning(
                "Grounded generate_json failed (%s); retrying structured JSON without web tools.",
                first_err,
            )
            fallback_kwargs = {k: v for k, v in kwargs.items() if k != "tools"}
            _, _, parsed = await _create_chat_interaction_with_fallback(
                fallback_kwargs,
                start_model=norm_model,
                base_timeout_sec=120.0,
                require_text_only=True,
                validator=_parse_json_response_text,
            )
            return parsed
        raise


_GITHUB_RESERVED_OWNERS = {
    "about",
    "explore",
    "features",
    "gist",
    "login",
    "marketplace",
    "notifications",
    "orgs",
    "pricing",
    "pulls",
    "search",
    "settings",
    "signup",
    "sponsors",
    "topics",
    "trending",
    "users",
}


def _sanitize_public_web_url(raw_url: str) -> str | None:
    """
    Validate and normalize a public `http(s)://` URL for subagent `url_context` hops.
    Rejects private/loopback/link-local hosts, embedded credentials, and non-HTTP schemes.
    """
    cleaned = (raw_url or "").strip().strip("<>\"'` ")
    if not cleaned or len(cleaned) > 2048:
        return None
    try:
        parsed = urlparse(cleaned)
    except Exception:
        return None
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https"):
        return None
    if parsed.username is not None or parsed.password is not None:
        return None
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host or "." not in host:
        return None
    if host in ("localhost", "0.0.0.0") or host.endswith(
        (".local", ".internal", ".localhost", ".arpa")
    ):
        return None
    try:
        ip = ipaddress.ip_address(host)
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_reserved
            or ip.is_multicast
            or ip.is_unspecified
        ):
            return None
    except ValueError:
        pass
    return urlunparse(
        (scheme, parsed.netloc, parsed.path or "/", parsed.params, parsed.query, "")
    )


def _translate_url_for_crawler_and_citation(clean_url: str) -> tuple[str, dict[str, str]]:
    """
    Map known crawler-restricted HTML routes (such as GitHub `/tree/*`, `/commits/*`, `/blob/*`,
    `/commit/*`, which `github.com/robots.txt` blocks for `url_context`) to their public
    `api.github.com` / `raw.githubusercontent.com` equivalents while preserving a friendly
    human-facing citation URL and title.
    """
    parsed = urlparse(clean_url)
    host = (parsed.hostname or "").lower()
    path = (parsed.path or "").rstrip("/")

    # 1. Human `github.com/{owner}/{repo}/...` routes -> crawlable API/raw routes
    if host in ("github.com", "www.github.com"):
        m = re.match(r"^/([^/]+)/([^/]+)(/.*)?$", path)
        if m:
            owner, raw_repo, rest = m.group(1), m.group(2), m.group(3) or ""
            if owner.lower() not in _GITHUB_RESERVED_OWNERS:
                repo = raw_repo[:-4] if raw_repo.endswith(".git") else raw_repo
                m_blob = re.match(r"^/(?:blob|raw)/([^/]+)/(.+)$", rest)
                if m_blob:
                    ref, fpath = m_blob.group(1), m_blob.group(2)
                    crawl = f"https://raw.githubusercontent.com/{owner}/{repo}/{ref}/{fpath}"
                    disp = f"https://github.com/{owner}/{repo}/blob/{ref}/{fpath}"
                    return crawl, {"title": f"{repo}/{posixpath.basename(fpath)}", "url": disp}

                m_tree_path = re.match(r"^/tree/([^/]+)/(.+)$", rest)
                if m_tree_path:
                    ref, dpath = m_tree_path.group(1), m_tree_path.group(2)
                    crawl = f"https://api.github.com/repos/{owner}/{repo}/contents/{dpath}?ref={ref}"
                    return crawl, {"title": f"{repo}/{dpath}", "url": clean_url}

                m_tree_root = re.match(r"^/tree/([^/]+)$", rest)
                if m_tree_root:
                    ref = m_tree_root.group(1)
                    crawl = f"https://api.github.com/repos/{owner}/{repo}/contents?ref={ref}"
                    return crawl, {"title": f"{owner}/{repo} ({ref})", "url": clean_url}

                m_commits_path = re.match(r"^/commits/([^/]+)/(.+)$", rest)
                if m_commits_path:
                    ref, cpath = m_commits_path.group(1), m_commits_path.group(2)
                    ref_clean = ref[:-5] if ref.endswith(".atom") else ref
                    crawl = f"https://api.github.com/repos/{owner}/{repo}/commits?sha={ref_clean}&path={cpath}&per_page=15"
                    disp = f"https://github.com/{owner}/{repo}/commits/{ref_clean}/{cpath}"
                    return crawl, {"title": f"{repo} commits ({cpath})", "url": disp}

                m_commits_ref = re.match(r"^/commits(?:/([^/]+))?$", rest)
                if m_commits_ref:
                    ref = m_commits_ref.group(1) or ""
                    ref_clean = ref[:-5] if ref.endswith(".atom") else ref
                    sha_q = f"sha={ref_clean}&" if ref_clean else ""
                    crawl = f"https://api.github.com/repos/{owner}/{repo}/commits?{sha_q}per_page=15"
                    disp = (
                        f"https://github.com/{owner}/{repo}/commits/{ref_clean}"
                        if ref_clean
                        else f"https://github.com/{owner}/{repo}/commits"
                    )
                    return crawl, {"title": f"{owner}/{repo} commits", "url": disp}

                m_commit = re.match(r"^/commit/([0-9a-fA-F]{7,40})(?:\.(?:patch|diff))?$", rest)
                if m_commit:
                    sha = m_commit.group(1)
                    crawl = f"https://api.github.com/repos/{owner}/{repo}/commits/{sha}"
                    disp = f"https://github.com/{owner}/{repo}/commit/{sha}"
                    return crawl, {"title": f"{repo}@{sha[:7]}", "url": disp}

                m_pull = re.match(r"^/pull/(\d+)(?:/files)?$", rest)
                if m_pull:
                    pr_num = m_pull.group(1)
                    suffix = "/files" if rest.endswith("/files") else ""
                    crawl = f"https://api.github.com/repos/{owner}/{repo}/pulls/{pr_num}{suffix}"
                    return crawl, {"title": f"{repo} PR #{pr_num}", "url": clean_url}

                m_issue = re.match(r"^/issues/(\d+)$", rest)
                if m_issue:
                    iss_num = m_issue.group(1)
                    crawl = f"https://api.github.com/repos/{owner}/{repo}/issues/{iss_num}"
                    return crawl, {"title": f"{repo} #{iss_num}", "url": clean_url}

                if not rest:
                    return clean_url, {"title": f"github.com/{owner}/{repo}", "url": clean_url}

    # 2. Subagent-emitted `api.github.com` or `raw.githubusercontent.com` -> human GitHub citation URL
    if host == "api.github.com":
        m_api_commit = re.match(r"^/repos/([^/]+)/([^/]+)/commits/([0-9a-fA-F]{7,40})$", path)
        if m_api_commit:
            owner, repo, sha = m_api_commit.group(1), m_api_commit.group(2), m_api_commit.group(3)
            return clean_url, {
                "title": f"{repo}@{sha[:7]}",
                "url": f"https://github.com/{owner}/{repo}/commit/{sha}",
            }
        m_api_compare = re.match(r"^/repos/([^/]+)/([^/]+)/compare/(.+)$", path)
        if m_api_compare:
            owner, repo, spec = (
                m_api_compare.group(1),
                m_api_compare.group(2),
                m_api_compare.group(3),
            )
            return clean_url, {
                "title": f"{repo} diff",
                "url": f"https://github.com/{owner}/{repo}/compare/{spec}",
            }
        m_api_commits = re.match(r"^/repos/([^/]+)/([^/]+)/commits$", path)
        if m_api_commits:
            owner, repo = m_api_commits.group(1), m_api_commits.group(2)
            return clean_url, {
                "title": f"{owner}/{repo} commits",
                "url": f"https://github.com/{owner}/{repo}/commits",
            }
        m_api_contents = re.match(r"^/repos/([^/]+)/([^/]+)/contents(?:/(.+))?$", path)
        if m_api_contents:
            owner, repo, cpath = (
                m_api_contents.group(1),
                m_api_contents.group(2),
                m_api_contents.group(3) or "",
            )
            disp = (
                f"https://github.com/{owner}/{repo}/tree/main/{cpath}"
                if cpath
                else f"https://github.com/{owner}/{repo}"
            )
            lbl = f"{repo}/{cpath}" if cpath else f"{owner}/{repo}"
            return clean_url, {"title": lbl, "url": disp}

    if host == "raw.githubusercontent.com":
        m_raw = re.match(r"^/([^/]+)/([^/]+)/([^/]+)/(.+)$", path)
        if m_raw:
            owner, repo, ref, fpath = (
                m_raw.group(1),
                m_raw.group(2),
                m_raw.group(3),
                m_raw.group(4),
            )
            return clean_url, {
                "title": f"{repo}/{posixpath.basename(fpath)}",
                "url": f"https://github.com/{owner}/{repo}/blob/{ref}/{fpath}",
            }

    short_host = host.lstrip("www.")
    tail = posixpath.basename(path) if path and path != "/" else ""
    label = f"{short_host}/{tail}" if tail and len(tail) <= 28 else short_host
    return clean_url, {"title": label[:60], "url": clean_url}


URL_EXPLORER_HOP_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "hop_findings": {
            "type": "string",
            "description": (
                "Thorough factual findings extracted from the URL(s) inspected in this hop "
                "(include exact quotes, numbers, commit SHAs, file paths, diffs, or details relevant to the goal)."
            ),
        },
        "is_complete": {
            "type": "boolean",
            "description": (
                "True once the research goal is fully answered or no promising deeper links exist; "
                "False if deeper sub-URLs found on or derived from these pages must be explored in the next subagent hop."
            ),
        },
        "next_urls": {
            "type": "array",
            "items": {"type": "string"},
            "description": (
                "Up to 4 full https:// (or http://) URLs to inspect in the next subagent hop when is_complete is false. "
                "Empty array when is_complete is true."
            ),
        },
        "next_hop_reason": {
            "type": "string",
            "description": "Concise instruction for what the next subagent hop should look for in next_urls.",
        },
    },
    "required": ["hop_findings", "is_complete", "next_urls", "next_hop_reason"],
}

URL_EXPLORER_SYSTEM_PROMPT = """You are an isolated **Chained Web & URL Context Extraction Subagent** running on `gemini-3.5-flash-lite`.

HOW YOUR MULTI-HOP CHAIN WORKS:
1. In THIS hop, use `url_context` to read ONLY the explicit URL(s) listed under `URLS TO INSPECT IN THIS HOP` (you may also use `google_search` if a page is unreachable or needs a quick search lookup).
2. Extract specific, concrete facts, code, diffs, numbers, commit SHAs, headings, and quotes directly relevant to `RESEARCH GOAL` into `hop_findings` so the primary `gemini-helium` model can synthesize the final answer.
3. Do NOT attempt to call `url_context` on unprovided sub-URLs inside the current hop! Instead, whenever answering `RESEARCH GOAL` requires following deeper links found on the page (or deterministic sub-URLs derived from the page), set `is_complete = false` and output up to 4 full `https://...` URLs in `next_urls`. The orchestrator will immediately spawn the next subagent hop with those `next_urls` explicitly placed in its prompt so `url_context` can read them cleanly!
4. Once `RESEARCH GOAL` is thoroughly answered, set `is_complete = true` and `next_urls = []`.

GITHUB REPOSITORY NAVIGATION TIP:
- `github.com/robots.txt` blocks crawlers on HTML routes like `/tree/*`, `/commits/*`, and `/commit/*`, whereas GitHub's public REST API and Raw endpoints work cleanly in `url_context`!
- Whenever exploring deeper into `https://github.com/{owner}/{repo}`, prefer requesting:
  • Directory listing: `https://api.github.com/repos/{owner}/{repo}/contents/{path}` (or `/contents` for root)
  • Recent commits: `https://api.github.com/repos/{owner}/{repo}/commits?per_page=15` (or `&path={file_path}`)
  • Specific commit diff & changed files: `https://api.github.com/repos/{owner}/{repo}/commits/{sha}`
  • Full raw file source: `https://raw.githubusercontent.com/{owner}/{repo}/{branch_or_sha}/{file_path}`
"""


async def explore_urls_chained(
    *,
    goal: str,
    seed_urls: list[str],
    max_hops: int = 3,
    max_urls_per_hop: int = 4,
    max_total_urls: int = 10,
    citations_out: list[dict[str, str]] | None = None,
    thinking_level: str = "low",
    model: str = GEMINI_LIGHT_MODEL,
) -> dict[str, Any]:
    """
    Run a bounded chain of isolated `gemini-3.5-flash-lite` URL-Context crawler/extractor subagents
    (`Hop 1 -> Hop 2 -> ...`) so `gemini-helium` is reserved strictly for final synthesis.
    Each hop places its target URLs explicitly in `user_input` so `url_context` is authorized to
    read deeper linked/derived sub-pages without carrying any private user/DB context.
    """
    clean_goal = (goal or "").strip()[:1500]
    if not clean_goal:
        return {"ok": False, "error": "Empty research goal."}

    clamped_hops = min(4, max(1, int(max_hops or 3)))
    clamped_per_hop = min(4, max(1, int(max_urls_per_hop or 4)))
    clamped_total = min(12, max(1, int(max_total_urls or 10)))

    visited_crawl_urls: set[str] = set()
    collected_citations: list[dict[str, str]] = []
    seen_cit_urls: set[str] = set()

    def _record_citation(cit: dict[str, str]) -> None:
        u = (cit.get("url") or "").strip()
        if u and u not in seen_cit_urls:
            seen_cit_urls.add(u)
            collected_citations.append({"title": (cit.get("title") or u)[:80], "url": u})

    current_candidates: list[str] = list(seed_urls or [])
    current_focus = ""
    hop_trail: list[dict[str, Any]] = []

    for hop_num in range(1, clamped_hops + 1):
        if len(visited_crawl_urls) >= clamped_total:
            break

        hop_crawl_urls: list[str] = []
        hop_display_urls: list[str] = []
        for raw_u in current_candidates:
            if len(hop_crawl_urls) >= clamped_per_hop or (
                len(visited_crawl_urls) + len(hop_crawl_urls)
            ) >= clamped_total:
                break
            sanitized = _sanitize_public_web_url(raw_u)
            if not sanitized:
                continue
            crawl_u, cit_info = _translate_url_for_crawler_and_citation(sanitized)
            if crawl_u in visited_crawl_urls:
                continue
            visited_crawl_urls.add(crawl_u)
            hop_crawl_urls.append(crawl_u)
            hop_display_urls.append(cit_info["url"])
            _record_citation(cit_info)

        if not hop_crawl_urls:
            break

        prior_block = ""
        if hop_trail:
            prior_lines = [
                f"• Hop {h['hop']} ({', '.join(h['urls'])}):\n  {h['findings'][:1800]}"
                for h in hop_trail
            ]
            prior_block = "\n\nPRIOR HOP FINDINGS:\n" + "\n".join(prior_lines)

        visited_block = "\n".join(f"- {u}" for u in sorted(visited_crawl_urls))
        inspect_block = "\n".join(f"- {u}" for u in hop_crawl_urls)
        focus_line = f"\nHOP FOCUS: {current_focus}" if current_focus else ""
        final_hop_note = (
            "\nNOTE: This is the final hop budget — set `is_complete = true` and synthesize all findings gathered."
            if hop_num == clamped_hops or len(visited_crawl_urls) >= clamped_total
            else ""
        )

        hop_prompt = (
            f"RESEARCH GOAL: {clean_goal}\n"
            f"CURRENT HOP: {hop_num} of {clamped_hops}{focus_line}{final_hop_note}"
            f"{prior_block}\n\n"
            f"ALREADY VISITED URLS (do not request these again):\n{visited_block}\n\n"
            f"URLS TO INSPECT IN THIS HOP:\n{inspect_block}"
        )

        hop_model_citations: list[dict[str, str]] = []
        try:
            hop_res = await generate_json(
                hop_prompt,
                URL_EXPLORER_HOP_SCHEMA,
                system_instruction=URL_EXPLORER_SYSTEM_PROMPT,
                use_web_grounding=True,
                citations_out=hop_model_citations,
                thinking_level=thinking_level,
                model=model,
                max_output_tokens=3072,
            )
        except Exception as exc:
            logger.warning("URL explorer subagent hop %d failed: %s", hop_num, exc)
            hop_trail.append(
                {
                    "hop": hop_num,
                    "urls": hop_display_urls,
                    "crawl_urls": hop_crawl_urls,
                    "findings": f"(Subagent hop {hop_num} encountered an error: {exc})",
                }
            )
            break

        for mc in hop_model_citations:
            san_mc = _sanitize_public_web_url(mc.get("url") or "")
            if san_mc and urlparse(san_mc).hostname in (
                "api.github.com",
                "raw.githubusercontent.com",
            ):
                _, mapped_mc = _translate_url_for_crawler_and_citation(san_mc)
                _record_citation(mapped_mc)
            else:
                _record_citation(mc)

        if not isinstance(hop_res, dict):
            break

        findings_text = (hop_res.get("hop_findings") or "").strip()
        hop_trail.append(
            {
                "hop": hop_num,
                "urls": hop_display_urls,
                "crawl_urls": hop_crawl_urls,
                "findings": findings_text,
            }
        )

        if bool(hop_res.get("is_complete")) or hop_num >= clamped_hops:
            break

        next_raw = hop_res.get("next_urls") or []
        if not isinstance(next_raw, list) or not next_raw:
            break
        current_candidates = [str(u) for u in next_raw if str(u).strip()]
        current_focus = str(hop_res.get("next_hop_reason") or "").strip()[:300]

    if not hop_trail:
        return {
            "ok": False,
            "error": "No valid public HTTP/HTTPS URLs were provided to explore.",
        }

    if citations_out is not None:
        existing = {c.get("url") for c in citations_out}
        for cit in collected_citations:
            if cit["url"] not in existing and len(citations_out) < 6:
                existing.add(cit["url"])
                citations_out.append(cit)

    return {
        "ok": True,
        "hops_executed": len(hop_trail),
        "total_urls_inspected": len(visited_crawl_urls),
        "hops": hop_trail,
        "sources": collected_citations[:6],
    }


async def run_agentic_interaction(
    input_text: str,
    *,
    system_instruction: str,
    tools: list[dict[str, Any]],
    tool_executor: Callable[[str, dict[str, Any]], Awaitable[Any]],
    input_images: list[tuple[bytes, str]] | None = None,
    input_files: list[dict[str, Any]] | None = None,
    citations_out: list[dict[str, str]] | None = None,
    thinking_level: str = DEFAULT_ASK_THINKING_LEVEL,
    max_output_tokens: int | None = DEFAULT_ASK_MAX_OUTPUT_TOKENS,
    max_tool_rounds: int = 4,
    model: str = GEMINI_CHAT_MODEL,
    store: bool = True,
) -> str:
    """
    Execute an async multimodal-input (text + images + locally-parsed files/audio) + built-in web
    grounding (`google_search`, `url_context`) + custom function-calling interaction using
    `gemini-helium` at `thinking_level="medium"` with `store=True` + `previous_interaction_id`
    stateful implicit caching across tool rounds (plus automatic stateless fallback on retries).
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
    for parsed_file in (input_files or [])[:4]:
        f_kind = parsed_file.get("kind")
        if f_kind in ("document", "audio") and parsed_file.get("content_block"):
            user_content.append(
                {
                    "type": "text",
                    "text": (
                        f"[Attached {f_kind} file below: `{parsed_file.get('file_name')}` "
                        f"({parsed_file.get('mime_type')}, {int(parsed_file.get('size_bytes') or 0):,} bytes)]"
                    ),
                }
            )
            user_content.append(parsed_file["content_block"])
        else:
            user_content.append(
                {
                    "type": "text",
                    "text": format_inline_file_text_block(parsed_file),
                }
            )

    history: list[dict[str, Any]] = [
        {
            "type": "user_input",
            "content": user_content,
        }
    ]

    active_model = _normalize_model_id(model)
    seen_citation_urls: set[str] = set()
    prev_interaction_id: str | None = None
    prev_interaction_model: str | None = None
    pending_function_results: list[dict[str, Any]] = []

    def _collect_citations(inter: Any) -> None:
        if citations_out is None:
            return
        for cit in extract_interaction_citations(inter, max_citations=6):
            if cit["url"] not in seen_citation_urls and len(citations_out) < 5:
                seen_citation_urls.add(cit["url"])
                citations_out.append(cit)

    gen_cfg: dict[str, Any] = {"thinking_level": thinking_level}
    if max_output_tokens:
        gen_cfg["max_output_tokens"] = int(max_output_tokens)

    for _round in range(max_tool_rounds):
        use_stateful_turn = bool(
            store
            and prev_interaction_id
            and pending_function_results
            and prev_interaction_model == active_model
        )
        req_kwargs: dict[str, Any] = {
            "model": active_model,
            "system_instruction": system_instruction,
            "input": pending_function_results if use_stateful_turn else history,
            "store": store,
            "generation_config": dict(gen_cfg),
        }
        if use_stateful_turn:
            req_kwargs["previous_interaction_id"] = prev_interaction_id
        if tools:
            req_kwargs["tools"] = tools

        interaction, active_model, text = await _create_chat_interaction_with_fallback(
            req_kwargs,
            start_model=active_model,
            base_timeout_sec=120.0,
            require_text_or_tool=True,
            require_text_only=False,
            stateless_fallback_input=history if use_stateful_turn else None,
        )
        _collect_citations(interaction)
        steps = getattr(interaction, "steps", None) or []

        function_calls = [s for s in steps if getattr(s, "type", None) == "function_call"]
        if not function_calls:
            return text

        inter_id = getattr(interaction, "id", None)
        prev_interaction_id = str(inter_id) if (store and inter_id) else None
        prev_interaction_model = active_model if prev_interaction_id else None

        for step in steps:
            if hasattr(step, "model_dump"):
                history.append(step.model_dump(exclude_none=True))
            elif isinstance(step, dict):
                history.append(step)

        round_results: list[dict[str, Any]] = []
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
            fr_item = {
                "type": "function_result",
                "name": fn_name,
                "call_id": getattr(fc, "id", ""),
                "result": [{"type": "text", "text": res_str}],
            }
            history.append(fr_item)
            round_results.append(fr_item)

        pending_function_results = round_results

    # All `max_tool_rounds` rounds made tool calls; run a dedicated final text synthesis turn
    synth_prompt_step = {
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
    }
    synthesis_history: list[dict[str, Any]] = [*history, synth_prompt_step]
    use_stateful_synth = bool(
        store
        and prev_interaction_id
        and pending_function_results
        and prev_interaction_model == active_model
    )
    synth_kwargs: dict[str, Any] = {
        "model": active_model,
        "system_instruction": system_instruction,
        "input": (
            [*pending_function_results, synth_prompt_step]
            if use_stateful_synth
            else synthesis_history
        ),
        "store": store,
        "generation_config": dict(gen_cfg),
    }
    if use_stateful_synth:
        synth_kwargs["previous_interaction_id"] = prev_interaction_id
    if tools:
        synth_kwargs["tools"] = tools

    synth_interaction, _, final_text = await _create_chat_interaction_with_fallback(
        synth_kwargs,
        start_model=active_model,
        base_timeout_sec=120.0,
        require_text_or_tool=True,
        require_text_only=True,
        stateless_fallback_input=synthesis_history if use_stateful_synth else None,
    )
    _collect_citations(synth_interaction)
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
