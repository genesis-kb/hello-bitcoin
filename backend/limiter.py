"""
Shared rate limiter instance.

Backed by Redis so limits are enforced globally across all API replicas.
Without a shared backend each process keeps its own counter, allowing
clients to bypass limits by hitting different replicas.

Imported by route modules (routes/auth.py, routes/submissions.py) to avoid
circular imports: main.py → routes → main.py.
"""

import ipaddress

import config
from slowapi import Limiter
from slowapi.util import get_remote_address
from starlette.requests import Request


def _is_trusted_proxy(ip: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return any(addr in net for net in config.RATE_LIMIT_TRUSTED_PROXIES)


def client_ip(request: Request) -> str:
    """
    Key function for rate limiting.

    `get_remote_address` only sees the socket peer. Behind a reverse proxy that
    is always the proxy, so every user collapses to one key and per-IP limits
    stop working. So when the request comes from a trusted proxy
    (RATE_LIMIT_TRUSTED_PROXIES), the client IP is taken from X-Forwarded-For:
    reading from the right, skip entries that are trusted proxies themselves and
    use the first one that isn't. Entries further left were written by the
    client and could be fake, so they are never reached.

    The header is ignored when the request didn't come from a trusted proxy (a
    client reaching the app directly could fake it), and the socket IP is used
    whenever the header gives nothing better: missing, only trusted proxies, or
    an entry that isn't an IP address. Config is read at call time so tests can
    override it.

    All X-Forwarded-For header lines are joined: a proxy may append its entry as
    a separate header rather than to the client's.
    """
    peer = get_remote_address(request)
    if not _is_trusted_proxy(peer):
        return peer
    xff = ",".join(request.headers.getlist("x-forwarded-for"))
    for entry in reversed([p.strip() for p in xff.split(",") if p.strip()]):
        if _is_trusted_proxy(entry):
            continue
        try:
            ipaddress.ip_address(entry)
        except ValueError:
            return peer
        return entry
    return peer


limiter = Limiter(
    key_func=client_ip,
    storage_uri=config.REDIS_URL,   # shared across all worker/API processes
    default_limits=[],              # per-endpoint limits set via @limiter.limit()
)
