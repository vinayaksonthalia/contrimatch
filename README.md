# 🐚 ContriMatch

**Your open-source career, queried like a database.** Discover solvable GitHub issues, match them to remote jobs, and ask anything in plain English — across six live data sources at once.

[![Python 3.11](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Powered by Coral](https://img.shields.io/badge/Powered%20by-Coral-FF6B5C)](https://withcoral.com/)
[![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Sign in with GitHub](https://img.shields.io/badge/Sign%20in%20with-GitHub-181717?logo=github&logoColor=white)](#-getting-started)

---

## What is ContriMatch?

ContriMatch is a production-grade personal open-source career agent built on the **Coral SQL engine**. It finds unassigned, genuinely solvable GitHub issues, matches them against remote job openings from multiple sources, surfaces trending tech news and developer articles, and lets you query *all* of it simultaneously using natural language powered by Gemini.

You sign in with your own GitHub account, so every GitHub API call runs against *your* personal rate limit — not a shared app quota. Get resume guidance derived from your real merged PRs, and push curated digests straight to Telegram for mobile-first discovery on the go.

## ✨ Why ContriMatch

- **One query, six sources.** GitHub, Remotive, Adzuna, HackerNews, DEV.to, and Telegram unified behind a single SQL-backed engine — no glue scripts, no juggling tabs.
- **Issues that are actually worth your time.** Smart filtering removes assigned issues, noisy threads, and anything already claimed by an open or merged PR.
- **Ask in English, get SQL.** A Gemini-powered NL→SQL agent writes (and self-corrects) Coral queries, then shows you the generated SQL and explains it on demand.
- **Cross-source matching.** Join open issues against matching remote jobs, or correlate HackerNews buzz with DEV.to articles — patterns you can't see one source at a time.
- **Your tokens, your limits.** GitHub OAuth means per-user rate limits and no centralized secret to leak.
- **Built to ship.** CORS allowlisting, input sanitization, request rate limiting, admin-gated settings, and a Docker + Render deployment path out of the box.

---

## 🧩 Features

### Authentication & accounts
- **GitHub OAuth sign-in** — log in with your GitHub account; no passwords to manage.
- **Per-user GitHub tokens** — your OAuth token drives every GitHub call, so requests count against your personal 5k/hr limit instead of a shared pool.
- **Secure sessions** — HttpOnly session cookies with a 7-day TTL.
- **Admin-gated settings** — runtime configuration is restricted to a single configured admin login.

### Open-source issue discovery
- **Multi-repository monitoring** — track any number of repos from the dashboard.
- **Intelligent filtering** — surfaces only unassigned issues with low comment counts, excludes pull requests, and drops low-signal titles.
- **Quality scoring** — a 100-point score weighs comment activity and issue age so the best opportunities float to the top.
- **PR collision detection** — issues already referenced by an open, closed, or merged PR are filtered out, so you never start work someone else already shipped.

### Remote job aggregation
- **Remotive listings** — filter by category, location, tech stack, and job type, with tag-based relevance scoring.
- **Adzuna search** — worldwide developer roles via a Coral table function, with query, location, and type filters.

### Tech news & articles
- **HackerNews feed** — topic-filtered trending stories, sortable by points or recency (via Algolia search).
- **DEV.to articles** — tag-filtered discovery, sortable by reactions or comments.

### Cross-source SQL joins
- **Issues × Jobs** — join open GitHub issues against matching Remotive postings to see where your contributions could lead.
- **News × Articles** — correlate HackerNews trends with DEV.to coverage on the same topic.
- Both joins use Coral's `CTE + ROW_NUMBER()` pattern to zip independent result sets without exploding into Cartesian products.

### Ask ContriMatch — natural language to SQL
- **Gemini-powered NL→SQL** — type a question, get a Coral SQL query and live results.
- **Self-healing queries** — if a generated query fails, Gemini retries with the error as feedback before giving up.
- **Explain mode** — request a plain-English breakdown of any generated query.
- **Query history** — earlier questions provide context for follow-ups.
- **Presets** — one-click starters for common questions (Coral issues, Python jobs, security news, OSS articles, Issues × Jobs).

### Resume advisor
- Parses your merged PRs from GitHub and compares them against your pasted resume text using Gemini, then suggests 3–4 specific, resume-ready bullet points for contributions you haven't yet highlighted.

### Telegram bot & digests
- **Real-time polling** with adaptive backoff — 6s while active, easing to 60s when idle to cut subprocess overhead.
- **Consolidated digest** — push a single message bundling fresh issues, Remotive jobs, Adzuna jobs, and HackerNews stories.
- **On-topic guardrail** — the bot politely declines off-topic requests (jokes, weather, movies) and stays focused on your career feed.

### Dashboard experience
- Responsive layout: a 3-column grid (issues, workspace, jobs) plus full-width cross-source cards.
- Light/dark theming, real-time API response timers, one-click CSV export on every panel, an interactive onboarding tour, and a slide-in help assistant.
- LocalStorage persistence for tracked repos, theme, and tour state.

---

## 🏗️ Architecture

ContriMatch is a thin, secure FastAPI layer in front of the Coral SQL engine, which fans out to live external APIs.

```
┌──────────────────────────────────────────────────────────────────┐
│                       ContriMatch Architecture                     │
├──────────────────────────────────────────────────────────────────┤
│                                                                    │
│  Browser (vanilla JS frontend)                                     │
│   ├─ Public routes: landing page + OAuth flow                      │
│   ├─ Authenticated routes: require session cookie                  │
│   └─ LocalStorage: tracked repos, theme, tour state                │
│                              │                                     │
│                              ▼                                     │
│  FastAPI Backend (port 8000)                                       │
│   ├─ CORS middleware     → ALLOWED_ORIGINS allowlist, credentials  │
│   ├─ Rate limiting       → 100 req/min general, 10 req/min AI      │
│   ├─ OAuth session gate  → SESSION_COOKIE, 7-day TTL               │
│   ├─ Admin gate          → ADMIN_GITHUB_LOGIN only                 │
│   └─ Input sanitization  → strip unsafe chars, 100-char cap        │
│                              │                                     │
│                              ▼                                     │
│  Coral SQL Engine (subprocess: `coral sql`)                        │
│   ├─ Executes queries, returns JSON                                │
│   ├─ Per-user GITHUB_TOKEN override for logged-in users            │
│   ├─ Env: TELEGRAM_BOT_TOKEN, ADZUNA_APP_ID / ADZUNA_APP_KEY       │
│   └─ 60-second timeout per query                                   │
│                              │                                     │
│                              ▼                                     │
│  External Data Sources (live API calls)                            │
│   ├─ GitHub        → user's OAuth token, 5k/hr personal limit      │
│   ├─ Remotive · HackerNews (Algolia) · DEV.to · Adzuna             │
│   ├─ Telegram      → polls the telegram.updates source             │
│   └─ Gemini        → NL→SQL, resume analysis, help chat            │
│                                                                    │
└──────────────────────────────────────────────────────────────────┘
```

### Key design patterns
- **Per-user rate limiting** — each logged-in user supplies their own GitHub OAuth token, which the backend forwards to Coral. GitHub calls count against the user's quota, not the app's.
- **Python-side PR collision detection** — issues already referenced in a repo's pull requests are filtered locally with a regex, avoiding massive SQL joins on large repositories.
- **Adaptive Telegram polling** — a background thread polls at 6s when active and backs off to 60s when idle, reducing subprocess overhead by roughly 90%.
- **NL→SQL self-healing** — Gemini generates SQL; on failure it regenerates with the Coral error as context; persistent failures surface a clear message to the user.
- **Cartesian-safe joins** — CTEs with `ROW_NUMBER()` zip independent entities (issues with jobs, news with articles) instead of multiplying them.

---

## 🔍 How it works

1. **Sign in with GitHub.** OAuth establishes a session and stores your token for per-user API access.
2. **Explore or ask.** Browse the live dashboard cards, or type a question into Ask ContriMatch — Gemini turns it into Coral SQL and runs it across the relevant sources.
3. **Act on it.** Open an issue, apply to a matched job, export results as CSV, or push a digest to Telegram for later.

---

## 🛠️ Tech stack

| Layer | Technology |
|-------|------------|
| Backend | FastAPI · Python 3.11 · asyncio · httpx |
| Query engine | Coral SQL (invoked via `coral sql` subprocess) |
| Frontend | Vanilla JavaScript · CSS3 (variable-based theming) · LocalStorage · no build step |
| AI | Google Gemini (NL→SQL, resume analysis, help chat) |
| Data sources | GitHub · Remotive · HackerNews · DEV.to · Adzuna · Telegram (all via Coral) |
| Deployment | Docker (python:3.11-slim) · Render.com · local dev |

---

## 🚀 Getting started

### Prerequisites
- Python 3.11+
- The [Coral CLI](https://withcoral.com/)
- A GitHub account (to create an OAuth App)
- A Google Gemini API key
- *(Optional)* Telegram bot token and Adzuna credentials

### 1. Clone the repository
```bash
git clone https://github.com/<your-username>/ContriMatch.git
cd ContriMatch
```

### 2. Install the Coral CLI
```bash
curl -fsSL https://withcoral.com/install.sh | sh
```

### 3. Create a GitHub OAuth App
1. Go to **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Set the fields:
   - **Application name:** ContriMatch (or anything you like)
   - **Homepage URL:** `http://localhost:8000`
   - **Authorization callback URL:** `http://localhost:8000/api/auth/callback`
3. Save, then copy the **Client ID** and generate a **Client Secret**.

### 4. Configure environment variables
Create a `.env` file inside `backend/`:

```bash
# GitHub OAuth (REQUIRED for login)
GITHUB_CLIENT_ID=<your-oauth-app-client-id>
GITHUB_CLIENT_SECRET=<your-oauth-app-client-secret>
ADMIN_GITHUB_LOGIN=<github-login-allowed-to-edit-settings>

# Gemini AI (REQUIRED for NL→SQL & resume tips)
GEMINI_API_KEY=AIzaSy...
GEMINI_MODEL=gemini-3.5-flash        # optional; defaults to gemini-3.5-flash

# Telegram Bot (OPTIONAL; enables polling & digests)
TELEGRAM_BOT_TOKEN=123456:ABC...
TELEGRAM_CHAT_ID=                     # optional; auto-detected from updates

# Adzuna jobs (OPTIONAL; only needed for the Adzuna source)
ADZUNA_APP_ID=<adzuna-app-id>
ADZUNA_APP_KEY=<adzuna-app-key>

# GitHub token (OPTIONAL fallback for background tasks)
GITHUB_TOKEN=ghp_...

# CORS & routing
ALLOWED_ORIGINS=http://localhost:8000
OAUTH_REDIRECT_BASE=http://localhost:8000   # must match your OAuth callback host
```

| Variable | Required | Description |
|----------|----------|-------------|
| `GITHUB_CLIENT_ID` | Yes | OAuth App client ID for GitHub sign-in. |
| `GITHUB_CLIENT_SECRET` | Yes | OAuth App client secret. |
| `ADMIN_GITHUB_LOGIN` | Yes | GitHub login permitted to access the admin settings panel. |
| `GEMINI_API_KEY` | Yes | Google Gemini key for NL→SQL and resume analysis. |
| `GEMINI_MODEL` | No | Gemini model id; defaults to `gemini-3.5-flash`. |
| `TELEGRAM_BOT_TOKEN` | No | Enables Telegram polling and digest delivery. |
| `TELEGRAM_CHAT_ID` | No | Target chat; auto-detected from updates if omitted. |
| `ADZUNA_APP_ID` / `ADZUNA_APP_KEY` | No | Credentials for the Adzuna job source. |
| `GITHUB_TOKEN` | No | Fallback token for background tasks when no user session exists. |
| `ALLOWED_ORIGINS` | Yes | Comma-separated CORS allowlist of permitted frontend origins. |
| `OAUTH_REDIRECT_BASE` | Yes | Base URL for the OAuth callback; must match your OAuth App config. |

### 5. Install Python dependencies
```bash
cd backend
pip install -r requirements.txt
```

### 6. Run the server
```bash
python3 -m uvicorn main:app --host 0.0.0.0 --port 8000
```

### 7. Open the app
Visit **http://localhost:8000** in your browser.

> ⚠️ Open the app over `http://localhost:8000`, **not** a `file:///` URL — CORS and the OAuth session cookie require the frontend and API to share an origin.

---

## ☁️ Deployment

ContriMatch ships with a `render.yaml` blueprint for one-click deployment to Render.

1. **Push to GitHub.** `.env` and `config.json` are git-ignored — keep all secrets out of the repo.
2. **Create the service.** In the Render dashboard: **New → Blueprint → select this repo.** Render reads `render.yaml` and provisions a Docker web service.
3. **Set secret env vars** (those marked `sync: false`): `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, and optionally `GITHUB_TOKEN`.
4. **Wire up the public URL.** After the first deploy, Render assigns a URL (e.g. `https://contrimatch.onrender.com`). Then:
   - Set `OAUTH_REDIRECT_BASE` and `ALLOWED_ORIGINS` to that URL.
   - Update your GitHub OAuth App's callback URL to `https://<your-app>.onrender.com/api/auth/callback`.

### Keep-alive (free tier)

Render's free tier sleeps after ~15 minutes of inactivity, and cold starts take ~50 seconds.

> **Why a self-ping can't work:** a sleeping service has no running process to ping itself — the dyno is suspended. The wake-up signal must come from *outside*.

Use an external uptime monitor instead:
- Create a free account at **[UptimeRobot](https://uptimerobot.com/)** (or cron-job.org).
- Add an HTTP(S) monitor for `https://<your-app>.onrender.com/api/ping` every 5 minutes.

This steady external traffic keeps the service awake and eliminates cold-start latency for your users.

---

## 🔒 Security notes

- **OAuth sessions** — authentication is via GitHub OAuth with HttpOnly session cookies and a 7-day TTL. No passwords are stored.
- **CORS allowlist** — only origins listed in `ALLOWED_ORIGINS` may call the API, and credentialed requests are scoped to that allowlist.
- **Admin gating** — runtime settings (API key management, password changes) are restricted to the single `ADMIN_GITHUB_LOGIN` and are disabled in production.
- **Input sanitization & rate limiting** — user input is stripped of unsafe characters and capped at 100 characters before reaching Coral; requests are rate-limited (100/min general, 10/min for AI routes) to protect the query engine.
- **Secrets via environment only** — all credentials are read from environment variables. `.env` and `config.json` are git-ignored and never committed.

---

## 🗺️ Roadmap

**In progress**
- UI overhaul — refined card layouts, stronger mobile responsiveness, and theming polish.

**Planned**
- Events feed — aggregate relevant tech events alongside issues and jobs.
- NL→SQL self-correction loop — richer auto-retry on schema and timeout errors, with user-facing explanations.
- Salary normalization across Remotive and Adzuna for apples-to-apples job matching.
- GitLab, Bitbucket, and self-hosted Gitea support.

**Known limitations**
- Free Render tier sleeps after 15 minutes of inactivity (mitigated by the keep-alive ping).
- The Coral CLI enforces a 60-second per-query timeout; very large repositories may hit it when combining date and assignee filters.
- No native scheduled digest delivery yet — periodically call `/api/telegram/digest` (e.g. via UptimeRobot) as a workaround.

---

## 🤝 Contributing

Contributions are welcome. Open an issue to discuss substantial changes, or submit a pull request for fixes and improvements. Please keep secrets out of commits and run the app locally against your own OAuth App and API keys before opening a PR.

## 📄 License

Released under the [MIT License](LICENSE).

## 🐚 Credits

ContriMatch is built on the **[Coral SQL engine](https://withcoral.com/)** and the open-source data sources it makes available — GitHub, Remotive, HackerNews, DEV.to, Adzuna, and Telegram. Thanks to the Coral project and its community for the foundation that makes querying across all of these as one possible.
