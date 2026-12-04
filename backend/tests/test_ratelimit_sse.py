"""
Unit tests for the proxy-aware rate-limit key and the SSE concurrency cap.

Neither needs Docker or a running server: the rate-limit key function is pure,
and the SSE lease helpers are exercised against a small in-memory fake Redis.
"""

import asyncio
import os

os.environ.setdefault("APP_ENV", "test")

import config
from limiter import client_ip
from routes import submissions


# ── Fakes ───────────────────────────────────────────────────────────────────

class _FakeClient:
    def __init__(self, host):
        self.host = host


class _FakeHeaders:
    """Case-insensitive, multi-value headers like Starlette's."""

    def __init__(self, items):
        self._items = [(k.lower(), v) for k, v in items]

    def get(self, key, default=None):
        for k, v in self._items:
            if k == key.lower():
                return v
        return default

    def getlist(self, key):
        return [v for k, v in self._items if k == key.lower()]


class _FakeRequest:
    def __init__(self, host, headers=None):
        self.client = _FakeClient(host)
        items = headers.items() if isinstance(headers, dict) else (headers or [])
        self.headers = _FakeHeaders(items)


class _FakePipeline:
    def __init__(self, redis):
        self._redis = redis
        self._calls = []

    def __getattr__(self, name):
        def queue(*args, **kwargs):
            self._calls.append((name, args, kwargs))
            return self
        return queue

    async def execute(self):
        return [await getattr(self._redis, n)(*a, **kw) for n, a, kw in self._calls]


class _FakeRedis:
    """Just the sorted-set commands the SSE lease helpers use.

    Every command yields to the event loop once, like a real network round trip,
    so a pending cancellation can land on it.
    """

    def __init__(self):
        self.zsets = {}

    def pipeline(self, transaction=True):
        return _FakePipeline(self)

    _COMMANDS = {"zremrangebyscore", "zadd", "zcard", "zrem", "expire"}

    def __getattribute__(self, name):
        attr = object.__getattribute__(self, name)
        if name in _FakeRedis._COMMANDS:
            async def round_trip(*args, **kwargs):
                await asyncio.sleep(0)
                return await attr(*args, **kwargs)
            return round_trip
        return attr

    async def zremrangebyscore(self, key, lo, hi):
        z = self.zsets.get(key, {})
        lo = float("-inf") if lo == "-inf" else lo
        dead = [m for m, s in z.items() if lo <= s <= hi]
        for m in dead:
            del z[m]
        return len(dead)

    async def zadd(self, key, mapping, xx=False):
        z = self.zsets.setdefault(key, {})
        added = 0
        for m, s in mapping.items():
            if xx and m not in z:
                continue
            added += m not in z
            z[m] = s
        return added

    async def zcard(self, key):
        return len(self.zsets.get(key, {}))

    async def zrem(self, key, member):
        return 1 if self.zsets.get(key, {}).pop(member, None) is not None else 0

    async def expire(self, key, ttl):
        return True


# ── Rate-limit key function ──────────────────────────────────────────────────

def test_without_trust_proxy_uses_socket_ip(monkeypatch):
    monkeypatch.setattr(config, "RATE_LIMIT_TRUST_PROXY", False)
    req = _FakeRequest("10.0.0.9", {"X-Forwarded-For": "1.2.3.4"})
    # XFF must be ignored when we don't trust a proxy.
    assert client_ip(req) == "10.0.0.9"


def test_trust_proxy_single_hop_takes_real_client(monkeypatch):
    monkeypatch.setattr(config, "RATE_LIMIT_TRUST_PROXY", True)
    monkeypatch.setattr(config, "RATE_LIMIT_PROXY_HOPS", 1)
    # Client spoofs a left-hand value; the single trusted proxy appends the real IP.
    req = _FakeRequest("172.16.0.1", {"X-Forwarded-For": "9.9.9.9, 203.0.113.7"})
    assert client_ip(req) == "203.0.113.7"


def test_trust_proxy_reads_every_xff_header_line(monkeypatch):
    monkeypatch.setattr(config, "RATE_LIMIT_TRUST_PROXY", True)
    monkeypatch.setattr(config, "RATE_LIMIT_PROXY_HOPS", 1)
    # The proxy appended its entry as a separate header line; the client's spoofed
    # first line must not win.
    req = _FakeRequest("172.16.0.1", [("X-Forwarded-For", "9.9.9.9"),
                                      ("X-Forwarded-For", "203.0.113.7")])
    assert client_ip(req) == "203.0.113.7"


def test_trust_proxy_distinct_clients_get_distinct_keys(monkeypatch):
    monkeypatch.setattr(config, "RATE_LIMIT_TRUST_PROXY", True)
    monkeypatch.setattr(config, "RATE_LIMIT_PROXY_HOPS", 1)
    a = client_ip(_FakeRequest("172.16.0.1", {"X-Forwarded-For": "203.0.113.1"}))
    b = client_ip(_FakeRequest("172.16.0.1", {"X-Forwarded-For": "203.0.113.2"}))
    # The whole point: two users behind the same proxy must not share one bucket.
    assert a != b


def test_trust_proxy_two_hops(monkeypatch):
    monkeypatch.setattr(config, "RATE_LIMIT_TRUST_PROXY", True)
    monkeypatch.setattr(config, "RATE_LIMIT_PROXY_HOPS", 2)
    # spoof , realclient , proxy1   (two trusted proxies in front)
    req = _FakeRequest("172.16.0.1", {"X-Forwarded-For": "9.9.9.9, 203.0.113.7, 172.16.0.2"})
    assert client_ip(req) == "203.0.113.7"


def test_trust_proxy_without_header_falls_back(monkeypatch):
    monkeypatch.setattr(config, "RATE_LIMIT_TRUST_PROXY", True)
    req = _FakeRequest("10.0.0.5")
    assert client_ip(req) == "10.0.0.5"


# ── SSE concurrency cap ──────────────────────────────────────────────────────

def test_sse_slots_capped_per_user(monkeypatch):
    monkeypatch.setattr(submissions, "SSE_MAX_STREAMS_PER_USER", 3)
    redis = _FakeRedis()

    async def scenario():
        leases = [await submissions._acquire_stream_slot(redis, 42) for _ in range(3)]
        assert all(leases)
        # The 4th is rejected, and its lease isn't left behind.
        assert await submissions._acquire_stream_slot(redis, 42) is None
        assert await redis.zcard("sse_leases:42") == 3
        # Releasing one frees a slot again.
        await submissions._release_stream_slot(redis, 42, leases[0])
        assert await submissions._acquire_stream_slot(redis, 42) is not None

    asyncio.run(scenario())


def test_sse_slots_are_per_user(monkeypatch):
    monkeypatch.setattr(submissions, "SSE_MAX_STREAMS_PER_USER", 1)
    redis = _FakeRedis()

    async def scenario():
        assert await submissions._acquire_stream_slot(redis, 1) is not None
        assert await submissions._acquire_stream_slot(redis, 1) is None      # user 1 at cap
        assert await submissions._acquire_stream_slot(redis, 2) is not None  # user 2 unaffected

    asyncio.run(scenario())


def test_sse_expired_lease_frees_its_slot(monkeypatch):
    """A stream that died without releasing stops counting once its lease expires."""
    monkeypatch.setattr(submissions, "SSE_MAX_STREAMS_PER_USER", 1)
    redis = _FakeRedis()
    clock = [1000.0]
    monkeypatch.setattr(submissions.time, "time", lambda: clock[0])

    async def scenario():
        assert await submissions._acquire_stream_slot(redis, 7) is not None
        assert await submissions._acquire_stream_slot(redis, 7) is None
        clock[0] += submissions._SSE_LEASE_TTL + 1   # the first stream never released
        assert await submissions._acquire_stream_slot(redis, 7) is not None

    asyncio.run(scenario())


def test_sse_refresh_keeps_a_long_stream_counted(monkeypatch):
    """An open stream that keeps polling stays counted past the lease TTL."""
    monkeypatch.setattr(submissions, "SSE_MAX_STREAMS_PER_USER", 1)
    redis = _FakeRedis()
    clock = [1000.0]
    monkeypatch.setattr(submissions.time, "time", lambda: clock[0])

    async def scenario():
        lease = await submissions._acquire_stream_slot(redis, 7)
        for _ in range(5):                       # 5 × 40 s > 60 s TTL, refreshed each time
            clock[0] += 40
            await submissions._refresh_stream_slot(redis, 7, lease)
        assert await submissions._acquire_stream_slot(redis, 7) is None

    asyncio.run(scenario())


def test_sse_stale_release_does_not_corrupt_count(monkeypatch):
    """Releasing a lease that already expired must not free someone else's slot.

    With a shared INCR/DECR counter, this release drove the count below zero and
    let the user open one stream more than the cap.
    """
    monkeypatch.setattr(submissions, "SSE_MAX_STREAMS_PER_USER", 1)
    redis = _FakeRedis()
    clock = [1000.0]
    monkeypatch.setattr(submissions.time, "time", lambda: clock[0])

    async def scenario():
        old = await submissions._acquire_stream_slot(redis, 7)
        clock[0] += submissions._SSE_LEASE_TTL + 1
        new = await submissions._acquire_stream_slot(redis, 7)   # old lease expired, slot reused
        assert new is not None
        await submissions._release_stream_slot(redis, 7, old)    # stale release, late
        assert await submissions._acquire_stream_slot(redis, 7) is None  # still at cap

    asyncio.run(scenario())


def _stream_setup(monkeypatch):
    """A pending submission owned by user 5, with fake DB sessions and a fake Redis."""
    from types import SimpleNamespace

    redis = _FakeRedis()
    sub = SimpleNamespace(id=1, user_id=5, status="PENDING", verdict=None, score=0.0,
                          cases_total=0, cases_passed=0, time_ms=0, memory_peak_kb=0)

    class _FakeSession:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def get(self, model, pk):
            return sub

    monkeypatch.setattr(submissions, "AsyncSessionLocal", lambda: _FakeSession())
    req = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(redis_pool=redis)))
    user = SimpleNamespace(id=5, role="user")

    async def open_stream():
        return await submissions.stream_submission(1, req, ticket=None, db=_FakeSession(), current_user=user)

    return redis, open_stream


def test_sse_lease_released_when_client_disconnects(monkeypatch):
    """
    When the client goes away, Starlette cancels the stream through an anyio task
    group, and anyio re-cancels every later await in that scope. The release in
    the generator's `finally` must still reach Redis, or every page reload leaves
    a dead lease holding a slot until it expires.
    """
    import anyio

    redis, open_stream = _stream_setup(monkeypatch)

    async def scenario():
        resp = await open_stream()
        assert await redis.zcard("sse_leases:5") == 1

        async def consume():
            async for _ in resp.body_iterator:
                pass

        async with anyio.create_task_group() as tg:
            tg.start_soon(consume)
            await anyio.sleep(0.2)        # first event sent, stream now waiting to poll again
            tg.cancel_scope.cancel()      # what Starlette does on client disconnect

        assert await redis.zcard("sse_leases:5") == 0

    asyncio.run(scenario())


def test_sse_lease_released_if_client_leaves_before_streaming(monkeypatch):
    """
    If the client disconnects while the response headers are still being sent,
    Starlette never starts the generator, so its `finally` never runs. The lease
    taken in the endpoint must still be released. This drives the real Starlette
    response with a client that is already gone.
    """
    import anyio

    redis, open_stream = _stream_setup(monkeypatch)

    async def scenario():
        resp = await open_stream()
        assert await redis.zcard("sse_leases:5") == 1

        async def receive():
            return {"type": "http.disconnect"}

        async def send(message):
            await anyio.sleep(1)          # headers still going out when the disconnect lands

        await resp({"type": "http"}, receive, send)
        assert await redis.zcard("sse_leases:5") == 0

    asyncio.run(scenario())


def test_sse_without_redis_allows_streaming():
    async def scenario():
        lease = await submissions._acquire_stream_slot(None, 1)
        assert lease is not None
        await submissions._refresh_stream_slot(None, 1, lease)  # must not raise
        await submissions._release_stream_slot(None, 1, lease)

    asyncio.run(scenario())
