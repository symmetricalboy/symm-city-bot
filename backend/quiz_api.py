"""
FastAPI Backend for Quiz Show (`/api/quiz/*`) — Dual-Channel Group + Mini App Trivia Stage.

Supports:
  - Live active question spotlight with 24-hour countdown timer
  - Interactive question hosting directly from the Mini App (with live group-chat posting or queueing)
  - Interactive answer guessing directly from the Mini App (with group-chat victory & next-question announcements)
  - Exact queue position inspection & per-question cancellation (for queued or active questions)
  - Answer reveal on answered, cancelled, and 24-hour expired questions
"""

from __future__ import annotations

import logging
import os
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from telegram import ChatMember

from achievements_engine import schedule_achievement_check
from database import db
from group_announcer import get_announcer_application
from handlers.cxp import calculate_level
from handlers.games import (
    _normalize_answer,
    _parse_accepted_answers,
    _post_question_to_group,
    announce_quiz_cancelled_to_group,
    announce_quiz_win_to_group,
    settle_and_announce_expired_quiz_if_any,
)
from triad_api import get_authenticated_user

logger = logging.getLogger(__name__)

quiz_router = APIRouter(prefix="/api/quiz", tags=["quiz"])


MAX_QUIZ_PRIZE_CXP = 50_000
MAX_QUIZ_GUESS_COST = 2_500


def max_allowed_guess_cost(prize_cxp: int) -> int:
    return min(MAX_QUIZ_GUESS_COST, max(25, int(prize_cxp) // 4))


class CreateQuizQuestionRequest(BaseModel):
    question_text: str = Field(min_length=1, max_length=1000)
    answer_text: str = Field(min_length=1, max_length=1000)
    prize_cxp: int = Field(ge=1, le=MAX_QUIZ_PRIZE_CXP)
    guess_cost: int = Field(ge=0, le=MAX_QUIZ_GUESS_COST)


class SubmitQuizAnswerRequest(BaseModel):
    guess: str = Field(min_length=1, max_length=250)


class CancelQuizQuestionRequest(BaseModel):
    question_id: int | None = None


def _get_bot():
    app = get_announcer_application()
    return getattr(app, "bot", None) if app is not None else None


def _get_owner_id() -> int | None:
    raw = os.getenv("BOT_OWNER_ID")
    if not raw:
        return None
    try:
        return int(raw)
    except ValueError:
        return None


async def _check_is_group_admin(user_id: int) -> bool:
    owner_id = _get_owner_id()
    if owner_id is not None and int(user_id) == owner_id:
        return True
    bot = _get_bot()
    if bot is None:
        return False
    config = await db.get_config()
    main_group_id = config.get("main_group_id") if config else None
    if not main_group_id:
        return False
    try:
        member = await bot.get_chat_member(int(main_group_id), int(user_id))
        return member.status in (ChatMember.ADMINISTRATOR, ChatMember.OWNER)
    except Exception:
        return False


async def _ensure_user_and_build_state(auth_user: dict) -> dict[str, Any]:
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")

    await db.update_user_display_name(uid, disp, uname)
    await settle_and_announce_expired_quiz_if_any(_get_bot())

    u_row = await db.get_user(uid)
    cur_cxp = int((u_row.get("cxp") or 0) if u_row else 0)
    is_admin = await _check_is_group_admin(uid)
    q_state = await db.get_quiz_show_state(uid)

    return {
        "user": {
            "user_id": uid,
            "display_name": disp,
            "username": uname,
            "cxp": cur_cxp,
            "level": calculate_level(cur_cxp),
            "is_admin": is_admin,
        },
        **q_state,
    }


@quiz_router.get("/state")
async def get_quiz_state(auth_user: dict = Depends(get_authenticated_user)):
    return await _ensure_user_and_build_state(auth_user)


@quiz_router.post("/create")
async def create_quiz_question(
    req: CreateQuizQuestionRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")
    await db.update_user_display_name(uid, disp, uname)

    bot = _get_bot()
    await settle_and_announce_expired_quiz_if_any(bot)

    q_text = (req.question_text or "").strip()
    if not q_text:
        raise HTTPException(status_code=400, detail="Question text cannot be empty.")
    if len(q_text) > 1000:
        raise HTTPException(
            status_code=400,
            detail=f"Question is too long ({len(q_text)} chars; max 1,000).",
        )

    accepted_answers = _parse_accepted_answers(req.answer_text)
    if not accepted_answers:
        raise HTTPException(
            status_code=400,
            detail=(
                "Invalid answer(s)! Each answer must be 1–200 characters using ONLY letters (a-z), "
                "numbers (0-9), and spaces. Separate multiple accepted answers with commas."
            ),
        )
    joined_answers = ", ".join(accepted_answers)
    max_cost = max_allowed_guess_cost(req.prize_cxp)
    if req.guess_cost > max_cost:
        raise HTTPException(
            status_code=400,
            detail=f"Guess fee cannot exceed {max_cost:,} CXP for a {req.prize_cxp:,} CXP prize (max 25% of prize, up to 2,500 CXP).",
        )

    res = await db.create_question(
        asker_id=uid,
        asker_name=disp,
        question_text=q_text,
        answer_text=joined_answers,
        prize_cxp=int(req.prize_cxp),
        guess_cost=int(req.guess_cost),
    )
    if not res.get("ok"):
        if res.get("reason") == "insufficient_cxp":
            cur = int(res.get("current_cxp") or 0)
            raise HTTPException(
                status_code=400,
                detail=f"Not enough CXP to escrow a {req.prize_cxp:,} CXP prize (you have {cur:,} CXP).",
            )
        raise HTTPException(status_code=500, detail="Could not create Quiz Show question.")

    question = res["question"]
    if res["became_active"] and bot is not None:
        try:
            await _post_question_to_group(bot, question)
        except Exception as exc:
            logger.warning("Could not post Mini App Quiz Show question to group: %s", exc)

    await db.log_mini_app_activity(
        domain="quiz",
        user_id=uid,
        actor_name=disp,
        event_type="quiz_host",
        summary=(
            f"{disp} hosted a Quiz Show question ({req.prize_cxp:,} CXP prize, "
            f"{req.guess_cost:,} CXP/guess)"
            + (" — now LIVE!" if res["became_active"] else f" — queued at #{res['queue_position']}.")
        ),
        metadata={
            "question_id": int(question["id"]),
            "prize_cxp": int(req.prize_cxp),
            "guess_cost": int(req.guess_cost),
            "became_active": bool(res["became_active"]),
            "queue_position": int(res["queue_position"]),
        },
        importance=4 if req.prize_cxp >= 1000 else 3,
    )
    schedule_achievement_check(uid, disp)

    state = await _ensure_user_and_build_state(auth_user)
    return {
        "ok": True,
        "became_active": bool(res["became_active"]),
        "queue_position": int(res["queue_position"]),
        "remaining_cxp": int(res["remaining_cxp"]),
        "state": state,
    }


@quiz_router.post("/answer")
async def submit_quiz_answer(
    req: SubmitQuizAnswerRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")
    await db.update_user_display_name(uid, disp, uname)

    bot = _get_bot()
    await settle_and_announce_expired_quiz_if_any(bot)

    normalized_guess = _normalize_answer(req.guess)
    if not normalized_guess:
        raise HTTPException(
            status_code=400,
            detail="Answers only use letters (a-z), numbers (0-9), and spaces (no punctuation or symbols). You were not charged!",
        )

    res = await db.submit_question_answer(uid, normalized_guess, guesser_name=disp)
    if not res.get("ok"):
        reason = res.get("reason")
        if reason == "question_expired":
            await settle_and_announce_expired_quiz_if_any(bot)
            raise HTTPException(
                status_code=409,
                detail="That Quiz Show question just hit its 24-hour expiration! You were not charged.",
            )
        if reason == "no_active_question":
            raise HTTPException(
                status_code=404,
                detail="There is no active Quiz Show question right now!",
            )
        if reason == "self_answer":
            raise HTTPException(
                status_code=400,
                detail="You cannot answer your own Quiz Show question!",
            )
        if reason == "insufficient_cxp":
            cost = int(res.get("guess_cost") or 0)
            cur = int(res.get("current_cxp") or 0)
            raise HTTPException(
                status_code=400,
                detail=f"Guessing costs {cost:,} CXP, and you currently have {cur:,} CXP.",
            )
        raise HTTPException(status_code=500, detail="Failed to submit Quiz Show answer.")

    question = res["question"]
    asker_id = int(question["asker_id"])
    asker_name = question.get("asker_name") or f"User {asker_id}"

    if res["correct"]:
        try:
            await announce_quiz_win_to_group(
                bot,
                res,
                uid,
                disp,
                via_mini_app=True,
            )
        except Exception as exc:
            logger.warning("Failed announcing Mini App Quiz Show win to group: %s", exc)

        await db.log_mini_app_activity(
            domain="quiz",
            user_id=uid,
            actor_name=disp,
            target_user_id=asker_id,
            target_name=asker_name,
            event_type="quiz_win",
            summary=(
                f"{disp} won {int(res['prize_cxp']):,} CXP on {asker_name}'s Quiz Show question "
                f'with answer "{res.get("matched_answer")}"!'
            ),
            metadata={
                "question_id": int(question["id"]),
                "prize_cxp": int(res["prize_cxp"]),
                "guess_cost": int(res["guess_cost"]),
                "collected_cxp": int(res["collected_cxp"]),
                "guess_count": int(res["guess_count"]),
                "matched_answer": res.get("matched_answer"),
            },
            importance=5 if int(res["prize_cxp"]) >= 1000 else 4,
        )
        schedule_achievement_check(uid, disp)
        schedule_achievement_check(asker_id, asker_name)

    state = await _ensure_user_and_build_state(auth_user)
    return {
        "ok": True,
        "correct": bool(res["correct"]),
        "guess_cost": int(res["guess_cost"]),
        "prize_cxp": int(res.get("prize_cxp") or 0),
        "collected_cxp": int(res.get("collected_cxp") or 0),
        "guess_count": int(res.get("guess_count") or 0),
        "matched_answer": res.get("matched_answer"),
        "accepted_answers": res.get("accepted_answers"),
        "new_cxp": int(res["guesser_new_cxp"]),
        "state": state,
    }


@quiz_router.post("/cancel")
async def cancel_quiz_question(
    req: CancelQuizQuestionRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")
    await db.update_user_display_name(uid, disp, uname)

    bot = _get_bot()
    await settle_and_announce_expired_quiz_if_any(bot)

    is_admin = await _check_is_group_admin(uid)
    if req.question_id is not None:
        res = await db.cancel_question_by_id(
            int(req.question_id),
            actor_id=uid,
            is_admin=is_admin,
        )
    else:
        res = await db.cancel_active_question(actor_id=uid, is_admin=is_admin)

    if not res.get("ok"):
        reason = res.get("reason")
        if reason in ("not_found", "no_active_question"):
            raise HTTPException(
                status_code=404,
                detail="Question not found or no active Quiz Show question to cancel.",
            )
        if reason == "already_closed":
            raise HTTPException(
                status_code=409,
                detail=f"That question is already {res.get('status')}.",
            )
        if reason == "forbidden":
            raise HTTPException(
                status_code=403,
                detail="Only the question's host (or a group admin) can cancel this question.",
            )
        raise HTTPException(status_code=500, detail="Failed to cancel Quiz Show question.")

    was_active = bool(res.get("was_active", True))
    if was_active and bot is not None:
        try:
            await announce_quiz_cancelled_to_group(bot, res, disp)
        except Exception as exc:
            logger.warning("Failed announcing Quiz Show cancel to group: %s", exc)

    cancelled_q = res["cancelled_question"]
    await db.log_mini_app_activity(
        domain="quiz",
        user_id=uid,
        actor_name=disp,
        event_type="quiz_cancel",
        summary=(
            f"{disp} cancelled their {'active' if was_active else 'queued'} Quiz Show question "
            f"(+{int(res['prize_returned']):,} CXP refunded)."
        ),
        metadata={
            "question_id": int(cancelled_q["id"]),
            "was_active": was_active,
            "prize_returned": int(res["prize_returned"]),
            "collected_paid": int(res["collected_paid"]),
            "revealed_answers": res.get("accepted_answers", []),
        },
        importance=3,
    )

    state = await _ensure_user_and_build_state(auth_user)
    return {
        "ok": True,
        "was_active": was_active,
        "prize_returned": int(res["prize_returned"]),
        "collected_paid": int(res["collected_paid"]),
        "revealed_answers": res.get("accepted_answers", []),
        "state": state,
    }
