# ─── ContriMatch — Railway Deployment Dockerfile ───────────────────────
FROM python:3.11-slim

# Install system dependencies required by Coral installer and runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    git \
    jq \
    bash \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Coral CLI (official install script from https://withcoral.com/docs)
# The installer places the binary at ~/.local/bin/coral
ENV CORAL_INSTALL_DIR=/usr/local/bin
RUN curl -fsSL https://withcoral.com/install.sh | sh

# Verify Coral is available
RUN coral --version

# Set working directory
WORKDIR /app

# Copy project files
COPY backend/ ./backend/
COPY frontend/ ./frontend/

# Install Python dependencies
RUN pip install --no-cache-dir -r backend/requirements.txt

# Working directory for the server
WORKDIR /app/backend

# Railway injects PORT as an environment variable
ENV PORT=8000

# Start the server — use shell form so $PORT is expanded at runtime
CMD uvicorn main:app --host 0.0.0.0 --port $PORT
