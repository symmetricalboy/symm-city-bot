import html
import json
import logging
import re
from datetime import datetime
from zoneinfo import ZoneInfo, available_timezones

import httpx
from telegram import Update
from telegram.constants import ChatAction, ParseMode
from telegram.ext import CallbackContext

from database import db

logger = logging.getLogger(__name__)

_ALL_IANA_ZONES: dict[str, str] = {tz.lower(): tz for tz in available_timezones()}

# Build offline leaf-city lookup (e.g. "new york" -> "America/New_York", "athens" -> "Europe/Athens")
_IANA_CITY_LOOKUP: dict[str, str] = {}
for _tz in sorted(available_timezones()):
    if "/" in _tz and not _tz.startswith(("Etc/", "SystemV/", "posix/", "right/")):
        _leaf = _tz.rsplit("/", 1)[-1].replace("_", " ").lower()
        _IANA_CITY_LOOKUP.setdefault(_leaf, _tz)

# Common timezone abbreviations & country/region defaults -> (IANA timezone, display label)
_COMMON_ALIASES: dict[str, tuple[str, str]] = {
    "utc": ("UTC", "UTC"),
    "gmt": ("Etc/GMT", "GMT"),
    "est": ("America/New_York", "Eastern Time (US & Canada)"),
    "edt": ("America/New_York", "Eastern Time (US & Canada)"),
    "et": ("America/New_York", "Eastern Time (US & Canada)"),
    "cst": ("America/Chicago", "Central Time (US & Canada)"),
    "cdt": ("America/Chicago", "Central Time (US & Canada)"),
    "ct": ("America/Chicago", "Central Time (US & Canada)"),
    "mst": ("America/Denver", "Mountain Time (US & Canada)"),
    "mdt": ("America/Denver", "Mountain Time (US & Canada)"),
    "mt": ("America/Denver", "Mountain Time (US & Canada)"),
    "pst": ("America/Los_Angeles", "Pacific Time (US & Canada)"),
    "pdt": ("America/Los_Angeles", "Pacific Time (US & Canada)"),
    "pt": ("America/Los_Angeles", "Pacific Time (US & Canada)"),
    "akst": ("America/Anchorage", "Alaska Time"),
    "akdt": ("America/Anchorage", "Alaska Time"),
    "hst": ("Pacific/Honolulu", "Hawaii Time"),
    "bst": ("Europe/London", "London, United Kingdom"),
    "cet": ("Europe/Berlin", "Central European Time"),
    "cest": ("Europe/Berlin", "Central European Time"),
    "eet": ("Europe/Athens", "Eastern European Time"),
    "eest": ("Europe/Athens", "Eastern European Time"),
    "wet": ("Europe/Lisbon", "Western European Time"),
    "west": ("Europe/Lisbon", "Western European Time"),
    "msk": ("Europe/Moscow", "Moscow, Russia"),
    "irst": ("Asia/Tehran", "Tehran, Iran"),
    "trt": ("Europe/Istanbul", "Istanbul, Turkey"),
    "ist": ("Asia/Kolkata", "India Standard Time"),
    "jst": ("Asia/Tokyo", "Tokyo, Japan"),
    "kst": ("Asia/Seoul", "Seoul, South Korea"),
    "hkt": ("Asia/Hong_Kong", "Hong Kong"),
    "sgt": ("Asia/Singapore", "Singapore"),
    "awst": ("Australia/Perth", "Perth, Australia"),
    "acst": ("Australia/Adelaide", "Adelaide, Australia"),
    "aest": ("Australia/Sydney", "Sydney, Australia"),
    "aedt": ("Australia/Sydney", "Sydney, Australia"),
    "nzst": ("Pacific/Auckland", "Auckland, New Zealand"),
    "nzdt": ("Pacific/Auckland", "Auckland, New Zealand"),
    "brt": ("America/Sao_Paulo", "São Paulo, Brazil"),
    # Common country / nickname shortcuts
    "nyc": ("America/New_York", "New York, NY"),
    "la": ("America/Los_Angeles", "Los Angeles, CA"),
    "sf": ("America/Los_Angeles", "San Francisco, CA"),
    "dc": ("America/New_York", "Washington, D.C."),
    "uk": ("Europe/London", "United Kingdom"),
    "england": ("Europe/London", "England, United Kingdom"),
    "scotland": ("Europe/London", "Scotland, United Kingdom"),
    "ireland": ("Europe/Dublin", "Ireland"),
    "france": ("Europe/Paris", "France"),
    "germany": ("Europe/Berlin", "Germany"),
    "italy": ("Europe/Rome", "Italy"),
    "spain": ("Europe/Madrid", "Spain"),
    "portugal": ("Europe/Lisbon", "Portugal"),
    "netherlands": ("Europe/Amsterdam", "Netherlands"),
    "greece": ("Europe/Athens", "Greece"),
    "slovakia": ("Europe/Bratislava", "Slovakia"),
    "ukraine": ("Europe/Kyiv", "Ukraine"),
    "turkey": ("Europe/Istanbul", "Turkey"),
    "russia": ("Europe/Moscow", "Moscow, Russia"),
    "iran": ("Asia/Tehran", "Iran"),
    "afghanistan": ("Asia/Kabul", "Afghanistan"),
    "india": ("Asia/Kolkata", "India"),
    "indonesia": ("Asia/Jakarta", "Jakarta, Indonesia"),
    "japan": ("Asia/Tokyo", "Japan"),
    "south korea": ("Asia/Seoul", "South Korea"),
    "korea": ("Asia/Seoul", "South Korea"),
    "china": ("Asia/Shanghai", "China"),
    "australia": ("Australia/Sydney", "Sydney, Australia"),
    "new zealand": ("Pacific/Auckland", "New Zealand"),
    "brazil": ("America/Sao_Paulo", "São Paulo, Brazil"),
    "canada": ("America/Toronto", "Toronto, Canada"),
    "usa": ("America/New_York", "United States (Eastern)"),
}

_US_STATE_ABBR: dict[str, str] = {
    "al": "alabama", "ak": "alaska", "az": "arizona", "ar": "arkansas",
    "ca": "california", "co": "colorado", "ct": "connecticut", "de": "delaware",
    "fl": "florida", "ga": "georgia", "hi": "hawaii", "id": "idaho",
    "il": "illinois", "in": "indiana", "ia": "iowa", "ks": "kansas",
    "ky": "kentucky", "la": "louisiana", "me": "maine", "md": "maryland",
    "ma": "massachusetts", "mi": "michigan", "mn": "minnesota", "ms": "mississippi",
    "mo": "missouri", "mt": "montana", "ne": "nebraska", "nv": "nevada",
    "nh": "new hampshire", "nj": "new jersey", "nm": "new mexico", "ny": "new york",
    "nc": "north carolina", "nd": "north dakota", "oh": "ohio", "ok": "oklahoma",
    "or": "oregon", "pa": "pennsylvania", "ri": "rhode island", "sc": "south carolina",
    "sd": "south dakota", "tn": "tennessee", "tx": "texas", "ut": "utah",
    "vt": "vermont", "va": "virginia", "wa": "washington", "wv": "west virginia",
    "wi": "wisconsin", "wy": "wyoming", "dc": "washington",
}

_UTC_OFFSET_RE = re.compile(r"^(?:utc|gmt)\s*([+-])\s*(\d{1,2})(?::?00)?$", re.IGNORECASE)


def get_ordinal_suffix(day: int) -> str:
    """Return the ordinal suffix for a given day (1-31)."""
    if 11 <= (day % 100) <= 13:
        return "th"
    return {1: "st", 2: "nd", 3: "rd"}.get(day % 10, "th")


def format_time_string(location_name: str, target_name: str | None, tz_info: ZoneInfo) -> str:
    """Format the exact output string utilizing native python time calculations."""
    now = datetime.now(tz_info)
    day = now.day
    suffix = get_ordinal_suffix(day)

    date_str = now.strftime(f"%A, %B {day}{suffix} - %I:%M%p")
    if " - 0" in date_str:
        date_str = date_str.replace(" - 0", " - ")

    if target_name:
        return (
            f"{html.escape(target_name)}\n"
            f"<b>{html.escape(location_name)}</b>\n"
            f"{date_str}"
        )
    return f"<b>{html.escape(location_name)}</b>\n{date_str}"


def _is_valid_iana(tz_name: str | None) -> bool:
    if not tz_name:
        return False
    try:
        ZoneInfo(tz_name)
        return True
    except Exception:
        return False


def _format_geocode_display_name(entry: dict) -> str:
    name = (entry.get("name") or "").strip()
    admin1 = (entry.get("admin1") or "").strip()
    country = (entry.get("country") or "").strip()
    country_code = (entry.get("country_code") or "").strip().upper()

    if country_code in ("US", "CA") and admin1 and admin1.lower() != name.lower():
        return f"{name}, {admin1}"
    if country and country.lower() != name.lower():
        if admin1 and admin1.lower() not in (name.lower(), country.lower()) and len(name) < 20:
            return f"{name}, {country}"
        return f"{name}, {country}"
    return name or entry.get("timezone") or "Unknown"


async def _geocode_open_meteo(query: str) -> dict | None:
    """Look up a city/place via Open-Meteo's free keyless Geocoding API and return IANA timezone."""
    parts = [p.strip() for p in query.split(",") if p.strip()]
    primary_name = parts[0] if parts else query.strip()
    region_hint = parts[1].lower() if len(parts) > 1 else ""
    expanded_hint = _US_STATE_ABBR.get(region_hint, region_hint)

    queries_to_try = [query.strip()]
    if primary_name and primary_name.lower() != query.strip().lower():
        queries_to_try.append(primary_name)

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            for q in queries_to_try:
                resp = await client.get(
                    "https://geocoding-api.open-meteo.com/v1/search",
                    params={
                        "name": q,
                        "count": 8,
                        "language": "en",
                        "format": "json",
                    },
                )
                if resp.status_code != 200:
                    continue
                results = resp.json().get("results") or []
                valid_results = [r for r in results if _is_valid_iana(r.get("timezone"))]
                if not valid_results:
                    continue

                chosen = valid_results[0]
                if expanded_hint:
                    for cand in valid_results:
                        c_admin = (cand.get("admin1") or "").lower()
                        c_country = (cand.get("country") or "").lower()
                        c_code = (cand.get("country_code") or "").lower()
                        if (
                            expanded_hint in c_admin
                            or expanded_hint in c_country
                            or region_hint == c_code
                        ):
                            chosen = cand
                            break

                return {
                    "timezone": chosen["timezone"],
                    "location_name": _format_geocode_display_name(chosen),
                }
    except Exception as e:
        logger.warning("Open-Meteo geocoding lookup failed for %r: %s", query, e)
    return None


async def resolve_location(location_str: str) -> dict | None:
    """
    Resolve a location, timezone abbreviation, UTC offset, or IANA timezone string
    into `{"timezone": "<IANA>", "location_name": "<Display Name>"}` without AI calls.
    """
    if not location_str or not location_str.strip():
        return None

    cleaned = " ".join(location_str.strip().split())
    low = cleaned.lower()

    # 1. Common abbreviations & country names (checked before legacy POSIX fixed-offset zones like EST/CET)
    if low in _COMMON_ALIASES:
        tz_name, label = _COMMON_ALIASES[low]
        if _is_valid_iana(tz_name):
            return {"timezone": tz_name, "location_name": label}

    # 2. Exact IANA timezone (e.g. "America/Chicago", "Europe/Athens")
    iana_candidate = _ALL_IANA_ZONES.get(low) or _ALL_IANA_ZONES.get(low.replace(" ", "_"))
    if iana_candidate and _is_valid_iana(iana_candidate):
        if "/" in iana_candidate and not iana_candidate.startswith("Etc/"):
            city_label = iana_candidate.rsplit("/", 1)[-1].replace("_", " ")
            display = f"{city_label} ({iana_candidate})"
        else:
            display = iana_candidate
        return {"timezone": iana_candidate, "location_name": display}

    # 3. Explicit UTC/GMT integer hour offsets (e.g. "UTC+2", "GMT-6")
    m_off = _UTC_OFFSET_RE.match(low)
    if m_off:
        sign_char, hours_str = m_off.group(1), m_off.group(2)
        hours = int(hours_str)
        if hours == 0:
            return {"timezone": "UTC", "location_name": "UTC"}
        if 1 <= hours <= 14:
            # POSIX Etc/GMT uses inverted signs: Etc/GMT-2 == UTC+2, Etc/GMT+6 == UTC-6
            etc_sign = "-" if sign_char == "+" else "+"
            etc_zone = f"Etc/GMT{etc_sign}{hours}"
            if _is_valid_iana(etc_zone):
                return {"timezone": etc_zone, "location_name": f"UTC{sign_char}{hours}"}

    # 4. Free non-AI city/place geocoding via Open-Meteo
    geocoded = await _geocode_open_meteo(cleaned)
    if geocoded:
        return geocoded

    # 5. Offline fallback to IANA city leaf names (e.g. "tokyo" -> "Asia/Tokyo")
    city_only = low.split(",", 1)[0].strip()
    for key in (low, city_only):
        if key in _IANA_CITY_LOOKUP:
            tz_name = _IANA_CITY_LOOKUP[key]
            if _is_valid_iana(tz_name):
                city_label = tz_name.rsplit("/", 1)[-1].replace("_", " ")
                return {"timezone": tz_name, "location_name": f"{city_label} ({tz_name})"}

    return None


async def settime_cmd(update: Update, context: CallbackContext):
    """Handle the /settime <location> command."""
    if not update.effective_user or not update.message:
        return

    location_input = " ".join(context.args) if context.args else ""
    if not location_input:
        await update.message.reply_text(
            "Please provide a location. Usage: `/settime <location>`\nExample: `/settime Tokyo`",
            parse_mode=ParseMode.MARKDOWN,
        )
        return

    chat_id = update.effective_chat.id
    thread_id = update.message.message_thread_id

    try:
        await context.bot.send_chat_action(
            chat_id=chat_id,
            action=ChatAction.TYPING,
            message_thread_id=thread_id if update.effective_chat.is_forum else None,
        )
    except Exception:
        pass

    resolved = await resolve_location(location_input)

    if not resolved:
        await update.message.reply_text(
            "I couldn't figure out the standard timezone for that location. Please try being more specific, "
            "like a major city near you, or an IANA timezone name (e.g. 'Minneapolis, MN' or 'America/Chicago')."
        )
        return

    user_id = update.effective_user.id

    try:
        location_json = json.dumps(resolved)
        await db.update_user_location(user_id, location_json)
        await update.message.reply_text(
            f"✅ Success! Your location has been securely set to: <b>{html.escape(resolved['location_name'])}</b> ({html.escape(resolved['timezone'])})",
            parse_mode=ParseMode.HTML,
            reply_to_message_id=update.message.message_id,
        )
        try:
            from achievements_engine import schedule_counter_and_achievement_check

            schedule_counter_and_achievement_check(user_id, "cmd_settime", delta=1)
        except Exception:
            pass
    except Exception as e:
        logger.error("Error saving location for user %s: %s", user_id, e)
        await update.message.reply_text(
            "An error occurred while trying to save your location. Please try again later.",
        )


async def time_cmd(update: Update, context: CallbackContext):
    """Handle the /time <location | @username> command."""
    if not update.effective_user or not update.message:
        return

    chat_id = update.effective_chat.id
    thread_id = update.message.message_thread_id

    target = " ".join(context.args).strip().lower() if context.args else ""

    city_aliases = [
        "",
        "symm",
        "symm.city",
        "symm city",
        "city",
        "utc",
    ]

    target_name = None
    resolved_location = None

    if target in city_aliases:
        resolved_location = {"timezone": "UTC", "location_name": "symm.city (UTC)"}
    elif target.startswith("@"):
        username = target.lstrip("@")
        user = await db.get_user_by_username(username)

        if user and user.get("location"):
            try:
                resolved_location = json.loads(user["location"])
                target_name = (
                    user.get("display_name") or f"@{user.get('username') or username}"
                )
            except json.JSONDecodeError:
                raw_location = user["location"]
                target_name = (
                    user.get("display_name") or f"@{user.get('username') or username}"
                )
                resolved_location = await resolve_location(raw_location)
        else:
            await update.message.reply_text(
                f"User @{username} has not set a location or doesn't exist.\n"
                "You can set your own location using `/settime <location>`.\n"
                "Example: `/settime Tokyo`",
                parse_mode=ParseMode.MARKDOWN,
            )
            return
    else:
        resolved_location = await resolve_location(target)

    if not resolved_location:
        await update.message.reply_text(
            "I couldn't calculate the standard timezone for that location. Please try being more specific.",
        )
        return

    try:
        tz_info = ZoneInfo(resolved_location["timezone"])
        answer_text = format_time_string(
            resolved_location["location_name"], target_name, tz_info
        )

        await context.bot.send_message(
            chat_id=chat_id,
            message_thread_id=thread_id,
            text=answer_text,
            parse_mode=ParseMode.HTML,
        )
        if update.effective_user and not getattr(update.effective_user, "is_bot", True):
            try:
                from achievements_engine import schedule_counter_and_achievement_check

                schedule_counter_and_achievement_check(
                    update.effective_user.id, "cmd_time", delta=1
                )
            except Exception:
                pass

    except Exception as e:
        logger.error(
            "Error handling /time command (timezone %s): %s",
            resolved_location.get("timezone"),
            e,
        )
        await context.bot.send_message(
            chat_id=chat_id,
            message_thread_id=thread_id,
            text="I ran into an internal error resolving the math for that specific time zone.",
        )
