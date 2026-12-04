"""App settings — read from environment variables or .env file (with sensible defaults)."""

import os
import sys
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).parent

# ── Load environment variables from .env ─────────────────────────────────────
# Check project root (.env) and backend directory (.env)
load_dotenv(BASE_DIR.parent / ".env")
load_dotenv(BASE_DIR / ".env")

# ── Database ────────────────────────────────────────────────────────────────
# Switch to PostgreSQL for production:
#   DATABASE_URL=postgresql+asyncpg://user:pass@host:5432/oj
# SQLite fallback placed directly under BASE_DIR so SQLite can always
# create the file without needing a data/ subdirectory.
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite+aiosqlite:///{BASE_DIR}/judge.db")

# ── JWT ──────────────────────────────────────────────────────────────────────
_DEFAULT_SECRET = "CHANGE_ME_IN_PRODUCTION_super_secret_key_32ch"
SECRET_KEY = os.getenv("SECRET_KEY", _DEFAULT_SECRET)

# Default to production — require explicit APP_ENV=development (or dev/test) to opt in.
# An unset APP_ENV is treated as production so deployments that forget to set
# it are protected, not accidentally permissive.
_is_dev = os.getenv("APP_ENV", "production").lower() in ("development", "dev", "test")
if not _is_dev and (not SECRET_KEY or SECRET_KEY == _DEFAULT_SECRET or len(SECRET_KEY) < 32):
    sys.exit(
        "FATAL: SECRET_KEY must be set to a random string of ≥32 characters in production. "
        "Set APP_ENV=development in your .env or environment to suppress this check locally."
    )
if SECRET_KEY == _DEFAULT_SECRET:
    import logging as _logging
    _logging.getLogger(__name__).warning(
        "SECRET_KEY is using the insecure default. Set a strong random value before deploying."
    )

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "15"))
REFRESH_TOKEN_EXPIRE_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "7"))

# ── Bootstrap admin ──────────────────────────────────────────────────────────
# Used ONLY by seed.py to create the initial admin user.
# Registration no longer auto-promotes any email to admin.
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@example.com")

# ── CORS ─────────────────────────────────────────────────────────────────────
# Comma-separated list of allowed origins. Wildcard "*" is NOT allowed when
# credentials are enabled; explicit origins must be listed.
ALLOWED_ORIGINS: list[str] = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:5500").split(",")
    if o.strip()
]

# ── Rate Limiting ─────────────────────────────────────────────────────────────
RATE_LIMIT_AUTH = os.getenv("RATE_LIMIT_AUTH", "10/minute")
RATE_LIMIT_SUBMIT = os.getenv("RATE_LIMIT_SUBMIT", "20/minute")
RATE_LIMIT_SSE_TICKET = os.getenv("RATE_LIMIT_SSE_TICKET", "30/minute")

# Trust X-Forwarded-For when deriving the client IP for rate limiting.
# Enable ONLY when the app runs behind a reverse proxy you control: otherwise a
# client could spoof the header to dodge limits. When off, the raw socket IP is
# used (correct for a directly-exposed app, but collapses every client to the
# proxy IP when there IS a proxy — which is the bug this guards against).
RATE_LIMIT_TRUST_PROXY = os.getenv("RATE_LIMIT_TRUST_PROXY", "false").lower() in ("1", "true", "yes")
# Number of trusted proxy hops in front of the app. The client IP is taken this
# many entries from the right of X-Forwarded-For, so a spoofed left-hand value
# (appended before the trusted proxies) is ignored.
RATE_LIMIT_PROXY_HOPS = max(1, int(os.getenv("RATE_LIMIT_PROXY_HOPS", "1")))

# ── SSE ───────────────────────────────────────────────────────────────────────
# Max concurrent live-status streams a single user may hold open at once.
SSE_MAX_STREAMS_PER_USER = max(1, int(os.getenv("SSE_MAX_STREAMS_PER_USER", "5")))

# ── Docker judge pool ────────────────────────────────────────────────────────
JUDGE_IMAGE = os.getenv("JUDGE_IMAGE", "hello-bitcoin-runner")

# Global memory limit for the judge sandboxes (in MB)
GLOBAL_MAX_MEMORY_MB = int(os.getenv("GLOBAL_MAX_MEMORY_MB", "8192"))
# Memory limit per sandbox container (in MB)
SANDBOX_MEMORY_MB = int(os.getenv("SANDBOX_MEMORY_MB", "256"))

# Pool size = how many containers can run concurrently on this worker VM.
JUDGE_POOL_SIZE = max(1, GLOBAL_MAX_MEMORY_MB // SANDBOX_MEMORY_MB)

# ── Redis Queue ───────────────────────────────────────────────────────────────
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
