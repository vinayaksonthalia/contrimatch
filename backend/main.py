"""ContriMatch Backend — Upgraded to support Native Telegram and Adzuna Engines."""
import json
import os
import subprocess
import httpx
import asyncio
import threading
import hashlib
import uuid
import secrets
import re
import time
from datetime import datetime
from collections import defaultdict

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from nl_to_sql import nl_to_sql

app = FastAPI(title="ContriMatch API", version="11.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

RATE_LIMIT_WINDOW = 60 # seconds
GENERAL_LIMIT = 100
AI_LIMIT = 10

# Store request timestamps per IP
general_requests = defaultdict(list)
ai_requests = defaultdict(list)
rate_limit_lock = threading.Lock()

@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api") and not any(p in path for p in ["/api/health", "/api/ping"]):
        client_ip = request.client.host
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for:
            client_ip = forwarded_for.split(",")[0].strip()

        now = time.time()
        with rate_limit_lock:
            # Determine if it's an AI route
            is_ai_route = any(p in path for p in ["/api/ask", "/api/explain"])
            
            if is_ai_route:
                # Check AI route rate limit
                ai_requests[client_ip] = [t for t in ai_requests[client_ip] if now - t < RATE_LIMIT_WINDOW]
                if len(ai_requests[client_ip]) >= AI_LIMIT:
                    return JSONResponse(
                        status_code=429,
                        content={"detail": "Too many requests. AI limit is 10 requests per minute."}
                    )
                ai_requests[client_ip].append(now)
            
            # Check general rate limit (all API endpoints)
            general_requests[client_ip] = [t for t in general_requests[client_ip] if now - t < RATE_LIMIT_WINDOW]
            if len(general_requests[client_ip]) >= GENERAL_LIMIT:
                return JSONResponse(
                    status_code=429,
                    content={"detail": f"Too many requests. Limit is {GENERAL_LIMIT} requests per minute."}
                )
            general_requests[client_ip].append(now)

    return await call_next(request)

CONFIG_FILE = os.path.join(os.path.dirname(__file__), "config.json")
ENV_FILE = os.path.join(os.path.dirname(__file__), ".env")

IS_PRODUCTION = any(k in os.environ for k in ["RAILWAY_ENVIRONMENT", "RAILWAY_STATIC_URL", "PRODUCTION"])

def load_env_file():
    if os.path.exists(ENV_FILE):
        try:
            with open(ENV_FILE, "r") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        k, v = line.split("=", 1)
                        v = v.strip().strip("'").strip('"')
                        os.environ[k.strip()] = v
        except Exception as e:
            print(f"Error reading .env: {e}")

# Load env file variables before setting global API credentials
load_env_file()

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
TELEGRAM_BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")

def reload_keys_in_memory():
    global GEMINI_API_KEY, TELEGRAM_BOT_TOKEN
    load_env_file()
    GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
    TELEGRAM_BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")

def hash_password(password: str, salt: str = None) -> tuple[str, str]:
    if not salt:
        salt = uuid.uuid4().hex
    h = hashlib.sha256((password + salt).encode()).hexdigest()
    return h, salt

def verify_password_hash(password: str) -> bool:
    if not os.path.exists(CONFIG_FILE):
        return False
    try:
        with open(CONFIG_FILE, "r") as f:
            config = json.load(f)
        stored_hash = config.get("password_hash")
        salt = config.get("salt")
        if not stored_hash or not salt:
            return False
        h, _ = hash_password(password, salt)
        return h == stored_hash
    except Exception:
        return False

def escape_html(text: str) -> str:
    if not text:
        return ""
    return str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


SANITIZATION_RE = re.compile(r"[^a-zA-Z0-9\s\-_.,/+#]")

def sanitize_input(val: str) -> str:
    if not val:
        return ""
    # Safe string coercion and 100-character ceiling limit to prevent long payload overhead
    val_str = str(val)[:100]
    return SANITIZATION_RE.sub("", val_str)





# ─── Coral runner ───────────────────────────────────────────────────────
def run_coral(sql: str) -> list:
    """Execute a SQL query via `coral sql` and return parsed JSON rows."""
    env = os.environ.copy()
    env["TELEGRAM_BOT_TOKEN"] = TELEGRAM_BOT_TOKEN
    # Ensure Adzuna credentials are available to the Coral subprocess
    for key in ["ADZUNA_APP_ID", "ADZUNA_APP_KEY", "GITHUB_TOKEN"]:
        val = os.environ.get(key, "")
        if val:
            env[key] = val
    try:
        r = subprocess.run(
            ["coral", "sql", sql, "--format", "json"],
            capture_output=True,
            text=True,
            timeout=60,
            env=env,
        )
        if r.returncode != 0:
            detail = r.stderr.strip() or "Unknown Coral error"
            print(f"Coral SQL error: {detail[:200]}")
            raise HTTPException(status_code=500, detail=detail)
        return json.loads(r.stdout) if r.stdout.strip() else []
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="Query timed out (60s)")
    except json.JSONDecodeError:
        return []


# ─── Dynamic Telegram Chat Resolution ──────────────────────────────────
def get_latest_chat_id() -> int:
    """Queries Vinayak's native telegram.updates source to parse the last active sender, falling back to TELEGRAM_CHAT_ID."""
    env_chat_id = os.environ.get("TELEGRAM_CHAT_ID")
    if env_chat_id:
        try:
            return int(env_chat_id)
        except ValueError:
            pass
    sql = "SELECT chat_id FROM telegram.updates ORDER BY update_id DESC LIMIT 1"
    rows = run_coral(sql)
    if rows and isinstance(rows, list) and len(rows) > 0 and "chat_id" in rows[0]:
        return rows[0]["chat_id"]
    return None



# ─── Health ─────────────────────────────────────────────────────────────
@app.get("/api/health")
def health():
    return {"status": "ok", "service": "contrimatch", "sources": 6}


@app.get("/api/ping")
def ping():
    return {"ok": True, "status": "alive"}



# ─── Issues (GitHub) ────────────────────────────────────────────────────
@app.get("/api/issues")
def get_issues(owner: str = "withcoral", repo: str = "coral"):
    owner = sanitize_input(owner)
    repo = sanitize_input(repo)
    sql = (
        f"SELECT i.title, i.user__login, i.state, i.created_at, i.html_url, i.comments, i.number "
        f"FROM github.issues i "
        f"WHERE i.owner = '{owner}' AND i.repo = '{repo}' AND i.state = 'open' AND i.assignee__login IS NULL "
        f"AND i.comments < 3 "
        f"AND i.html_url NOT LIKE '%/pull/%' "
        f"AND i.title NOT IN ('Bug', 'bug', 'Bug:', 'bug:', 'Fix', 'fix', 'Issue', 'issue', 'test', 'Test') "
        f"AND CHARACTER_LENGTH(TRIM(i.title)) > 4 "
        f"AND i.body IS NOT NULL AND CHARACTER_LENGTH(TRIM(i.body)) > 15 "
        f"AND i.title NOT IN (SELECT p.title FROM github.pulls p WHERE p.owner = '{owner}' AND p.repo = '{repo}' AND p.state = 'open') "
        f"ORDER BY i.created_at DESC LIMIT 25"
    )
    data = run_coral(sql)
    
    # PR Collision Filter: Retrieve all pulls and filter out issues that are referenced
    import re
    try:
        pulls_sql = f"SELECT title, body FROM github.pulls WHERE owner = '{owner}' AND repo = '{repo}' AND state = 'all' LIMIT 150"
        pulls = run_coral(pulls_sql)
        pull_texts = []
        for p in pulls:
            t = (p.get("title") or "").lower()
            b = (p.get("body") or "").lower()
            pull_texts.append(f"{t} {b}")
            
        filtered_data = []
        for item in data:
            issue_num = item.get("number")
            if not issue_num:
                filtered_data.append(item)
                continue
            
            pattern = re.compile(rf"(?:\b|#){issue_num}\b")
            collision = False
            for text in pull_texts:
                if pattern.search(text):
                    collision = True
                    break
            if not collision:
                filtered_data.append(item)
        data = filtered_data[:15]
    except Exception as e:
        print(f"PR collision filter error: {e}")
        data = data[:15]
    
    from datetime import datetime
    for item in data:
        comments = item.get("comments", 0)
        created_at_str = item.get("created_at", "")
        score = 100 - (comments * 12)
        if created_at_str:
            try:
                created_at = datetime.strptime(created_at_str.split("T")[0], "%Y-%m-%d")
                age_days = (datetime.now() - created_at).days
                score -= min(age_days * 0.5, 20)
            except Exception:
                pass
        item["quality_score"] = max(0, min(100, int(score)))

    return {"source": "github", "query": sql, "data": data}



# ─── Workspace Tracker (GitHub PRs) ─────────────────────────────────────
@app.get("/api/workspace")
def get_workspace(user: str = "vinayaksonthalia"):
    user = sanitize_input(user)
    sql = (
        f"SELECT title, state, created_at, html_url, number, owner, repo "
        f"FROM github.pulls "
        f"WHERE owner = 'withcoral' AND repo = 'coral' AND user__login = '{user}' "
        f"ORDER BY created_at DESC LIMIT 5"
    )
    return {"source": "github.pulls", "query": sql, "data": run_coral(sql)}


@app.get("/api/contributions")
async def get_contributions(user: str = "vinayaksonthalia"):
    user = sanitize_input(user)
    """Fetch all PRs authored by user across GitHub and group/summarize dynamically."""
    headers = {}
    token = os.environ.get("GITHUB_TOKEN", "")
    if token:
        headers["Authorization"] = f"token {token}"
    headers["Accept"] = "application/vnd.github.v3+json"
    
    url = f"https://api.github.com/search/issues?q=type:pr+author:{user}&per_page=100"
    async with httpx.AsyncClient() as client:
        r = await client.get(url, headers=headers)
        if r.status_code != 200:
            raise HTTPException(status_code=r.status_code, detail=f"GitHub API Error: {r.text}")
        data = r.json()
        
    items = data.get("items", [])
    prs = []
    for item in items:
        html_url = item.get("html_url", "")
        parts = html_url.split("/")
        owner = parts[3] if len(parts) > 3 else "unknown"
        repo = parts[4] if len(parts) > 4 else "unknown"
        
        pr_data = item.get("pull_request", {})
        is_merged = pr_data.get("merged_at") is not None
        
        if is_merged:
            state = "merged"
        else:
            state = item.get("state", "closed")
            
        prs.append({
            "title": item.get("title"),
            "number": item.get("number"),
            "state": state,
            "html_url": html_url,
            "owner": owner,
            "repo": repo,
            "created_at": item.get("created_at")
        })
    return {"data": prs}


class ResumeTipsRequest(BaseModel):
    prs: list
    resume_text: str = ""

@app.post("/api/resume_tips")
def get_resume_tips(req: ResumeTipsRequest):
    if not req.prs:
        return {"tips": [
            "Contributed to open source projects, including resolving issues and submitting pull requests.",
            "Collaborated with open-source maintainers on code reviews and pull request feedback."
        ]}
        
    # Robustly parse owner/repo details to fix None/None issues
    pr_titles = []
    for pr in req.prs:
        title = pr.get('title') or 'Contribution'
        number = pr.get('number') or ''
        owner = pr.get('owner')
        repo = pr.get('repo')
        
        # Fallback to extracting from html_url if owner/repo are missing or literal string 'None'
        if not owner or not repo or str(owner) == 'None' or str(repo) == 'None':
            html_url = pr.get('html_url') or ''
            if html_url:
                parts = html_url.split('/')
                if len(parts) > 4:
                    owner = parts[3]
                    repo = parts[4]
        
        owner = owner or 'withcoral'
        repo = repo or 'coral'
        pr_titles.append(f"- {title} (#{number}) in {owner}/{repo}")
        
    prs_str = "\n".join(pr_titles)
    
    if req.resume_text.strip():
        prompt = f"""
        You are an expert resume parser and technical reviewer.
        
        Compare the candidate's Resume Text against their actual GitHub Pull Requests listed below.
        Identify which of their contributions/pull requests are NOT mentioned or covered in their current Resume Text.
        For each missing contribution, output a specific suggestion advising them to add it.
        Each suggestion should be in the format: "Your [Specific Component/Feature] (PR #[PR Number]) in [Owner]/[Repo] is not mentioned in your resume — add this bullet: [Generate a professional, impact-oriented bullet point describing the contribution in active tense, detailing what was built, using proper software engineering terminology]."
        
        Generate 3-4 specific suggestions. If all contributions are already covered, return an empty response.
        Keep the suggestions clean and concise, suitable for direct display. Do not include introductory or concluding remarks.
        
        Resume Text:
        {req.resume_text}
        
        GitHub Pull Requests:
        {prs_str}
        """
    else:
        prompt = f"""
        Based on the following GitHub pull requests I have authored, generate 3-4 professional, impact-oriented resume bullet points that I can add to my resume.
        Focus on technical actions, outcomes, and software engineering terms.
        Keep the bullet points clean and concise, suitable for direct copy-pasting. Do not include introductory or concluding remarks.
        
        My Pull Requests:
        {prs_str}
        """
    
    try:
        from google import genai
        client = genai.Client(api_key=GEMINI_API_KEY)
        model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash")
        response = client.models.generate_content(
            model=model,
            contents=prompt,
        )
        text = response.text.strip()
        lines = [line.strip().lstrip("-").strip() for line in text.split("\n") if line.strip()]
        tips = [line for line in lines[:4] if len(line) > 10]
        return {"tips": tips}
    except Exception as e:
        print(f"Resume tips generation error: {e}")
        default_tips = []
        for pr in req.prs[:3]:
            # Fallback parsing for defaults too
            title = pr.get('title') or 'Contribution'
            number = pr.get('number') or ''
            owner = pr.get('owner')
            repo = pr.get('repo')
            if not owner or not repo or str(owner) == 'None' or str(repo) == 'None':
                html_url = pr.get('html_url') or ''
                if html_url:
                    parts = html_url.split('/')
                    if len(parts) > 4:
                        owner = parts[3]
                        repo = parts[4]
            owner = owner or 'withcoral'
            repo = repo or 'coral'
            default_tips.append(f"Authored and merged pull request '{title}' (#{number}) in {owner}/{repo} to improve core functionality.")
        default_tips.append("Collaborated with open source community maintainers to test, validate, and document new features.")
        return {"tips": default_tips}



class HelpRequest(BaseModel):
    question: str
    history: list = []

@app.post("/api/help")
def post_help(req: HelpRequest):
    summary_keywords = ["summary", "digest", "briefing", "overview", "what's new", "whats new"]
    question_clean = req.question.strip().lower()
    if any(k in question_clean for k in summary_keywords):
        return {"answer": generate_consolidated_summary(format="markdown")}

    system_prompt = (
        "You are ContriMatch's help assistant. Only answer questions about: "
        "ContriMatch features, open source contributions, GitHub issues/PRs, "
        "job searching for developers, Coral SQL, and career advice for CS students. "
        "For anything unrelated, say: 'I can only help with open source contributions, jobs, and ContriMatch features.'"
    )
    
    # Format history for Gemini
    history_str = ""
    for h in req.history[-5:]: # Keep last 5 for context limit
        history_str += f"User: {h.get('question')}\nAssistant: {h.get('answer')}\n"
        
    prompt = f"{history_str}User: {req.question}\nAssistant:"
    
    try:
        from google import genai
        client = genai.Client(api_key=GEMINI_API_KEY)
        model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash")
        response = client.models.generate_content(
            model=model,
            contents=prompt,
            config=genai.types.GenerateContentConfig(
                system_instruction=system_prompt,
                temperature=0.3,
                max_output_tokens=1000,
            ),
        )
        return {"answer": response.text.strip()}
    except Exception as e:
        print(f"Help API error: {e}")
        return {"answer": "I'm sorry, I encountered an issue processing your request. Please try again."}



# ─── Jobs (Remotive) ───────────────────────────────────────────────────
@app.get("/api/jobs")
def get_jobs(search: str = "", category: str = "Software Development", location: str = "", tech: str = "", job_type: str = ""):
    search = sanitize_input(search)
    category = sanitize_input(category)
    location = sanitize_input(location)
    tech = sanitize_input(tech)
    job_type = sanitize_input(job_type)
    conditions = []
    if search:
        conditions.append(f"search = '{search}'")
    else:
        conditions.append(f"category = '{category}'")
    
    if location:
        loc_lower = location.lower().strip()
        if loc_lower == "global":
            conditions.append("(candidate_required_location LIKE '%Worldwide%' OR candidate_required_location LIKE '%Remote%' OR candidate_required_location LIKE '%Anywhere%')")
        else:
            conditions.append(f"candidate_required_location LIKE '%{location}%'")
    if tech:
        conditions.append(f"tags LIKE '%{tech}%'")
    if job_type:
        conditions.append(f"job_type = '{job_type}'")
        
    where_clause = " AND ".join(conditions)
    sql = (
        f"SELECT title, company_name, url, tags, publication_date, "
        f"candidate_required_location, salary, job_type "
        f"FROM remotive.jobs "
        f"WHERE {where_clause} LIMIT 15"
    )
    return {"source": "remotive", "query": sql, "data": run_coral(sql)}


# ─── Jobs (Adzuna) ─────────────────────────────────────────────────────
@app.get("/api/adzuna")
def get_adzuna(what: str = "developer"):
    """Queries Vinayak's newly upstreamed Adzuna job search table function."""
    what = sanitize_input(what)
    sql = f"SELECT title, company, redirect_url AS url, location, salary_max FROM adzuna.search_jobs(what => '{what}') LIMIT 15"
    try:
        data = run_coral(sql)
    except Exception as e:
        print(f"Error querying Adzuna: {e}")
        data = []
    return {"source": "adzuna", "query": sql, "data": data}



# ─── Tech News (HackerNews) ────────────────────────────────────────────
@app.get("/api/news")
def get_news(topic: str = "open source contributing", sort: str = "points"):
    topic = sanitize_input(topic)
    if sort not in ["points", "date"]:
        sort = "points"
    
    order_clause = "ORDER BY points DESC, created_at DESC"
    if sort == "date":
        order_clause = "ORDER BY created_at DESC, points DESC"

    sql = (
        f"SELECT title, url, points, num_comments, author, created_at "
        f"FROM hn.search "
        f"WHERE query = '{topic}' "
        f"{order_clause} LIMIT 10"
    )
    return {"source": "hackernews", "query": sql, "data": run_coral(sql)}


# ─── Dev Articles (DEV.to) ─────────────────────────────────────────────
@app.get("/api/articles")
def get_articles(tag: str = "opensource", sort: str = "reactions"):
    tag = sanitize_input(tag)
    if sort not in ["reactions", "comments"]:
        sort = "reactions"

    order_clause = "ORDER BY positive_reactions_count DESC"
    if sort == "comments":
        order_clause = "ORDER BY comments_count DESC"

    sql = (
        f"SELECT title, url, positive_reactions_count, comments_count, "
        f"author_username, reading_time_minutes, description "
        f"FROM devto.articles "
        f"WHERE tag = '{tag}' "
        f"{order_clause} LIMIT 10"
    )
    return {"source": "devto", "query": sql, "data": run_coral(sql)}


# ─── Cross-Source Match (GitHub × Remotive) ─────────────────────────────
@app.get("/api/match")
def get_matches(owner: str = "facebook", repo: str = "react", tech: str = "react"):
    owner = sanitize_input(owner)
    repo = sanitize_input(repo)
    tech = sanitize_input(tech)
    sql = (
        f"WITH numbered_issues AS ("
        f"  SELECT title AS issue, html_url AS issue_url, ROW_NUMBER() OVER (ORDER BY created_at DESC) as rn "
        f"  FROM github.issues "
        f"  WHERE owner = '{owner}' AND repo = '{repo}' AND state = 'open' AND assignee__login IS NULL "
        f"  AND title NOT IN ('Bug', 'bug', 'Bug:', 'bug:', 'Fix', 'fix', 'Issue', 'issue', 'test', 'Test') "
        f"  AND CHARACTER_LENGTH(TRIM(title)) > 4 "
        f"  AND body IS NOT NULL AND CHARACTER_LENGTH(TRIM(body)) > 15"
        f"),"
        f"numbered_jobs AS ("
        f"  SELECT title AS job, company_name, url AS job_url, tags, ROW_NUMBER() OVER (ORDER BY publication_date DESC) as rn "
        f"  FROM remotive.jobs "
        f"  WHERE tags LIKE '%{tech}%'"
        f")"
        f"SELECT g.issue, g.issue_url, r.job, r.company_name, r.job_url, r.tags "
        f"FROM numbered_issues g "
        f"JOIN numbered_jobs r ON g.rn = r.rn "
        f"LIMIT 10"
    )
    return {
        "source": f"github × remotive (cross-source JOIN on '{tech}')",
        "query": sql,
        "data": run_coral(sql),
    }


# ─── Cross-Source: News × Articles ─────────────────────────────────────
@app.get("/api/trending")
def get_trending(topic: str = "javascript"):
    topic = sanitize_input(topic)
    sql = (
        f"WITH numbered_hn AS ("
        f"  SELECT title AS trending, points, url AS hn_url, ROW_NUMBER() OVER (ORDER BY points DESC) as rn "
        f"  FROM hn.search "
        f"  WHERE query = '{topic} programming'"
        f"),"
        f"numbered_devto AS ("
        f"  SELECT title AS article, url AS article_url, positive_reactions_count, ROW_NUMBER() OVER (ORDER BY positive_reactions_count DESC) as rn "
        f"  FROM devto.articles "
        f"  WHERE tag = '{topic}'"
        f")"
        f"SELECT h.trending, h.points, h.hn_url, d.article, d.article_url, d.positive_reactions_count "
        f"FROM numbered_hn h "
        f"JOIN numbered_devto d ON h.rn = d.rn "
        f"LIMIT 8"
    )
    return {
        "source": f"hackernews × devto (cross-source JOIN on '{topic}')",
        "query": sql,
        "data": run_coral(sql),
    }


# ─── Telegram Dispatch Endpoints ──────────────────────────────────────
class TelegramSendRequest(BaseModel):
    type: str
    title: str
    url: str
    subtitle: str


@app.post("/api/telegram/send")
async def send_to_telegram(req: TelegramSendRequest):
    chat_id = get_latest_chat_id()
    if not chat_id:
        raise HTTPException(status_code=400, detail="No active chat stream located. Send /start to your bot channel first.")
    
    html_msg = (
        f"🎯 <b>ContriMatch Agent Alert</b>\n\n"
        f"<b>Type:</b> {escape_html(req.type)}\n"
        f"<b>Asset:</b> {escape_html(req.title)}\n"
        f"<b>Context:</b> {escape_html(req.subtitle)}\n\n"
        f"🔗 <a href='{escape_html(req.url)}'>Inspect Contribution Node</a>"
    )
    async with httpx.AsyncClient() as client:
        tgt = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
        await client.post(tgt, json={"chat_id": chat_id, "text": html_msg, "parse_mode": "HTML"})
    return {"status": "success"}


def generate_consolidated_summary(format: str = "html") -> str:
    # 1. Fetch top 3 GitHub issues (with PR-exclusion and comments/assignee filters)
    try:
        issues_sql = (
            "SELECT title, html_url FROM github.issues "
            "WHERE owner = 'withcoral' AND repo = 'coral' AND state = 'open' AND assignee__login IS NULL "
            "AND comments < 3 "
            "AND html_url NOT LIKE '%/pull/%' "
            "AND title NOT IN ('Bug', 'bug', 'Bug:', 'bug:', 'Fix', 'fix', 'Issue', 'issue', 'test', 'Test') "
            "AND CHARACTER_LENGTH(TRIM(title)) > 4 "
            "AND body IS NOT NULL AND CHARACTER_LENGTH(TRIM(body)) > 15 "
            "AND title NOT IN (SELECT title FROM github.pulls WHERE owner = 'withcoral' AND repo = 'coral' AND state = 'open') "
            "LIMIT 3"
        )
        issues = run_coral(issues_sql)
    except Exception as e:
        print(f"Error fetching issues for summary: {e}")
        issues = []

    # 2. Fetch top 3 Remotive jobs
    try:
        remotive = run_coral("SELECT title, company_name, url FROM remotive.jobs WHERE category = 'Software Development' LIMIT 3")
    except Exception as e:
        print(f"Error fetching Remotive jobs for summary: {e}")
        remotive = []

    # 3. Fetch top 3 Adzuna jobs
    try:
        adzuna = run_coral("SELECT title, company, redirect_url AS url FROM adzuna.search_jobs(what => 'developer') LIMIT 3")
    except Exception as e:
        print(f"Error fetching Adzuna jobs for summary: {e}")
        adzuna = []

    # 4. Fetch top 3 HackerNews articles
    try:
        news = run_coral("SELECT title, url FROM hn.search WHERE query = 'open source' LIMIT 3")
    except Exception as e:
        print(f"Error fetching news for summary: {e}")
        news = []

    if format == "html":
        digest_msg = "🚀 <b>ContriMatch Dynamic Workspace Digest</b>\n\n"
        
        # 1. GitHub Issues
        digest_msg += "📋 <b>Unassigned OSS Bugs (withcoral/coral):</b>\n"
        if issues:
            for i in issues:
                url = i.get("html_url") or i.get("url") or "#"
                digest_msg += f"• <a href='{escape_html(url)}'>{escape_html(i.get('title'))}</a>\n"
        else:
            digest_msg += "🏝️ No unassigned open issues found.\n"
            
        # 2. Remotive Jobs
        digest_msg += "\n💼 <b>Top Openings on Remotive (Software):</b>\n"
        if remotive:
            for r in remotive:
                url = r.get("url") or "#"
                digest_msg += f"• <a href='{escape_html(url)}'>{escape_html(r.get('title'))}</a> at <i>{escape_html(r.get('company_name'))}</i>\n"
        else:
            digest_msg += "🏝️ No Remotive listings found.\n"
            
        # 3. Adzuna Jobs
        digest_msg += "\n🌍 <b>Top Openings on Adzuna (Developer):</b>\n"
        if adzuna:
            for a in adzuna:
                url = a.get("url") or a.get("redirect_url")
                if not url or str(url).strip().lower() == "none":
                    digest_msg += f"• {escape_html(a.get('title'))} at <i>{escape_html(a.get('company'))}</i>\n"
                else:
                    digest_msg += f"• <a href='{escape_html(url)}'>{escape_html(a.get('title'))}</a> at <i>{escape_html(a.get('company'))}</i>\n"
        else:
            digest_msg += "🏝️ No Adzuna listings found.\n"

        # 4. HackerNews News
        digest_msg += "\n📰 <b>Top Tech News (HackerNews):</b>\n"
        if news:
            for n in news:
                url = n.get("url") or "#"
                digest_msg += f"• <a href='{escape_html(url)}'>{escape_html(n.get('title'))}</a>\n"
        else:
            digest_msg += "🏝️ No HackerNews articles found.\n"
            
        # 5. Cross-Source JOIN summary
        digest_msg += (
            f"\n⚡ <b>Cross-Source Intelligence Summary:</b>\n"
            f"Matched open issues in <code>withcoral/coral</code> against active Software positions in <code>remotive.jobs</code>. "
            f"You can execute live custom SQL JOIN operations via the dashboard or by chatting with the bot directly!"
        )
    else:
        # Markdown format for Help Assistant
        digest_msg = "### 🚀 ContriMatch Dynamic Workspace Digest\n\n"
        
        # 1. GitHub Issues
        digest_msg += "#### 📋 Unassigned OSS Bugs (withcoral/coral):\n"
        if issues:
            for i in issues:
                url = i.get("html_url") or i.get("url") or "#"
                digest_msg += f"- [{i.get('title')}]({url})\n"
        else:
            digest_msg += "No unassigned open issues found.\n"
            
        # 2. Remotive Jobs
        digest_msg += "\n#### 💼 Top Openings on Remotive (Software):\n"
        if remotive:
            for r in remotive:
                url = r.get("url") or "#"
                digest_msg += f"- [{r.get('title')}]({url}) at *{r.get('company_name')}*\n"
        else:
            digest_msg += "No Remotive listings found.\n"
            
        # 3. Adzuna Jobs
        digest_msg += "\n#### 🌍 Top Openings on Adzuna (Developer):\n"
        if adzuna:
            for a in adzuna:
                url = a.get("url") or a.get("redirect_url")
                if not url or str(url).strip().lower() == "none":
                    digest_msg += f"- {a.get('title')} at *{a.get('company')}*\n"
                else:
                    digest_msg += f"- [{a.get('title')}]({url}) at *{a.get('company')}*\n"
        else:
            digest_msg += "No Adzuna listings found.\n"

        # 4. HackerNews News
        digest_msg += "\n#### 📰 Top Tech News (HackerNews):\n"
        if news:
            for n in news:
                url = n.get("url") or "#"
                digest_msg += f"- [{n.get('title')}]({url})\n"
        else:
            digest_msg += "No HackerNews articles found.\n"
            
        digest_msg += (
            f"\n#### ⚡ Cross-Source Intelligence Summary:\n"
            f"Matched open issues in `withcoral/coral` against active Software positions in `remotive.jobs`. "
            f"You can execute live custom SQL JOIN operations via the dashboard or by chatting with the bot directly!"
        )
        
    return digest_msg


@app.get("/api/telegram/digest")
async def push_digest():
    chat_id = get_latest_chat_id()
    if not chat_id:
        raise HTTPException(status_code=400, detail="Bot alignment inactive. Initialize chat history first.")

    digest_msg = generate_consolidated_summary(format="html")

    async with httpx.AsyncClient() as client:
        tgt = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
        await client.post(tgt, json={"chat_id": chat_id, "text": digest_msg, "parse_mode": "HTML"})
    return {"status": "digest_pushed"}



# ─── Settings / API Key Manager Endpoints ──────────────────────────────
class PasswordSetupRequest(BaseModel):
    password: str

class PasswordVerifyRequest(BaseModel):
    password: str

class KeysUpdateRequest(BaseModel):
    password: str
    keys: dict

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

@app.get("/api/settings/status")
def get_settings_status():
    if IS_PRODUCTION:
        return {"setup": True, "disabled": True}
    setup = os.path.exists(CONFIG_FILE)
    if setup:
        try:
            with open(CONFIG_FILE, "r") as f:
                config = json.load(f)
            setup = "password_hash" in config
        except Exception:
            setup = False
    return {"setup": setup, "disabled": False}

@app.post("/api/settings/setup")
def setup_password(req: PasswordSetupRequest):
    if IS_PRODUCTION:
        raise HTTPException(status_code=403, detail="Settings are disabled in production.")
    if os.path.exists(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, "r") as f:
                config = json.load(f)
            if "password_hash" in config:
                raise HTTPException(status_code=400, detail="Password already configured.")
        except Exception:
            pass
            
    h, salt = hash_password(req.password)
    config = {"password_hash": h, "salt": salt}
    with open(CONFIG_FILE, "w") as f:
        json.dump(config, f)
    return {"ok": True}

@app.post("/api/settings/verify")
def verify_password(req: PasswordVerifyRequest):
    if IS_PRODUCTION:
        raise HTTPException(status_code=403, detail="Settings are disabled in production.")
    if not verify_password_hash(req.password):
        raise HTTPException(status_code=401, detail="Wrong password")
    return {"ok": True}

@app.post("/api/settings/keys/get")
def get_keys(req: PasswordVerifyRequest):
    if IS_PRODUCTION:
        raise HTTPException(status_code=403, detail="Settings are disabled in production.")
    if not verify_password_hash(req.password):
        raise HTTPException(status_code=401, detail="Wrong password")
    load_env_file()
    return {
        "keys": {
            "GEMINI_API_KEY": os.environ.get("GEMINI_API_KEY", ""),
            "TELEGRAM_BOT_TOKEN": os.environ.get("TELEGRAM_BOT_TOKEN", ""),
            "GITHUB_TOKEN": os.environ.get("GITHUB_TOKEN", ""),
            "GEMINI_MODEL": os.environ.get("GEMINI_MODEL", "gemini-3.5-flash")
        }
    }

@app.post("/api/settings/keys/update")
async def update_keys(req: KeysUpdateRequest):
    if IS_PRODUCTION:
        raise HTTPException(status_code=403, detail="Settings are disabled in production.")
    if not verify_password_hash(req.password):
        raise HTTPException(status_code=401, detail="Wrong password")
        
    env_lines = []
    if os.path.exists(ENV_FILE):
        try:
            with open(ENV_FILE, "r") as f:
                env_lines = f.readlines()
        except Exception:
            pass

    parsed = {}
    for i, line in enumerate(env_lines):
        sline = line.strip()
        if sline and not sline.startswith("#") and "=" in line:
            k, _ = sline.split("=", 1)
            parsed[k.strip()] = i

    for k, v in req.keys.items():
        k = k.strip()
        v = v.strip()
        if k in parsed:
            env_lines[parsed[k]] = f"{k}={v}\n"
        else:
            env_lines.append(f"{k}={v}\n")

    try:
        with open(ENV_FILE, "w") as f:
            f.writelines(env_lines)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to write .env: {e}")

    reload_keys_in_memory()
    
    chat_id = get_latest_chat_id()
    if chat_id and TELEGRAM_BOT_TOKEN:
        timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        msg = f"🔑 <b>Security Notification</b>\n\nAPI keys have been updated successfully in your workspace settings at <i>{timestamp}</i>."
        try:
            async with httpx.AsyncClient() as client:
                tgt = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
                await client.post(tgt, json={"chat_id": chat_id, "text": msg, "parse_mode": "HTML"})
        except Exception as e:
            print(f"Failed to send Telegram notification: {e}")
            
    return {"ok": True, "updated": list(req.keys.keys())}

@app.post("/api/settings/change_password")
def change_password(req: ChangePasswordRequest):
    if IS_PRODUCTION:
        raise HTTPException(status_code=403, detail="Settings are disabled in production.")
    if not verify_password_hash(req.current_password):
        raise HTTPException(status_code=401, detail="Wrong current password")
        
    h, salt = hash_password(req.new_password)
    config = {"password_hash": h, "salt": salt}
    with open(CONFIG_FILE, "w") as f:
        json.dump(config, f)
    return {"ok": True}

@app.post("/api/settings/forgot_password")
async def forgot_password_recovery():
    if IS_PRODUCTION:
        raise HTTPException(status_code=403, detail="Settings are disabled in production.")
    chat_id = get_latest_chat_id()
    if not chat_id:
        raise HTTPException(
            status_code=400, 
            detail="Cannot recover password: No active Telegram chat alignment found. Please send a message to the bot first."
        )
        
    recovery_pwd = secrets.token_hex(4)
    h, salt = hash_password(recovery_pwd)
    
    config = {"password_hash": h, "salt": salt}
    try:
        with open(CONFIG_FILE, "w") as f:
            json.dump(config, f)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to reset password: {e}")
        
    msg = (
        f"🔑 <b>ContriMatch Security Alert</b>\n\n"
        f"A settings password recovery was initiated.\n"
        f"Your password has been reset to: <code>{recovery_pwd}</code>\n\n"
        f"Please use this temporary password to log in and update your password immediately."
    )
    
    async with httpx.AsyncClient() as client:
        tgt = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
        await client.post(tgt, json={"chat_id": chat_id, "text": msg, "parse_mode": "HTML"})
        
    return {"status": "sent"}


# ─── NL → SQL Agent ────────────────────────────────────────────────────
class AskRequest(BaseModel):
    question: str
    history: list = []


@app.post("/api/ask")
def ask_agent(req: AskRequest):
    """Natural-language to SQL with an autonomous self-healing execution loop."""
    if not GEMINI_API_KEY:
        raise HTTPException(status_code=500, detail="GEMINI_API_KEY not set")

    # Step 1: Initial natural language compilation (with context)
    sql = nl_to_sql(req.question, GEMINI_API_KEY, req.history)

    sql_stripped = sql.strip()
    is_sql = sql_stripped.upper().startswith("SELECT") or sql_stripped.upper().startswith("WITH")

    if not is_sql:
        return {
            "question": req.question,
            "sql": "",
            "data": [],
            "count": 0,
            "conversational_answer": sql,
            "healed": False
        }

    try:
        # Attempt primary execution
        data = run_coral(sql)
        error_logs = None
    except HTTPException as first_err:
        # STEP 2: AUTONOMOUS SELF-HEALING LAYER
        # Capture the raw terminal compilation error from the Coral CLI
        error_logs = first_err.detail
        
        healing_prompt = f"""
        The previous SQL query you generated failed with a syntax or schema validation error.
        Original Question: {req.question}
        Broken SQL Generated: {sql}
        Coral CLI Error Message: {error_logs}
        
        Analyze the error message carefully. Regenerate the corrected Coral SQL query. 
        Follow all original system guidelines strictly. Return ONLY the raw SQL query string.
        """
        # Re-request corrected syntax using the error feedback loop
        sql = nl_to_sql(healing_prompt, GEMINI_API_KEY, req.history)
        
        try:
            # Re-attempt execution with healed query
            data = run_coral(sql)
            error_logs = None  # Error cleared successfully
        except HTTPException as second_err:
            return {
                "question": req.question,
                "sql": sql,
                "error": f"Self-healing loop failed. Final Error: {second_err.detail}",
                "data": [],
                "healed": False
            }

    # Dynamic Quality Score calculation for github issues
    for item in data:
        if isinstance(item, dict) and "html_url" in item and ("user__login" in item or "user_login" in item or "number" in item):
            comments = item.get("comments", 0)
            created_at_str = item.get("created_at", "")
            try:
                comments_val = int(comments) if comments is not None else 0
            except ValueError:
                comments_val = 0
            score = 100 - (comments_val * 12)
            if created_at_str:
                try:
                    created_at = datetime.strptime(created_at_str.split("T")[0], "%Y-%m-%d")
                    age_days = (datetime.now() - created_at).days
                    score -= min(age_days * 0.5, 20)
                except Exception:
                    pass
            item["quality_score"] = max(0, min(100, int(score)))

    return {
        "question": req.question,
        "sql": sql,
        "data": data,
        "count": len(data),
        "healed": (error_logs is not None)
    }


class ExplainRequest(BaseModel):
    sql: str


@app.post("/api/explain")
def explain_sql(req: ExplainRequest):
    """Explain a generated SQL query using Gemini API."""
    if not GEMINI_API_KEY:
        raise HTTPException(status_code=500, detail="GEMINI_API_KEY not set")
    if not req.sql:
        return {"explanation": "No query provided."}
        
    prompt = f"""
    You are an expert on Coral SQL and databases. Explain the following Coral SQL query in simple, educational terms.
    Describe:
    1. What sources/tables are queried (e.g., GitHub, HackerNews, DEV.to, Remotive, Adzuna).
    2. Any filters applied (e.g., owner, repo, tag, state).
    3. How the tables are joined or zipped if a JOIN is present.
    4. What the final result set represents.
    
    Query:
    {req.sql}
    
    Keep the explanation educational, concise, and structured in clean markdown.
    """
    try:
        from google import genai
        client = genai.Client(api_key=GEMINI_API_KEY)
        model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash")
        response = client.models.generate_content(
            model=model,
            contents=prompt,
        )
        return {"explanation": response.text.strip()}
    except Exception as e:
        print(f"Explain API error: {e}")
        return {"explanation": f"Failed to generate explanation: {e}"}


# ─── Telegram Polling Loop ────────────────────────────────────────────
TELEGRAM_CHAT_HISTORIES = {}

def start_telegram_polling():
    async def poll_loop():
        # Initialize last_update_id from database to avoid replying to old updates
        last_update_id = 0
        try:
            init_rows = run_coral("SELECT update_id FROM telegram.updates ORDER BY update_id DESC LIMIT 1")
            if init_rows and isinstance(init_rows, list) and len(init_rows) > 0 and "update_id" in init_rows[0]:
                last_update_id = init_rows[0]["update_id"]
        except Exception as e:
            print(f"Error initializing telegram polling offset: {e}")

        print(f"Telegram polling loop active. Initial offset: {last_update_id}")

        current_sleep = 6
        min_sleep = 6
        max_sleep = 60
        step_sleep = 6

        while True:
            had_activity = False
            try:
                # Query native telegram.updates source for unhandled user messages
                sql = f"SELECT update_id, chat_id, text FROM telegram.updates WHERE offset = {last_update_id + 1} LIMIT 1"
                rows = run_coral(sql)
                
                if rows and isinstance(rows, list) and len(rows) > 0:
                    had_activity = True
                    for row in rows:
                        last_update_id = row["update_id"]
                        chat_id = row["chat_id"]
                        user_prompt = row.get("text", "")
                        
                        if not user_prompt or user_prompt.startswith("/"):
                            continue # Skip empty messages or standard slash routing commands
                            
                        # Intercept summary request keywords
                        summary_keywords = ["summary", "digest", "briefing", "overview", "what's new", "whats new"]
                        user_prompt_clean = user_prompt.strip().lower()
                        if any(k in user_prompt_clean for k in summary_keywords):
                            reply = generate_consolidated_summary(format="html")
                            async with httpx.AsyncClient() as client:
                                tgt = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
                                await client.post(tgt, json={"chat_id": chat_id, "text": reply, "parse_mode": "HTML"})
                            continue

                        # Telegram guardrail check
                        msg_words = [w.strip(".,!?;:()\"'").lower() for w in user_prompt.split()]
                        if any(w in ['joke', 'story', 'poem', 'weather', 'cricket', 'movie', 'funny'] for w in msg_words):
                            async with httpx.AsyncClient() as client:
                                tgt = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
                                await client.post(tgt, json={"chat_id": chat_id, "text": "I can only help with OSS contributions, jobs, and tech news."})
                            continue
                            
                        # Retrieve conversation history context for this Telegram chat
                        history = TELEGRAM_CHAT_HISTORIES.get(chat_id, [])

                        # Route the plain text question through the autonomous ask core (with history)
                        ai_payload = ask_agent(AskRequest(question=user_prompt, history=history))
                        
                        if "conversational_answer" in ai_payload:
                            reply = f"🤖 <b>ContriMatch Agent Response:</b>\n\n{escape_html(ai_payload['conversational_answer'])}"
                            history.append({
                                "question": user_prompt,
                                "answer": ai_payload["conversational_answer"]
                            })
                            TELEGRAM_CHAT_HISTORIES[chat_id] = history[-5:]
                            async with httpx.AsyncClient() as client:
                                tgt = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
                                await client.post(tgt, json={"chat_id": chat_id, "text": reply, "parse_mode": "HTML"})
                            continue

                        # Store history if SQL was successfully generated
                        if "sql" in ai_payload and ai_payload["sql"]:
                            history.append({
                                "question": user_prompt,
                                "answer": ai_payload["sql"]
                            })
                            TELEGRAM_CHAT_HISTORIES[chat_id] = history[-5:]

                        # Format a summary string response
                        reply = f"🤖 <b>ContriMatch Agent Response:</b>\n\n"
                        reply += f"❓ <b>Question:</b> {escape_html(user_prompt)}\n"
                        if "sql" in ai_payload and ai_payload["sql"]:
                            reply += f"<code>{escape_html(ai_payload['sql'])}</code>\n\n"
                        
                        if ai_payload.get("error"):
                            reply += f"⚠️ <b>Error:</b> {escape_html(ai_payload['error'])}"
                        elif ai_payload.get("data"):
                            reply += f"🎯 Found <b>{ai_payload['count']}</b> matches matching your intent.\n\n"
                            # Add some preview of the results
                            for item in ai_payload["data"][:3]: # top 3 results
                                title = item.get("title") or item.get("issue") or item.get("trending") or item.get("article") or list(item.values())[0]
                                url = item.get("url") or item.get("html_url") or item.get("issue_url") or item.get("job_url")
                                if not url or str(url).strip() == "" or str(url).strip().lower() == "none":
                                    reply += f"• {escape_html(title)}\n"
                                else:
                                    reply += f"• <a href='{escape_html(url)}'>{escape_html(title)}</a>\n"
                        else:
                            reply += "🏝️ No active source rows matched this criteria."
                            
                        # Dispatch directly back to the phone
                        async with httpx.AsyncClient() as client:
                            tgt = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
                            await client.post(tgt, json={"chat_id": chat_id, "text": reply, "parse_mode": "HTML"})
            except Exception as loop_err:
                print(f"Telegram polling loop exception: {loop_err}")

            if had_activity:
                current_sleep = min_sleep
            else:
                current_sleep = min(current_sleep + step_sleep, max_sleep)
            
            await asyncio.sleep(current_sleep)

    def run_in_thread():
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        loop.run_until_complete(poll_loop())

    threading.Thread(target=run_in_thread, daemon=True).start()


def auto_register_coral_sources():
    """Auto-register required Coral sources on container startup."""
    sources = [
        "github",
        "remotive",
        "hn",
        "devto",
        "telegram",
        "adzuna",
    ]
    for name in sources:
        if name == "github":
            cmd = ["coral", "source", "add", "github"]
        else:
            manifest_path = os.path.join(os.path.dirname(__file__), "sources", name, "manifest.yaml")
            cmd = ["coral", "source", "add", "--file", manifest_path]
        try:
            result = subprocess.run(
                cmd,
                capture_output=True, text=True, timeout=30,
                env=os.environ.copy()
            )
            print(f"Coral source '{name}': {result.stdout.strip() or result.stderr.strip()}")
        except Exception as e:
            print(f"Could not register coral source '{name}': {e}")


@app.on_event("startup")
def startup_event():
    auto_register_coral_sources()
    if TELEGRAM_BOT_TOKEN:
        start_telegram_polling()
    else:
        print("Telegram polling disabled: TELEGRAM_BOT_TOKEN env var not set.")


# ─── Serve frontend ────────────────────────────────────────────────────

FRONTEND_DIR = os.path.join(os.path.dirname(__file__), "..", "frontend")
if os.path.isdir(FRONTEND_DIR):
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", 8000))
    print(f"\n  🎯 ContriMatch API starting on http://localhost:{port}")
    print("  📡 Sources: GitHub · Remotive · HackerNews · DEV.to")
    print("  🤖 NL→SQL: " + ("Enabled" if GEMINI_API_KEY else "Disabled (set GEMINI_API_KEY)"))
    print()
    uvicorn.run(app, host="0.0.0.0", port=port)
