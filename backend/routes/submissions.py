"""Submission routes: submit code, poll status, SSE live updates, history."""

import asyncio
import json
import logging
import time
import uuid

import anyio
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from starlette.background import BackgroundTask
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user, get_user_for_sse
from config import RATE_LIMIT_SUBMIT, RATE_LIMIT_SSE_TICKET, SSE_MAX_STREAMS_PER_USER
from limiter import limiter
from db import AsyncSessionLocal, get_db
from models import Problem, Submission, User
from permissions import can_view_problem, can_view_submissions_for
from schemas import SubmissionDetailOut, SubmissionOut, SubmitRequest
from services.judging import judge_submission

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/submissions", tags=["submissions"])

_SSE_TICKET_TTL = 60       # seconds — one-time ticket lifetime
_SSE_TICKET_PREFIX = "sse_ticket:"
_SSE_LEASE_PREFIX = "sse_leases:"
_SSE_LEASE_TTL = 60        # seconds — an open stream renews its lease on every poll
_REDIS_TIMEOUT = 2.0       # seconds — longest wait for one lease operation


def _lease_key(user_id: int) -> str:
    return f"{_SSE_LEASE_PREFIX}{user_id}"


async def _bounded(awaitable):
    """
    Wait for a Redis lease operation, but at most _REDIS_TIMEOUT. The pool sets no
    response timeout, so a Redis that accepts the connection but never answers
    would otherwise hang the stream (or its release on disconnect). A timeout is
    an ordinary exception, handled by the same fallbacks as Redis being down.
    """
    return await asyncio.wait_for(awaitable, _REDIS_TIMEOUT)


async def _acquire_stream_slot(redis, user_id: int) -> str | None:
    """
    Take a lease on one of the user's concurrent-stream slots.

    Each open stream holds its own lease: a member of a per-user sorted set,
    scored by when it expires. Expired leases (a stream that crashed without
    releasing) are dropped before counting, so they can't eat slots, and a
    release only removes its own lease, so it can't corrupt the count for other
    streams. Two acquires racing for the last slot may both be refused; neither
    can push the user over the cap.

    Returns the lease id (pass it to refresh/release), or None if the user is
    already at SSE_MAX_STREAMS_PER_USER. Without Redis (dev/test) there is no
    shared state, so streaming is allowed.
    """
    if redis is None:
        return "local"
    key = _lease_key(user_id)
    lease = uuid.uuid4().hex
    now = time.time()
    try:
        count = await _bounded(_add_lease(redis, key, lease, now))
    except Exception:
        # Redis is down: let the stream run uncounted rather than fail with a 500,
        # as refresh and release already do. Refresh/release of this lease then
        # fail or no-op harmlessly.
        logger.warning("Failed to take an SSE lease for user %d; streaming uncounted", user_id)
        return lease
    if count > SSE_MAX_STREAMS_PER_USER:
        # Over the cap: refuse, even if removing the lease fails (it then expires on its own).
        await _release_stream_slot(redis, user_id, lease)
        return None
    return lease


async def _add_lease(redis, key: str, lease: str, now: float) -> int:
    """Drop expired leases, add this one, and return how many leases the user now holds."""
    pipe = redis.pipeline(transaction=True)
    pipe.zremrangebyscore(key, "-inf", now)
    pipe.zadd(key, {lease: now + _SSE_LEASE_TTL})
    pipe.zcard(key)
    pipe.expire(key, _SSE_LEASE_TTL)
    _, _, count, _ = await pipe.execute()
    return count


async def _refresh_stream_slot(redis, user_id: int, lease: str) -> bool:
    """
    Push the lease's expiry forward. If the lease already expired (one database
    check took longer than the TTL), it is added back only if the user still has a
    free slot, checked the same way as a new stream: add, count, and take it out
    again if that went over the cap. Only the stream itself refreshes, and only
    while it runs, so a released lease isn't revived.

    Returns False when the lease had expired and every slot is now taken: the
    stream must stop, so running streams never go over the cap. Returns True
    otherwise, including without Redis or when Redis fails (a Redis outage
    doesn't cut streams off).
    """
    if redis is None:
        return True
    key = _lease_key(user_id)

    async def renew() -> bool:
        now = time.time()
        if await redis.zscore(key, lease) is not None:
            await redis.zadd(key, {lease: now + _SSE_LEASE_TTL}, xx=True)
            await redis.expire(key, _SSE_LEASE_TTL)
            return True
        return await _add_lease(redis, key, lease, now) <= SSE_MAX_STREAMS_PER_USER

    try:
        kept = await _bounded(renew())
    except Exception:
        logger.warning("Failed to refresh SSE lease for user %d", user_id)
        return True
    if not kept:
        await _release_stream_slot(redis, user_id, lease)
    return kept


async def _release_stream_slot(redis, user_id: int, lease: str) -> None:
    if redis is None:
        return
    try:
        await _bounded(redis.zrem(_lease_key(user_id), lease))
    except Exception:
        logger.warning("Failed to release SSE lease for user %d", user_id)


async def _may_see_submission(db: AsyncSession, user: User, submission: Submission) -> bool:
    """Your own submissions; others' if you may see submissions to that problem (#30)."""
    if submission.user_id == user.id:
        return True
    return can_view_submissions_for(user, await db.get(Problem, submission.problem_id))


# ── Submit ────────────────────────────────────────────────────────────────────

@router.post("", response_model=SubmissionOut, status_code=201)
@limiter.limit(RATE_LIMIT_SUBMIT)
async def submit(
    request: Request,
    body: SubmitRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    problem = await db.get(Problem, body.problem_id)
    if not problem or not can_view_problem(current_user, problem):
        raise HTTPException(404, "Problem not found.")

    submission = Submission(
        user_id=current_user.id,
        problem_id=body.problem_id,
        language=body.language,
        source=body.source,
        status="PENDING",
    )
    db.add(submission)
    await db.commit()
    await db.refresh(submission)

    # Enqueue to ARQ worker via Redis
    try:
        await request.app.state.redis_pool.enqueue_job("process_submission", submission.id)
    except Exception as exc:
        logger.exception("ARQ enqueue failed for submission %d", submission.id)
        # V1: clean up the orphaned PENDING row so it doesn't stay permanently pending.
        try:
            await db.delete(submission)
            await db.commit()
        except Exception:
            logger.exception(
                "Failed to delete orphaned submission %d after enqueue failure", submission.id
            )
        raise HTTPException(status_code=500, detail=f"Queue error: {exc}") from exc

    return submission


# ── SSE ticket — short-lived one-time credential for the stream ───────────────

@router.post("/{submission_id}/stream-ticket", status_code=201)
# One budget per client across all submissions: the default scope is the URL, which
# includes the submission id and would give every submission its own budget.
@limiter.shared_limit(RATE_LIMIT_SSE_TICKET, scope="sse_ticket")
async def create_stream_ticket(
    submission_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    V2: Issue a one-time, 60-second SSE ticket so the browser's EventSource
    doesn't put the long-lived access token in the URL (and in Uvicorn/proxy logs).

    Client flow:
      1. POST here (with normal Authorization header) → receive { "ticket": "..." }
      2. Open EventSource(`/api/submissions/{id}/stream?ticket=<ticket>`)
    The ticket is single-use and expires after 60 seconds.
    """
    submission = await db.get(Submission, submission_id)
    if not submission:
        raise HTTPException(404, "Submission not found.")
    if not await _may_see_submission(db, current_user, submission):
        raise HTTPException(403, "Access denied.")

    ticket = uuid.uuid4().hex
    redis = getattr(request.app.state, "redis_pool", None)
    if redis is not None:
        await redis.set(
            f"{_SSE_TICKET_PREFIX}{ticket}",
            str(current_user.id),
            ex=_SSE_TICKET_TTL,
        )

    return {"ticket": ticket}


# ── Server-Sent Events — real-time status stream ──────────────────────────────

@router.get("/{submission_id}/stream")
async def stream_submission(
    submission_id: int,
    req: Request,
    ticket: str | None = None,          # Short-lived one-time SSE ticket
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_user_for_sse),  # validates ticket or Bearer
):
    """
    SSE endpoint.  The client connects once and receives status events until
    the submission reaches a terminal state (DONE or ERROR).  This replaces
    repeated HTTP polling, cutting DB read load proportional to active users.

    Usage (JavaScript):
        // 1. Get a one-time ticket (keeps access token out of server logs)
        const { ticket } = await apiPost(`/submissions/${id}/stream-ticket`, {}).then(r => r.json());
        // 2. Open the stream with the ticket
        const es = new EventSource(`/api/submissions/${id}/stream?ticket=${ticket}`);
        es.onmessage = e => { const data = JSON.parse(e.data); ... };
    """
    submission = await db.get(Submission, submission_id)
    if not submission:
        raise HTTPException(404, "Submission not found.")
    if not await _may_see_submission(db, current_user, submission):
        raise HTTPException(403, "Access denied.")

    # Cap how many streams one user can hold open at once, so a client can't
    # open unbounded EventSource connections (each polls the DB every 0.75s).
    redis = getattr(req.app.state, "redis_pool", None)
    lease = await _acquire_stream_slot(redis, current_user.id)
    if lease is None:
        raise HTTPException(
            429,
            f"Too many concurrent streams (max {SSE_MAX_STREAMS_PER_USER}). "
            "Close an existing stream and retry.",
        )

    async def event_generator():
        poll_interval = 0.75  # seconds between DB checks
        max_wait = 300        # 5-minute timeout before giving up
        elapsed = 0.0

        try:
            while elapsed < max_wait:
                async with AsyncSessionLocal() as poll_db:
                    fresh = await poll_db.get(Submission, submission_id)

                if fresh is None:
                    break

                data = {
                    "id": fresh.id,
                    "status": fresh.status,
                    "verdict": fresh.verdict,
                    "score": fresh.score,
                    "cases_total": fresh.cases_total,
                    "cases_passed": fresh.cases_passed,
                    "time_ms": fresh.time_ms,
                    "memory_peak_kb": fresh.memory_peak_kb,
                }
                yield f"data: {json.dumps(data)}\n\n"

                if fresh.status in ("DONE", "ERROR"):
                    break

                await asyncio.sleep(poll_interval)
                elapsed += poll_interval
                if not await _refresh_stream_slot(redis, current_user.id, lease):
                    # Stalled past the lease TTL and the slot was taken meanwhile: stop,
                    # so the user's running streams stay within the cap.
                    break

            yield "event: close\ndata: {}\n\n"
        finally:
            # Release this stream's lease when the generator ends, including on error.
            # On disconnect Starlette cancels this generator through anyio, which cancels
            # every later await in the scope too; shield the release so it reaches Redis.
            with anyio.CancelScope(shield=True):
                await _release_stream_slot(redis, current_user.id, lease)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",  # Disable Nginx buffering
        },
        # Starlette runs this after the response ends, normally or on disconnect. It
        # covers a client that leaves before the generator starts, when the `finally`
        # above never runs. Releasing twice is harmless (ZREM of a missing member).
        background=BackgroundTask(_release_stream_slot, redis, current_user.id, lease),
    )


# ── List user's own submissions ───────────────────────────────────────────────

@router.get("/my", response_model=list[SubmissionOut])
async def my_submissions(
    problem_id: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = (
        select(Submission)
        .where(Submission.user_id == current_user.id)
        .order_by(Submission.created_at.desc())
        .limit(100)
    )
    if problem_id:
        q = q.where(Submission.problem_id == problem_id)
    result = await db.execute(q)
    return result.scalars().all()


# ── Get single submission ─────────────────────────────────────────────────────

@router.get("/{submission_id}", response_model=SubmissionDetailOut)
async def get_submission(
    submission_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    submission = await db.get(Submission, submission_id)
    if not submission:
        raise HTTPException(404, "Submission not found.")
    if not await _may_see_submission(db, current_user, submission):
        raise HTTPException(403, "Access denied.")
    return submission
