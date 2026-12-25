FROM python:3.11-slim-bookworm

WORKDIR /app

# System deps for docker-py (needs a Docker CLI or at minimum the SDK deps)
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Run as non-root for principle of least privilege
RUN useradd --no-create-home --shell /bin/false appuser
USER appuser

EXPOSE 8001
# --no-proxy-headers: the app reads X-Forwarded-For itself, only from RATE_LIMIT_TRUSTED_PROXIES
# (limiter.client_ip). By default uvicorn trusts it from 127.0.0.1 and replaces the client address
# first, which would let a local caller pick its own rate-limit key.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8001", "--no-proxy-headers"]
