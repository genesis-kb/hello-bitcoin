# Built from the repository root (docker-compose.yml sets context: .), so this file can
# reach both backend/ and frontend-next/.

# ── Frontend: build the Next.js app to static files (out/) ───────────────────
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY frontend-next/package.json frontend-next/package-lock.json ./
RUN npm ci
COPY frontend-next/ ./
RUN npm run build

# ── API ───────────────────────────────────────────────────────────────────────
FROM python:3.11-slim-bookworm

WORKDIR /app

# System deps for docker-py (needs a Docker CLI or at minimum the SDK deps)
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ .

# The frontend build, served by main.py at / (FRONTEND_DIR).
COPY --from=web /web/out /frontend
ENV FRONTEND_DIR=/frontend

# Run as non-root for principle of least privilege
RUN useradd --no-create-home --shell /bin/false appuser
USER appuser

EXPOSE 8001
# --no-proxy-headers: the app reads X-Forwarded-For itself, only from RATE_LIMIT_TRUSTED_PROXIES
# (limiter.client_ip). By default uvicorn trusts it from 127.0.0.1 and replaces the client address
# first, which would let a local caller pick its own rate-limit key.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8001", "--no-proxy-headers"]
