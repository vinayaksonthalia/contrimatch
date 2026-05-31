/**
 * ContriMatch — Frontend Application (Upgraded v11.0)
 * Connects to FastAPI backend (port 8000) and renders Coral SQL results.
 */

const API = `${window.location.origin}/api`;

let askHistory = [];

function showToast(message, type = "info") {
  let container = document.getElementById("toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "toast-container";
    container.style.position = "fixed";
    container.style.bottom = "20px";
    container.style.right = "20px";
    container.style.zIndex = "10000";
    container.style.display = "flex";
    container.style.flexDirection = "column";
    container.style.gap = "10px";
    container.style.pointerEvents = "none";
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.style.pointerEvents = "auto";
  toast.style.background = "var(--bg-card, rgba(30, 41, 59, 0.7))";
  toast.style.backdropFilter = "blur(12px)";
  toast.style.border = "1px solid var(--border, rgba(255, 255, 255, 0.1))";
  if (type === "success") {
    toast.style.borderColor = "rgba(74, 222, 128, 0.4)";
    toast.style.boxShadow = "0 4px 12px rgba(74, 222, 128, 0.15)";
  } else if (type === "error") {
    toast.style.borderColor = "rgba(244, 63, 94, 0.4)";
    toast.style.boxShadow = "0 4px 12px rgba(244, 63, 94, 0.15)";
  } else {
    toast.style.borderColor = "rgba(124, 108, 240, 0.4)";
    toast.style.boxShadow = "0 4px 12px rgba(124, 108, 240, 0.15)";
  }
  toast.style.color = "var(--text-primary, #ffffff)";
  toast.style.padding = "12px 20px";
  toast.style.borderRadius = "8px";
  toast.style.fontSize = "13px";
  toast.style.fontWeight = "500";
  toast.style.minWidth = "250px";
  toast.style.maxWidth = "400px";
  toast.style.display = "flex";
  toast.style.alignItems = "center";
  toast.style.justifyContent = "space-between";
  toast.style.gap = "12px";
  toast.style.opacity = "0";
  toast.style.transform = "translateY(20px)";
  toast.style.transition = "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)";

  let icon = "ℹ️";
  if (type === "success") icon = "✅";
  if (type === "error") icon = "❌";
  if (type === "warning") icon = "⚠️";

  toast.innerHTML = `
    <div style="display: flex; align-items: center; gap: 8px;">
      <span>${icon}</span>
      <span>${esc(message)}</span>
    </div>
    <span style="cursor: pointer; opacity: 0.6; font-weight: bold; font-size: 16px; margin-left: auto;" onclick="this.parentElement.remove()">×</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "1";
    toast.style.transform = "translateY(0)";
  }, 10);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(-20px)";
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 4000);
}

// Override native alert globally
window.alert = function(msg) {
  showToast(msg, "info");
};


let currentAskResults = null;
let showRawJson = false;
let loadedNews = [];
let loadedArticles = [];
let remotiveJobsCount = 0;
let adzunaJobsCount = 0;

function updateJobsStat() {
  const el = document.getElementById("stat-jobs");
  if (el) {
    el.textContent = remotiveJobsCount + adzunaJobsCount;
  }
}

// Global scope track map to protect against interval layering
const activeTimelines = {};

// ─── Native Telegram Brokers ──────────────────────────────────────────
async function sendToTelegram(event, type, title, url, subtitle) {
  event.stopPropagation();
  event.preventDefault();
  try {
    const res = await fetch(`${API}/telegram/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, title, url, subtitle })
    });
    if (res.ok) showToast("✈️ Record dispatched to Telegram Bot channel!", "success");
    else {
      const err = await res.json();
      showToast(`⚠️ Hold: ${err.detail}`, "error");
    }
  } catch (e) { showToast(`Error: ${e.message}`, "error"); }
}

async function sendDigest() {
  toggleElementLoading("digest-btn", true);
  try {
    const res = await fetch(`${API}/telegram/digest`);
    if (res.ok) showToast("🚀 Dynamic summary digest dispatched directly to Telegram!", "success");
    else {
      const err = await res.json().catch(() => null);
      showToast(`⚠️ Digest push failed: ${err?.detail || 'Unknown error. Check that TELEGRAM_CHAT_ID is set.'}`, "error");
    }
  } catch (e) { showToast(`Error: ${e.message}`, "error"); }
  finally { toggleElementLoading("digest-btn", false); }
}


// ─── Live Adzuna Integration Panel ───────────────────────────────────
async function loadAdzuna() {
  const el = document.getElementById("adzuna-body");
  const keyword = document.getElementById("adzuna-query-input")?.value.trim() || "";
  const location = document.getElementById("adzuna-location-input")?.value.trim() || "";
  const jobType = document.getElementById("adzuna-type-input")?.value.trim() || "";

  // Concatenate cleanly handling spacing and trimming
  const what = `${keyword} ${location} ${jobType}`.trim() || "developer";

  startPanelTimeline("adzuna-body", ["💼 Initializing Adzuna lookup criteria...", "🌐 Polling global category indices..."]);
  try {
    const res = await fetch(`${API}/adzuna?what=${encodeURIComponent(what)}`);
    const json = await res.json();
    const data = json.data || [];
    adzunaJobsCount = data.length;
    updateJobsStat();
    stopPanelTimeline("adzuna-body");

    if (!data.length) { el.innerHTML = getEmptyStateHTML("No Openings Found", "Try altering search terms or location."); return; }
    el.innerHTML = data.map(d => `
      <div class="data-row">
        <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
          <a href="${esc(d.url)}" target="_blank">💼 ${esc(d.title)}</a>
          <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'Adzuna Position', '${esc(d.title)}', '${esc(d.url)}', '${esc(d.company)}')">✈️ Send</button>
        </div>
        <div class="row-meta"><span>🏢 ${esc(d.company)}</span><span>📍 ${esc(d.location)}</span></div>
      </div>
    `).join("");
  } catch (err) { stopPanelTimeline("adzuna-body"); el.innerHTML = `<div class="error-msg">${esc(err.message)}</div>`; }
}
function reloadAdzuna() { loadAdzuna(); }

function resetAdzunaFilters() {
  const query = document.getElementById("adzuna-query-input");
  const loc = document.getElementById("adzuna-location-input");
  const type = document.getElementById("adzuna-type-input");
  if (query) query.value = "developer";
  if (loc) loc.value = "";
  if (type) type.value = "";
  loadAdzuna();
}


// ─── Utility: safe HTML escape ─────────────────────────────────────
function esc(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ─── Utility: relative time ────────────────────────────────────────
function timeAgo(dateStr) {
  if (!dateStr) return "";
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

// ─── Utility: truncate text ────────────────────────────────────────
function truncate(str, max) {
  if (!str) return "";
  return str.length > max ? str.substring(0, max) + "…" : str;
}

// ─── Utility: render tag pills ─────────────────────────────────────
function renderTags(tagStr, max) {
  if (!tagStr) return "";
  const tags = tagStr.split(",").map((t) => t.trim()).filter(Boolean).slice(0, max || 5);
  return (
    '<div class="tag-list">' +
    tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("") +
    "</div>"
  );
}

// ─── Utility: Button Loading State Toggle ─────────────────────────
function toggleElementLoading(buttonId, isLoading) {
  const btn = document.getElementById(buttonId);
  if (!btn) return;
  btn.disabled = isLoading;
  if (isLoading) {
    btn.classList.add('loading');
  } else {
    btn.classList.remove('loading');
  }
}

// ─── Utility: Timeline Loading State Rotation ──────────────────────
function startPanelTimeline(elementId, customPipelines) {
  const container = document.getElementById(elementId);
  if (!container) return;

  // Clear any existing active timer running on this specific node
  if (activeTimelines[elementId]) {
    clearInterval(activeTimelines[elementId]);
  }

  const pipelines = customPipelines || [
    "📡 Initializing local Coral database workspace...",
    "🐙 Synchronizing upstream GitHub project schemas...",
    "💼 Mapping remote career parameters via Remotive API...",
    "🧬 Resolving cross-source data constraints..."
  ];
  
  let index = 0;
  container.innerHTML = `<div class="loading"><div class="spinner"></div> ${pipelines[0]}</div>`;

  activeTimelines[elementId] = setInterval(() => {
    index++;
    const loader = container.querySelector(".loading");
    if (loader) {
      loader.innerHTML = `<div class="spinner"></div> ${pipelines[index % pipelines.length]}`;
    }
  }, 1200);
}

function stopPanelTimeline(elementId) {
  if (activeTimelines[elementId]) {
    clearInterval(activeTimelines[elementId]);
    delete activeTimelines[elementId];
  }
}

// ─── Utility: High-Fidelity Empty State Box ────────────────────────
function getEmptyStateHTML(title = "No Matching Data Nodes Found", desc = "The sources compiled successfully, but no active records exist for this contextual filter.") {
  return `
    <div class="empty-state-box" style="text-align: center; padding: 40px 20px; border: 1px dashed var(--border); border-radius: var(--radius); margin: 10px 0;">
      <div style="font-size: 26px; margin-bottom: 10px;">🏝️</div>
      <div style="font-size: 13px; font-weight: 600; color: var(--text-primary);">${esc(title)}</div>
      <div style="font-size: 11px; color: var(--text-muted); margin-top: 6px; line-height: 1.4;">${esc(desc)}</div>
    </div>
  `;
}

// ─── Utility: Theme Toggle ─────────────────────────────────────────
function toggleTheme() {
  const body = document.body;
  const btn = document.getElementById("theme-btn");
  const isLight = body.classList.toggle("light-theme");
  
  if (isLight) {
    btn.textContent = "🌙 Dark";
    localStorage.setItem("theme", "light");
  } else {
    btn.textContent = "☀️ Light";
    localStorage.setItem("theme", "dark");
  }
}

// ─── Load: Issues (GitHub) ─────────────────────────────────────────
// ─── Live Dynamic Multi-Repo OSS Issues ─────────────────────────────
let issueRepos = JSON.parse(localStorage.getItem("issueRepos")) || ["withcoral/coral"];

function saveIssueRepos() {
  localStorage.setItem("issueRepos", JSON.stringify(issueRepos));
}

function renderRepoBadges() {
  const activeBox = document.getElementById("issues-active-repos");
  if (!activeBox) return;
  activeBox.innerHTML = issueRepos.map(r => `
    <span class="source-badge" style="border-color: var(--accent-light); padding: 2px 8px; font-size: 10px; display: inline-flex; align-items: center; gap: 6px; background: var(--bg-elevated);">
      ${esc(r)}
      <span onclick="deleteIssueRepo('${esc(r)}')" style="cursor: pointer; font-weight: bold; color: var(--pink); margin-left: 4px; font-size: 12px;">×</span>
    </span>
  `).join("");
}

function addIssueRepo() {
  const input = document.getElementById("issues-new-repo-input");
  if (!input) return;
  const val = input.value.trim();
  if (!val) return;
  if (!val.includes("/")) {
    alert("Please enter repository in owner/repo format (e.g. facebook/react).");
    return;
  }
  if (!issueRepos.includes(val)) {
    issueRepos.push(val);
    saveIssueRepos();
    input.value = "";
    loadIssues();
  }
}

function deleteIssueRepo(val) {
  issueRepos = issueRepos.filter(r => r !== val);
  if (issueRepos.length === 0) issueRepos = ["withcoral/coral"];
  saveIssueRepos();
  loadIssues();
}

let repoCollapsedStates = {};

function toggleRepoIssueSection(id) {
  const el = document.getElementById(id);
  const arrow = document.getElementById(id + "-arrow");
  if (!el) return;
  const isHidden = el.style.display === "none";
  el.style.display = isHidden ? "block" : "none";
  if (arrow) arrow.textContent = isHidden ? "▼" : "▶";
  repoCollapsedStates[id] = !isHidden; // True if collapsed (was visible, now hidden)
}

function suggestMatch(owner, repo, title) {
  document.getElementById("match-owner").value = owner;
  document.getElementById("match-repo").value = repo;
  
  let tech = "react"; // Default fallback
  const t = title.toLowerCase();
  if (t.includes("python") || t.includes("fastapi")) tech = "python";
  else if (t.includes("typescript") || t.includes("ts")) tech = "typescript";
  else if (t.includes("javascript") || t.includes("js")) tech = "javascript";
  else if (t.includes("supabase")) tech = "supabase";
  else if (t.includes("telegram")) tech = "telegram";
  else if (t.includes("adzuna")) tech = "adzuna";
  else if (t.includes("remotive")) tech = "remotive";
  else if (t.includes("hn") || t.includes("hackernews")) tech = "hackernews";
  else if (t.includes("devto")) tech = "devto";
  
  document.getElementById("match-tech").value = tech;
  loadMatches();
  
  // Smooth scroll
  document.getElementById("match-card")?.scrollIntoView({ behavior: 'smooth' });
}

async function loadIssues() {
  const el = document.getElementById("issues-body");
  if (!el) return;
  
  renderRepoBadges();
  
  startPanelTimeline("issues-body", [
    "🐙 Polling upstream GitHub REST endpoints...",
    "🔑 Validating project access parameters...",
    "📦 Unpacking repository issue nodes...",
    "✅ Filtering out PR collisions..."
  ]);

  let totalIssuesCount = 0;
  let html = "";
  
  try {
    for (const item of issueRepos) {
      const [owner, repo] = item.split("/");
      const repoId = `repo-section-${owner}-${repo}`.replace(/\./g, "-").replace(/\//g, "-");
      
      const res = await fetch(`${API}/issues?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`);
      const json = await res.json();
      const data = json.data || [];
      totalIssuesCount += data.length;
      
      const isCollapsed = repoCollapsedStates[repoId] === true;
      const displayStyle = isCollapsed ? "none" : "block";
      const arrowChar = isCollapsed ? "▶" : "▼";
      
      html += `
        <div class="repo-issue-section" style="margin-bottom: 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; background: var(--bg-card);">
          <div class="repo-issue-header" onclick="toggleRepoIssueSection('${repoId}')" style="display:flex; justify-content:space-between; align-items:center; cursor:pointer; padding: 10px 14px; background: var(--bg-elevated); border-bottom: 1px solid var(--border);">
            <span style="font-weight:600; font-size:12px; color: var(--text-primary);">📂 ${esc(owner)}/${esc(repo)}</span>
            <div style="display:flex; align-items:center; gap: 8px;">
              <span class="org-badge" style="font-size: 9px; padding: 2px 6px; background: var(--accent-glow); color: var(--accent-light); border-radius: 12px; border: 1px solid rgba(124, 108, 240, 0.2); font-weight: 600;">${data.length} issues</span>
              <span class="repo-issue-arrow" id="${repoId}-arrow" style="font-size: 10px; color: var(--text-secondary); transition: transform 0.2s;">${arrowChar}</span>
            </div>
          </div>
          <div class="repo-issue-body" id="${repoId}" style="display:${displayStyle}; padding: 10px;">
            ${data.length === 0 ? `<div style="font-size: 11px; color: var(--text-muted); text-align: center; padding: 12px;">🏝️ No unassigned open issues found.</div>` : 
              data.map(d => `
                <div class="data-row" onclick="suggestMatch('${esc(owner)}', '${esc(repo)}', '${esc(d.title)}')" style="cursor: pointer; border-bottom: 1px solid var(--border); padding-bottom: 8px; margin-bottom: 8px; transition: background 0.2s;" onmouseover="this.style.background='var(--bg-hover)'" onmouseout="this.style.background='none'">
                  <div class="row-title" style="display:flex; justify-content:space-between; align-items:center; gap: 10px;">
                    <a href="${esc(d.html_url)}" target="_blank" onclick="event.stopPropagation();" style="font-size: 12px; font-weight: 500;">${esc(d.title)}</a>
                    <button class="btn btn-sm" style="padding:2px 6px; font-size:10px; flex-shrink: 0;" onclick="event.stopPropagation(); sendToTelegram(event, 'GitHub Bug', '${esc(d.title)}', '${esc(d.html_url)}', '#${d.number || ''}')">✈️ Send</button>
                  </div>
                  <div class="row-meta" style="margin-top: 4px;">
                    <span>👤 ${esc(d.user__login || d.user_login)}</span>
                    <span>💬 ${d.comments || 0}</span>
                    <span>🕐 ${timeAgo(d.created_at)}</span>
                    <span>#${d.number || ""}</span>
                    ${d.quality_score !== undefined ? `<span class="quality-badge" style="background: ${d.quality_score >= 80 ? 'rgba(74, 222, 128, 0.12)' : 'rgba(240, 150, 92, 0.12)'}; color: ${d.quality_score >= 80 ? 'var(--green)' : 'var(--orange)'}; font-weight: 700; padding: 1px 5px; border-radius: 4px; font-size: 9px; border: 1px solid ${d.quality_score >= 80 ? 'var(--green)40' : 'var(--orange)40'}">🎯 ${d.quality_score}% Match</span>` : ''}
                  </div>
                </div>
              `).join("")
            }
          </div>
        </div>
      `;
    }
    
    stopPanelTimeline("issues-body");
    el.innerHTML = html;
    document.getElementById("stat-issues").textContent = totalIssuesCount;
    
  } catch (err) {
    stopPanelTimeline("issues-body");
    el.innerHTML = `<div class="error-msg">Failed to load issues: ${esc(err.message)}</div>`;
  }
}

async function reloadIssues() {
  loadIssues();
}

// Curated keyword-to-technology mapping
const SKILL_MAP = [
  { keywords: ['render', 'railway', 'deploy', 'docker', 'dockerfile'], tech: ['python', 'docker'] },
  { keywords: ['telegram', 'bot'], tech: ['python', 'telegram'] },
  { keywords: ['ui', 'react', 'vite', 'frontend', 'app.js', 'style.css', 'index.html'], tech: ['react', 'javascript', 'typescript'] },
  { keywords: ['db', 'sql', 'postgres', 'mysql', 'sqlite', 'database', 'adzuna', 'hn', 'devto', 'maven'], tech: ['sql'] },
  { keywords: ['api', 'rust', 'bindings', 'cargo', 'crates', 'coral-app', 'coral-engine'], tech: ['rust'] },
  { keywords: ['maven', 'java', 'spring'], tech: ['java'] }
];

function getTechFromPRs(prs) {
  const matchedTech = new Set();
  prs.forEach(pr => {
    const title = (pr.title || "").toLowerCase();
    const repo = (pr.repo || "").toLowerCase();
    const combined = `${title} ${repo}`;
    
    SKILL_MAP.forEach(mapping => {
      if (mapping.keywords.some(kw => combined.includes(kw))) {
        mapping.tech.forEach(t => matchedTech.add(t));
      }
    });
  });
  return Array.from(matchedTech);
}

function updateContributionTechTags(techs) {
  const jobsEl = document.getElementById("jobs-contrib-tech");
  const jobsListEl = document.getElementById("jobs-contrib-tech-list");
  const adzunaEl = document.getElementById("adzuna-contrib-tech");
  const adzunaListEl = document.getElementById("adzuna-contrib-tech-list");
  
  if (!techs || techs.length === 0) {
    if (jobsEl) jobsEl.style.display = "none";
    if (adzunaEl) adzunaEl.style.display = "none";
    return;
  }
  
  // Show panels
  if (jobsEl) jobsEl.style.display = "flex";
  if (adzunaEl) adzunaEl.style.display = "flex";
  
  const generateBadges = (targetInputId, reloadFuncStr) => {
    return techs.map(t => {
      return `<span class="tech-badge" style="background: var(--primary-opacity, rgba(59, 130, 246, 0.15)); border: 1px solid var(--border); color: var(--accent-light); padding: 2px 8px; border-radius: 4px; cursor: pointer; font-weight: 600; font-size: 10px; transition: all 0.2s;" onclick="selectContribTech('${targetInputId}', '${t}', '${reloadFuncStr}')">${t}</span>`;
    }).join(" ");
  };
  
  if (jobsListEl) jobsListEl.innerHTML = generateBadges("jobs-tech-input", "reloadJobs");
  if (adzunaListEl) adzunaListEl.innerHTML = generateBadges("adzuna-query-input", "reloadAdzuna");
  
  // Auto-default the input fields on first run / if empty
  const jobsTechInput = document.getElementById("jobs-tech-input");
  if (jobsTechInput && !jobsTechInput.value.trim() && techs.length > 0) {
    jobsTechInput.value = techs[0];
    loadJobs();
  }
  
  const adzunaQueryInput = document.getElementById("adzuna-query-input");
  if (adzunaQueryInput && (adzunaQueryInput.value.trim() === "" || adzunaQueryInput.value.trim() === "developer") && techs.length > 0) {
    adzunaQueryInput.value = techs[0];
    loadAdzuna();
  }
}

function selectContribTech(inputId, tech, reloadFuncStr) {
  const input = document.getElementById(inputId);
  if (input) {
    input.value = tech;
    if (reloadFuncStr === "reloadJobs") {
      reloadJobs();
    } else if (reloadFuncStr === "reloadAdzuna") {
      reloadAdzuna();
    }
  }
}

window.selectContribTech = selectContribTech;


// ─── Load: Workspace (GitHub Pulls) ────────────────────────────────
async function loadWorkspace() {
  const el = document.getElementById("workspace-body");
  const user = document.getElementById("workspace-user-input").value.trim() || "vinayaksonthalia";
 
  startPanelTimeline("workspace-body", [
    "🐙 Fetching active pull requests...",
    "👤 Filtering on user_login context...",
    "📂 Verifying check status and reviews...",
    "✨ Compiling personal contribution stats..."
  ]);
 
  try {
    const res = await fetch(`${API}/workspace?user=${encodeURIComponent(user)}`);
    const json = await res.json();
    const data = json.data || [];
    currentPrsForTips = data;
 
    stopPanelTimeline("workspace-body");
 
    // Extract tech matching the user's contributions
    const prTechs = getTechFromPRs(data);
    updateContributionTechTags(prTechs);

    if (!data.length) {
      el.innerHTML = getEmptyStateHTML("No Workspace Branches", `No pull requests found for developer '${user}'.`);
      return;
    }
 
    el.innerHTML = data
      .map(
        (d) => {
          let stateColor = d.state === 'closed' || d.state === 'merged' ? 'var(--teal)' : 'var(--blue)';
          let statusIcon = d.state === 'closed' || d.state === 'merged' ? '✅' : '⚡';
          
          return `
          <div class="data-row" style="border-left: 3px solid ${stateColor}; padding-left: 10px; margin-bottom: 6px; background: var(--glass);">
            <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
              <a href="${esc(d.html_url)}" target="_blank">${statusIcon} ${esc(d.title)}</a>
              <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'Pull Request', '${esc(d.title)}', '${esc(d.html_url)}', '#${d.number || ''}')">✈️ Send</button>
            </div>
            <div class="row-meta">
              <span>#${d.number || ""}</span>
              <span style="text-transform: uppercase; font-weight:700; color: ${stateColor}; font-size: 10px;">${esc(d.state)}</span>
              <span>🕐 ${timeAgo(d.created_at)}</span>
            </div>
          </div>`;
        }
      )
      .join("");
 
  } catch (err) {
    stopPanelTimeline("workspace-body");
    el.innerHTML = `<div class="error-msg">Failed to sync workspace: ${esc(err.message)}</div>`;
  }
}
 
async function reloadWorkspace() {
  loadWorkspace();
}

// ─── Load: Jobs (Remotive) ─────────────────────────────────────────
async function loadJobs() {
  const el = document.getElementById("jobs-body");
  const category = document.getElementById("jobs-category-input").value.trim() || "Software Development";
  const location = document.getElementById("jobs-location-input")?.value.trim() || "";
  const tech = document.getElementById("jobs-tech-input")?.value.trim() || "";
  const type = document.getElementById("jobs-type-input")?.value || "";

  startPanelTimeline("jobs-body", [
    "💼 Mapping remote career parameters...",
    "🌐 Accessing Remotive API stream...",
    "🏷️ Categorizing tags and coordinates...",
    "🔍 Reindexing developer job listings..."
  ]);

  try {
    let url = `${API}/jobs?category=${encodeURIComponent(category)}`;
    if (location) url += `&location=${encodeURIComponent(location)}`;
    if (tech) url += `&tech=${encodeURIComponent(tech)}`;
    if (type) url += `&job_type=${encodeURIComponent(type)}`;

    const res = await fetch(url);
    const json = await res.json();
    const data = json.data || [];
    remotiveJobsCount = data.length;
    updateJobsStat();

    stopPanelTimeline("jobs-body");

    if (!data.length) {
      el.innerHTML = getEmptyStateHTML("No Jobs Found", `No remote listings found under '${category}'.`);
      return;
    }

    el.innerHTML = data
      .map(
        (d) => {
          // Relevance scoring calculations
          const userTech = ["react", "python", "javascript", "fastapi", "telegram", "adzuna", "hn", "devto", "github", "typescript", "node"];
          let score = 50;
          
          if (d.tags) {
            const tagsList = d.tags.toLowerCase().split(",").map(t => t.trim());
            const matches = tagsList.filter(t => userTech.some(ut => t.includes(ut) || ut.includes(t)));
            score += matches.length * 15;
          }
          
          const loc = (d.candidate_required_location || "").toLowerCase();
          if (loc.includes("worldwide") || loc.includes("anywhere") || loc.includes("remote")) {
            score += 20;
          } else if (loc.includes("india") || loc.includes("apac")) {
            score += 15;
          }
          
          const pubDate = d.publication_date ? new Date(d.publication_date).getTime() : 0;
          if (pubDate) {
            const ageDays = (Date.now() - pubDate) / (1000 * 60 * 60 * 24);
            if (ageDays < 3) score += 15;
            else if (ageDays < 7) score += 10;
            else if (ageDays < 14) score += 5;
          }
          
          score = Math.max(0, Math.min(100, Math.round(score)));
          
          let badgeText = "🎯 Match";
          let badgeColor = "var(--text-secondary)";
          if (score >= 80) {
            badgeText = "🎯 High Match";
            badgeColor = "var(--green)";
          } else if (score >= 60) {
            badgeText = "🎯 Good Match";
            badgeColor = "var(--blue)";
          }
          
          return `
          <div class="data-row">
            <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
              <a href="${esc(d.url)}" target="_blank">${esc(d.title)}</a>
              <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'Remotive Job', '${esc(d.title)}', '${esc(d.url)}', '${esc(d.company_name)}')">✈️ Send</button>
            </div>
            <div class="row-meta">
              <span>🏢 ${esc(d.company_name)}</span>
              <span>📍 ${esc(truncate(d.candidate_required_location, 30))}</span>
              <span>📅 ${timeAgo(d.publication_date)}</span>
              <span class="quality-badge" style="background: var(--glass); color: ${badgeColor}; font-weight: 700; padding: 1px 5px; border-radius: 4px; font-size: 9px; border: 1px solid ${badgeColor}40;">${badgeText} (${score}%)</span>
            </div>
            ${renderTags(d.tags, 6)}
          </div>`;
        }
      )
      .join("");

  } catch (err) {
    stopPanelTimeline("jobs-body");
    el.innerHTML = `<div class="error-msg">Failed to load jobs: ${esc(err.message)}</div>`;
  }
}

function resetJobFilters() {
  const locInput = document.getElementById("jobs-location-input");
  const techInput = document.getElementById("jobs-tech-input");
  const typeInput = document.getElementById("jobs-type-input");
  if (locInput) locInput.value = "";
  if (techInput) techInput.value = "";
  if (typeInput) typeInput.value = "";
  loadJobs();
}

async function reloadJobs() {
  loadJobs();
}

// ─── Load: News (HackerNews) ───────────────────────────────────────
async function loadNews() {
  const el = document.getElementById("news-body");
  const topic = document.getElementById("news-topic-input").value.trim() || "open source contributing";
  const sort = document.getElementById("news-sort-input")?.value || "points";

  startPanelTimeline("news-body", [
    "📰 Accessing Algolia HackerNews indexes...",
    "📈 Syncing trending story metadata...",
    "▲ Compiling upvotes and discussion logs..."
  ]);

  try {
    const res = await fetch(`${API}/news?topic=${encodeURIComponent(topic)}&sort=${encodeURIComponent(sort)}`);
    const json = await res.json();
    loadedNews = json.data || [];

    stopPanelTimeline("news-body");
    renderNewsList();
  } catch (err) {
    stopPanelTimeline("news-body");
    el.innerHTML = `<div class="error-msg">Failed to load news: ${esc(err.message)}</div>`;
  }
}

function renderNewsList() {
  const el = document.getElementById("news-body");
  if (!el) return;
  const sort = document.getElementById("news-sort-input")?.value || "points";

  let data = [...loadedNews];
  if (sort === "points") {
    data.sort((a, b) => (b.points || 0) - (a.points || 0));
  } else if (sort === "date") {
    data.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  }

  if (!data.length) {
    el.innerHTML = getEmptyStateHTML("No Stories Found", "Try altering topic tags.");
    return;
  }

  el.innerHTML = data
    .map(
      (d) => `
    <div class="data-row">
      <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
        <a href="${esc(d.url)}" target="_blank">${esc(d.title)}</a>
        <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'HackerNews Story', '${esc(d.title)}', '${esc(d.url)}', 'author: ${esc(d.author)}')">✈️ Send</button>
      </div>
      <div class="row-meta">
        <span>▲ ${d.points || 0} pts</span>
        <span>💬 ${d.num_comments || 0}</span>
        <span>👤 ${esc(d.author)}</span>
        ${d.created_at ? `<span>🕐 ${timeAgo(d.created_at)}</span>` : ""}
      </div>
    </div>`
    )
    .join("");
}

async function reloadHN() {
  loadNews();
}

// ─── Load: Articles (DEV.to) ───────────────────────────────────────
async function loadArticles() {
  const el = document.getElementById("articles-body");
  const tag = document.getElementById("articles-tag-input").value.trim() || "opensource";
  const sort = document.getElementById("articles-sort-input")?.value || "reactions";

  startPanelTimeline("articles-body", [
    "📝 Connecting to DEV.to content network...",
    "🔖 Fetching tag-specific developer guides...",
    "❤️ Indexing article reaction metrics..."
  ]);

  try {
    const res = await fetch(`${API}/articles?tag=${encodeURIComponent(tag)}&sort=${encodeURIComponent(sort)}`);
    const json = await res.json();
    loadedArticles = json.data || [];

    stopPanelTimeline("articles-body");
    renderArticlesList();
  } catch (err) {
    stopPanelTimeline("articles-body");
    el.innerHTML = `<div class="error-msg">Failed to load articles: ${esc(err.message)}</div>`;
  }
}

function renderArticlesList() {
  const el = document.getElementById("articles-body");
  if (!el) return;
  const sort = document.getElementById("articles-sort-input")?.value || "reactions";

  let data = [...loadedArticles];
  if (sort === "reactions") {
    data.sort((a, b) => (b.positive_reactions_count || 0) - (a.positive_reactions_count || 0));
  } else if (sort === "comments") {
    data.sort((a, b) => (b.comments_count || 0) - (a.comments_count || 0));
  }

  if (!data.length) {
    el.innerHTML = getEmptyStateHTML("No Articles Found", "Try altering search tag.");
    return;
  }

  el.innerHTML = data
    .map(
      (d) => `
    <div class="data-row">
      <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
        <a href="${esc(d.url)}" target="_blank">${esc(d.title)}</a>
        <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'Dev Article', '${esc(d.title)}', '${esc(d.url)}', 'author: ${esc(d.author_username)}')">✈️ Send</button>
      </div>
      <div class="row-meta">
        <span>❤️ ${d.positive_reactions_count || 0}</span>
        <span>💬 ${d.comments_count || 0}</span>
        <span>👤 ${esc(d.author_username)}</span>
        <span>📖 ${d.reading_time_minutes || "?"}m read</span>
      </div>
    </div>`
    )
    .join("");
}

async function reloadDevTo() {
  loadArticles();
}

// ─── Load: Cross-Source Match (GitHub × Remotive JOIN) ─────────────
async function loadMatches() {
  const el = document.getElementById("match-body");
  const owner = document.getElementById("match-owner").value.trim() || "facebook";
  const repo = document.getElementById("match-repo").value.trim() || "react";
  const tech = document.getElementById("match-tech").value.trim() || "react";

  toggleElementLoading("match-btn", true);
  startPanelTimeline("match-body", [
    "📡 Initializing local Coral database workspace...",
    "🐙 Polling live upstream GitHub REST endpoints...",
    "💼 Extracting decoupled career schemas from Remotive API...",
    "🧬 Weaving multi-tenant cross-source tables via SQL JOIN...",
    "⚡ Resolving tags and constraints..."
  ]);

  try {
    const res = await fetch(
      `${API}/match?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}&tech=${encodeURIComponent(tech)}`
    );
    const json = await res.json();
    const data = json.data || [];

    stopPanelTimeline("match-body");

    if (!data.length) {
      el.innerHTML = getEmptyStateHTML("No Cross-Source Matches Found", "No unassigned issues matched tags on the remote jobs database.");
      return;
    }

    el.innerHTML = data
      .map(
        (d) => `
      <div class="match-row">
        <div class="match-side">
          <div class="side-label">📋 Open Issue</div>
          <div class="side-title"><a href="${esc(d.issue_url || d.issue_link)}" target="_blank">${esc(truncate(d.issue || d.issue_to_solve, 60))}</a></div>
        </div>
        <div class="match-arrow">⟷</div>
        <div class="match-side">
          <div class="side-label">💼 Matching Job</div>
          <div class="side-title"><a href="${esc(d.job_url || d.job_link)}" target="_blank">${esc(truncate(d.job || d.matching_job, 60))}</a></div>
          <div class="side-meta">🏢 ${esc(d.company_name)}</div>
        </div>
      </div>`
      )
      .join("");
  } catch (err) {
    stopPanelTimeline("match-body");
    el.innerHTML = `<div class="error-msg">Failed to load matches: ${esc(err.message)}</div>`;
  } finally {
    toggleElementLoading("match-btn", false);
  }
}

// ─── Load: Cross-Source Trending (HN × DEV.to JOIN) ──────────────────
async function loadTrending() {
  const el = document.getElementById("trending-body");
  const topic = document.getElementById("trending-topic").value.trim() || "javascript";

  toggleElementLoading("trending-btn", true);
  startPanelTimeline("trending-body", [
    "📡 Spinning up Coral query loopback...",
    "📰 Querying Algolia HackerNews database...",
    "📝 Correlating tags on DEV.to content network...",
    "🔥 Compiling multi-source trend matrix..."
  ]);

  try {
    const res = await fetch(`${API}/trending?topic=${encodeURIComponent(topic)}`);
    const json = await res.json();
    const data = json.data || [];

    stopPanelTimeline("trending-body");

    if (!data.length) {
      el.innerHTML = getEmptyStateHTML("No Trending Correlates Found", "No overlap found between trending tech news and development manuals.");
      return;
    }

    el.innerHTML = data
      .map(
        (d) => `
      <div class="match-row">
        <div class="match-side">
          <div class="side-label">🔥 HN Trend</div>
          <div class="side-title"><a href="${esc(d.hn_url || d.trending_url)}" target="_blank">${esc(truncate(d.trending || d.trending_topic, 60))}</a></div>
          <div class="side-meta">▲ ${d.points || 0} pts</div>
        </div>
        <div class="match-arrow">⟷</div>
        <div class="match-side">
          <div class="side-label">📝 DEV.to Article</div>
          <div class="side-title"><a href="${esc(d.article_url || d.article_link)}" target="_blank">${esc(truncate(d.article || d.learn_article, 60))}</a></div>
          <div class="side-meta">❤️ ${d.positive_reactions_count || 0} reactions</div>
        </div>
      </div>`
      )
      .join("");
  } catch (err) {
    stopPanelTimeline("trending-body");
    el.innerHTML = `<div class="error-msg">Failed to load trending: ${esc(err.message)}</div>`;
  } finally {
    toggleElementLoading("trending-btn", false);
  }
}

// ─── Render: Dynamic Rich Cards for NL→SQL Results ─────────────────
function renderDynamicCards(records) {
  if (!records || records.length === 0) {
    return getEmptyStateHTML("No Matching Data Nodes Found", "The sources compiled successfully, but no active records exist for this contextual filter string.");
  }

  return `<div class="cards-grid">` + records.map((row) => {
    // 1. Cross-Source Issue × Job
    if (('issue' in row || 'issue_to_solve' in row) && ('job' in row || 'matching_job' in row)) {
      const issue = row.issue || row.issue_to_solve || '';
      const issueUrl = row.issue_url || row.issue_link || '#';
      const job = row.job || row.matching_job || '';
      const jobUrl = row.job_url || row.job_link || '#';
      const company = row.company_name || '';
      return `
        <div class="match-row" style="margin-bottom: 8px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 12px;">
          <div class="match-side">
            <div class="side-label">📋 Open Issue</div>
            <div class="side-title" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
              <a href="${esc(issueUrl)}" target="_blank">${esc(truncate(issue, 45))}</a>
              <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'GitHub Bug', '${esc(issue)}', '${esc(issueUrl)}', '')">✈️ Send</button>
            </div>
          </div>
          <div class="match-arrow">⟷</div>
          <div class="match-side">
            <div class="side-label">💼 Matching Job</div>
            <div class="side-title" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
              <a href="${esc(jobUrl)}" target="_blank">${esc(truncate(job, 45))}</a>
              <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'Job Position', '${esc(job)}', '${esc(jobUrl)}', '${esc(company)}')">✈️ Send</button>
            </div>
            <div class="side-meta">🏢 ${esc(company)}</div>
          </div>
        </div>
      `;
    }

    // 2. Cross-Source HN × DEV.to
    if (('trending' in row || 'trending_topic' in row) && ('article' in row || 'learn_article' in row)) {
      const trending = row.trending || row.trending_topic || '';
      const hnUrl = row.hn_url || row.trending_url || row.article_link || '#';
      const article = row.article || row.learn_article || '';
      const articleUrl = row.article_url || row.article_link || '#';
      const points = row.points || row.score || 0;
      const reactions = row.positive_reactions_count || 0;
      return `
        <div class="match-row" style="margin-bottom: 8px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 12px;">
          <div class="match-side">
            <div class="side-label">🔥 HN Trend</div>
            <div class="side-title" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
              <a href="${esc(hnUrl)}" target="_blank">${esc(truncate(trending, 45))}</a>
              <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'HackerNews Trend', '${esc(trending)}', '${esc(hnUrl)}', '')">✈️ Send</button>
            </div>
            <div class="side-meta">▲ ${points} pts</div>
          </div>
          <div class="match-arrow">⟷</div>
          <div class="match-side">
            <div class="side-label">📝 DEV.to Article</div>
            <div class="side-title" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
              <a href="${esc(articleUrl)}" target="_blank">${esc(truncate(article, 45))}</a>
              <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'Dev Article', '${esc(article)}', '${esc(articleUrl)}', '')">✈️ Send</button>
            </div>
            <div class="side-meta">❤️ ${reactions} reactions</div>
          </div>
        </div>
      `;
    }

    // 3a. Single Remotive Job
    if ('company_name' in row || 'candidate_required_location' in row) {
      const title = row.title || Object.values(row)[0];
      const link = row.url || '#';
      const company = row.company_name || '';
      const location = row.candidate_required_location || '';
      const salary = row.salary || '';
      const tags = row.tags || '';
      return `
        <div class="data-row" style="background: var(--bg-elevated); margin-bottom: 8px; padding: 12px; border-radius: var(--radius-sm); border: 1px solid var(--border); text-align: left;">
          <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
            <a href="${esc(link)}" target="_blank">💼 ${esc(title)}</a>
            <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'Remotive Job', '${esc(title)}', '${esc(link)}', '${esc(company)}')">✈️ Send</button>
          </div>
          <div class="row-meta">
            ${company ? `<span>🏢 ${esc(company)}</span>` : ''}
            ${location ? `<span>📍 ${esc(location)}</span>` : ''}
            ${salary ? `<span>💰 ${esc(salary)}</span>` : ''}
          </div>
          ${renderTags(tags, 4)}
        </div>
      `;
    }

    // 3b. Single Adzuna Job
    if ('company' in row && 'location' in row && ('salary_max' in row || 'redirect_url' in row || 'url' in row)) {
      const title = row.title || Object.values(row)[0];
      const link = row.url || row.redirect_url || '#';
      const company = row.company || '';
      const location = row.location || '';
      const salary = row.salary_max ? `£${row.salary_max}` : '';
      return `
        <div class="data-row" style="background: var(--bg-elevated); margin-bottom: 8px; padding: 12px; border-radius: var(--radius-sm); border: 1px solid var(--border); text-align: left;">
          <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
            <a href="${esc(link)}" target="_blank">💼 ${esc(title)}</a>
            <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'Adzuna Job', '${esc(title)}', '${esc(link)}', '${esc(company)}')">✈️ Send</button>
          </div>
          <div class="row-meta">
            ${company ? `<span>🏢 ${esc(company)}</span>` : ''}
            ${location ? `<span>📍 ${esc(location)}</span>` : ''}
            ${salary ? `<span>💰 ${esc(salary)}</span>` : ''}
          </div>
        </div>
      `;
    }

    // 4. Single GitHub Issue or Pull Request
    if ('html_url' in row && ('user__login' in row || 'user_login' in row || 'number' in row)) {
      const title = row.title || Object.values(row)[0];
      const link = row.html_url || '#';
      const user = row.user__login || row.user_login || '';
      const number = row.number || '';
      const state = row.state || '';
      const comments = row.comments || 0;
      return `
        <div class="data-row" style="background: var(--bg-elevated); margin-bottom: 8px; padding: 12px; border-radius: var(--radius-sm); border: 1px solid var(--border); text-align: left;">
          <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
            <a href="${esc(link)}" target="_blank">📋 ${esc(title)}</a>
            <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'GitHub Record', '${esc(title)}', '${esc(link)}', '#${esc(number)}')">✈️ Send</button>
          </div>
          <div class="row-meta">
            ${user ? `<span>👤 ${esc(user)}</span>` : ''}
            <span>#${esc(number)}</span>
            <span style="color: ${state === 'open' ? 'var(--teal)' : 'var(--pink)'}">${esc(state)}</span>
            <span>💬 ${esc(comments)}</span>
            ${row.quality_score !== undefined ? `<span class="quality-badge" style="background: ${row.quality_score >= 80 ? 'rgba(74, 222, 128, 0.12)' : 'rgba(240, 150, 92, 0.12)'}; color: ${row.quality_score >= 80 ? 'var(--green)' : 'var(--orange)'}; font-weight: 700; padding: 1px 5px; border-radius: 4px; font-size: 9px; border: 1px solid ${row.quality_score >= 80 ? 'var(--green)40' : 'var(--orange)40'}">🎯 ${row.quality_score}% Match</span>` : ''}
          </div>
        </div>
      `;
    }

    // 5. Single HackerNews search
    if ('points' in row && 'author' in row) {
      const title = row.title || Object.values(row)[0];
      const link = row.url || '#';
      const points = row.points || 0;
      const comments = row.num_comments || 0;
      const author = row.author || '';
      return `
        <div class="data-row" style="background: var(--bg-elevated); margin-bottom: 8px; padding: 12px; border-radius: var(--radius-sm); border: 1px solid var(--border); text-align: left;">
          <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
            <a href="${esc(link)}" target="_blank">📰 ${esc(title)}</a>
            <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'HackerNews Story', '${esc(title)}', '${esc(link)}', 'author: ${esc(author)}')">✈️ Send</button>
          </div>
          <div class="row-meta">
            <span>▲ ${esc(points)} pts</span>
            <span>💬 ${esc(comments)}</span>
            <span>👤 ${esc(author)}</span>
          </div>
        </div>
      `;
    }

    // 6. Single DEV.to Article
    if ('positive_reactions_count' in row && 'author_username' in row) {
      const title = row.title || Object.values(row)[0];
      const link = row.url || '#';
      const reactions = row.positive_reactions_count || 0;
      const author = row.author_username || '';
      const readingTime = row.reading_time_minutes || '';
      return `
        <div class="data-row" style="background: var(--bg-elevated); margin-bottom: 8px; padding: 12px; border-radius: var(--radius-sm); border: 1px solid var(--border); text-align: left;">
          <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
            <a href="${esc(link)}" target="_blank">📝 ${esc(title)}</a>
            <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'Dev Article', '${esc(title)}', '${esc(link)}', 'author: ${esc(author)}')">✈️ Send</button>
          </div>
          <div class="row-meta">
            <span>❤️ ${esc(reactions)}</span>
            <span>👤 ${esc(author)}</span>
            ${readingTime ? `<span>📖 ${esc(readingTime)}m read</span>` : ''}
          </div>
        </div>
      `;
    }

    // 7. General Reflective Fallback (Vulnerability mitigation)
    const keys = Object.keys(row);
    if (keys.length === 0) return '';

    const titleKey = keys.find(k => k.toLowerCase().includes('title') || k.toLowerCase().includes('name') || k.toLowerCase().includes('trending') || k.toLowerCase().includes('issue') || k.toLowerCase().includes('job')) || keys[0];
    const linkKey = keys.find(k => k.toLowerCase().includes('url') || k.toLowerCase().includes('link') || k.toLowerCase().includes('html'));

    const title = row[titleKey] || 'Record';
    const link = linkKey ? row[linkKey] : '#';

    const metaParts = keys
      .filter(k => k !== titleKey && k !== linkKey)
      .map(k => `<span><strong>${esc(k)}:</strong> ${esc(truncate(String(row[k]), 40))}</span>`)
      .join(' · ');

    return `
      <div class="data-row" style="background: var(--bg-elevated); margin-bottom: 8px; padding: 12px; border-radius: var(--radius-sm); border: 1px solid var(--border); text-align: left;">
        <div class="row-title" style="display:flex; justify-content:space-between; align-items:center;">
          ${linkKey ? `<a href="${esc(link)}" target="_blank">🔍 ${esc(title)}</a>` : `🔍 ${esc(title)}`}
          <button class="btn btn-sm" style="padding:2px 6px; font-size:10px;" onclick="sendToTelegram(event, 'Query Result', '${esc(title)}', '${esc(link)}', '')">✈️ Send</button>
        </div>
        ${metaParts ? `<div class="row-meta" style="flex-wrap: wrap; gap: 8px; margin-top: 4px;">${metaParts}</div>` : ''}
      </div>
    `;
  }).join("") + `</div>`;
}


// ─── Render: Ask Agent Output with Toggles ───────────────────────────
function renderAskResults() {
  const wrapper = document.getElementById("ask-data-wrapper");
  if (!currentAskResults) return;

  const headerHtml = `
    <div style="padding: 10px; display: flex; justify-content: flex-end; gap: 8px; border-bottom: 1px solid var(--border);">
      <button class="btn btn-sm" onclick="exportToCSV()" style="padding: 4px 10px;">📤 Export CSV</button>
      <button class="btn btn-sm" id="json-toggle-btn" onclick="toggleRawJson()">${showRawJson ? 'Show Cards' : 'Show Raw JSON'}</button>
    </div>
  `;

  if (showRawJson) {
    wrapper.innerHTML = headerHtml + `
      <pre style="padding: 12px; font-family: var(--font-mono); font-size: 11px; color: var(--text-primary); background: transparent; border: none; overflow-x: auto; white-space: pre-wrap; margin: 0; text-align: left;">${esc(JSON.stringify(currentAskResults, null, 2))}</pre>
    `;
  } else {
    wrapper.innerHTML = headerHtml + `
      <div style="padding: 12px; width: 100%;">
        ${renderDynamicCards(currentAskResults)}
      </div>
    `;
  }
}

function toggleRawJson() {
  showRawJson = !showRawJson;
  renderAskResults();
}

// ─── Ask ContriMatch (NL→SQL) ──────────────────────────────────────
async function askAgent() {
  const input = document.getElementById("ask-input");
  const question = input.value.trim();
  if (!question) return;

  const resultDiv = document.getElementById("ask-result");
  const sqlEl = document.getElementById("ask-sql");
  const countEl = document.getElementById("ask-count");
  const timerEl = document.getElementById("ask-timer");
  const explainBtn = document.getElementById("explain-btn");
  const explanationWrapper = document.getElementById("sql-explanation-wrapper");

  resultDiv.classList.add("active");
  sqlEl.textContent = "-- 🤖 Thinking... Converting to Coral SQL...";
  sqlEl.style.color = "";
  countEl.textContent = "…";
  if (timerEl) timerEl.textContent = "in 0.0s";
  if (explainBtn) explainBtn.style.display = "none";
  if (explanationWrapper) explanationWrapper.style.display = "none";
  
  toggleElementLoading("ask-btn", true);
  startPanelTimeline("ask-data-wrapper", [
    "🤖 Parsing user natural language prompt...",
    "🧠 Querying Gemini model for SQL compilation...",
    "🔍 Validating generated Coral SQL query structure...",
    "📡 Launching sub-process loop to local Coral engine...",
    "🧬 Weaving cross-source datasets dynamically..."
  ]);

  let startTime = Date.now();
  let timerInterval = setInterval(() => {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    if (timerEl) timerEl.textContent = `in ${elapsed}s`;
  }, 100);

  try {
    const res = await fetch(`${API}/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, history: askHistory }),
    });
    const json = await res.json();

    stopPanelTimeline("ask-data-wrapper");

    // Show conversational answer if any
    if (json.conversational_answer) {
      sqlEl.textContent = "-- 🤖 Direct response (No database query needed)";
      document.getElementById("ask-data-wrapper").innerHTML = `
        <div style="padding: 16px; line-height: 1.6; color: var(--text-primary); font-size: 14px; background: var(--glass); border-radius: 8px; border: 1px solid var(--border); text-align: left;">
          ${esc(json.conversational_answer).replace(/\n/g, '<br>')}
        </div>
      `;
      countEl.textContent = "0";

      // Save history
      askHistory.push({ question, answer: json.conversational_answer });
      if (askHistory.length > 5) askHistory.shift();
      saveQueryToHistory(question);
      return;
    }

    // Show generated SQL
    if (json.sql) {
      sqlEl.textContent = json.sql;
      if (explainBtn) explainBtn.style.display = "block";
    }

    // Show error if any
    if (json.error) {
      document.getElementById("ask-data-wrapper").innerHTML = `<div class="error-msg">Error: ${esc(json.error)}</div>`;
      countEl.textContent = "error";
      return;
    }

    // Show results
    currentAskResults = json.data || [];
    countEl.textContent = currentAskResults.length;
    renderAskResults();

    // Save history
    if (json.sql) {
      askHistory.push({ question, answer: json.sql });
      if (askHistory.length > 5) askHistory.shift();
      saveQueryToHistory(question);
    }
  } catch (err) {
    stopPanelTimeline("ask-data-wrapper");
    sqlEl.textContent = "-- Failed to reach backend";
    sqlEl.style.color = "var(--pink)";
    document.getElementById("ask-data-wrapper").innerHTML = `<div class="error-msg">Failed to execute: ${esc(err.message)}</div>`;
    countEl.textContent = "error";
  } finally {
    clearInterval(timerInterval);
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
    if (timerEl) timerEl.textContent = `in ${elapsed}s`;
    toggleElementLoading("ask-btn", false);
  }
}

function askPreset(question) {
  document.getElementById("ask-input").value = question;
  askAgent();
}

function saveQueryToHistory(question) {
  let history = JSON.parse(localStorage.getItem("queryHistory")) || [];
  history = history.filter(q => q !== question);
  history.unshift(question);
  if (history.length > 5) {
    history = history.slice(0, 5);
  }
  localStorage.setItem("queryHistory", JSON.stringify(history));
  renderQueryHistory();
}

function renderQueryHistory() {
  const history = JSON.parse(localStorage.getItem("queryHistory")) || [];
  const container = document.getElementById("query-history-list");
  const section = document.getElementById("query-history-section");
  if (!container || !section) return;

  if (history.length === 0) {
    section.style.display = "none";
    return;
  }

  section.style.display = "block";
  container.innerHTML = history.map(q => `
    <button class="preset" style="border-color: rgba(124, 108, 240, 0.3); background: rgba(124, 108, 240, 0.05);" onclick="askPreset('${esc(q)}')">${esc(truncate(q, 35))}</button>
  `).join("");
}

function exportToCSV() {
  if (!currentAskResults || currentAskResults.length === 0) {
    showToast("No data to export", "warning");
    return;
  }
  
  const headers = Object.keys(currentAskResults[0]);
  const csvRows = [];
  csvRows.push(headers.map(header => `"${header.replace(/"/g, '""')}"`).join(","));
  
  for (const row of currentAskResults) {
    const values = headers.map(header => {
      const val = row[header] === null || row[header] === undefined ? "" : String(row[header]);
      return `"${val.replace(/"/g, '""')}"`;
    });
    csvRows.push(values.join(","));
  }
  
  const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", `contrimatch_export_${Date.now()}.csv`);
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  showToast("CSV exported successfully", "success");
}

async function explainSQL() {
  const sql = document.getElementById("ask-sql").textContent;
  if (!sql || sql.startsWith("--")) return;
  
  const wrapper = document.getElementById("sql-explanation-wrapper");
  const content = document.getElementById("sql-explanation-content");
  
  if (wrapper.style.display === "block") {
    wrapper.style.display = "none";
    return;
  }
  
  toggleElementLoading("explain-btn", true);
  content.innerHTML = `<div class="spinner" style="width:12px; height:12px; border-width:2px; display:inline-block; vertical-align:middle; margin-right:4px;"></div> Generating explanation...`;
  wrapper.style.display = "block";
  
  try {
    const res = await fetch(`${API}/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sql })
    });
    const json = await res.json();
    
    let text = esc(json.explanation || "No explanation returned.");
    text = text.replace(/\\\*/g, '*').replace(/\\_/g, '_'); // decode escaped markdown markers safely
    text = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
               .replace(/\*(.*?)\*/g, '<em>$1</em>')
               .replace(/`(.*?)`/g, '<code style="background: var(--bg-hover, rgba(255, 255, 255, 0.05)); padding: 2px 4px; border-radius: 3px; font-family: var(--font-mono);">$1</code>')
               .replace(/\n-\s+(.*?)/g, '<br>• $1')
               .replace(/\n\d+\.\s+(.*?)/g, '<br>$1')
               .replace(/\n/g, '<br>');
    
    content.innerHTML = text;
  } catch (e) {
    content.innerHTML = `<div style="color: var(--pink);">Error: ${esc(e.message)}</div>`;
  } finally {
    toggleElementLoading("explain-btn", false);
  }
}

// ─── Health check ──────────────────────────────────────────────────
async function checkHealth() {
  const el = document.getElementById("stat-api");
  try {
    const res = await fetch(`${API}/health`);
    if (res.ok) {
      el.textContent = "✓";
      el.style.color = "var(--teal)";
    } else {
      el.textContent = "✗";
      el.style.color = "var(--pink)";
    }
  } catch {
    el.textContent = "✗";
    el.style.color = "var(--pink)";
  }
}

// ─── Settings Manager Logic ──────────────────────────────────────────
let settingsPassword = "";

async function openSettings() {
  const modal = document.getElementById("settings-modal");
  modal.classList.add("active");
  
  // Check settings status (if password is set)
  try {
    const res = await fetch(`${API}/settings/status`);
    const json = await res.json();
    
    document.getElementById("settings-setup-step").style.display = "none";
    document.getElementById("settings-unlock-step").style.display = "none";
    document.getElementById("settings-manage-step").style.display = "none";
    
    const disabledStep = document.getElementById("settings-disabled-step");
    if (disabledStep) {
      disabledStep.style.display = "none";
    }
    
    if (json.disabled) {
      if (disabledStep) {
        disabledStep.style.display = "block";
      } else {
        alert("Settings management is disabled in production. Please use the Railway Dashboard to manage environment variables.");
      }
    } else if (json.setup) {
      if (settingsPassword) {
        // Already unlocked in session
        loadManageKeysStep();
      } else {
        document.getElementById("settings-unlock-step").style.display = "block";
        document.getElementById("unlock-password-input").focus();
      }
    } else {
      document.getElementById("settings-setup-step").style.display = "block";
      document.getElementById("setup-password-input").focus();
    }
  } catch (e) {
    alert("Error fetching settings status: " + e.message);
  }
}

function closeSettings() {
  document.getElementById("settings-modal").classList.remove("active");
}

async function setupPassword() {
  const pwd = document.getElementById("setup-password-input").value;
  if (!pwd) {
    alert("Please enter a master password.");
    return;
  }
  try {
    const res = await fetch(`${API}/settings/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pwd })
    });
    if (res.ok) {
      settingsPassword = pwd;
      alert("Master password set successfully! Unlocking key manager...");
      loadManageKeysStep();
    } else {
      const err = await res.json();
      alert("Failed: " + err.detail);
    }
  } catch (e) {
    alert("Error: " + e.message);
  }
}

async function unlockSettings() {
  const pwd = document.getElementById("unlock-password-input").value;
  if (!pwd) {
    alert("Please enter password.");
    return;
  }
  try {
    const res = await fetch(`${API}/settings/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pwd })
    });
    if (res.ok) {
      settingsPassword = pwd;
      document.getElementById("unlock-password-input").value = "";
      loadManageKeysStep();
    } else {
      alert("Wrong password.");
    }
  } catch (e) {
    alert("Error verifying password: " + e.message);
  }
}

async function loadManageKeysStep() {
  document.getElementById("settings-unlock-step").style.display = "none";
  document.getElementById("settings-setup-step").style.display = "none";
  document.getElementById("settings-manage-step").style.display = "block";
  
  // Load current keys
  try {
    const res = await fetch(`${API}/settings/keys/get`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settingsPassword })
    });
    if (res.ok) {
      const json = await res.json();
      const keys = json.keys || {};
      document.getElementById("key-github-input").value = keys.GITHUB_TOKEN || "";
      document.getElementById("key-gemini-input").value = keys.GEMINI_API_KEY || "";
      document.getElementById("key-telegram-input").value = keys.TELEGRAM_BOT_TOKEN || "";
      document.getElementById("key-model-input").value = keys.GEMINI_MODEL || "gemini-3.5-flash";
    } else {
      alert("Failed to load keys. Please verify password.");
    }
  } catch (e) {
    alert("Error loading keys: " + e.message);
  }
}

async function saveKeys() {
  const github = document.getElementById("key-github-input").value;
  const gemini = document.getElementById("key-gemini-input").value;
  const telegram = document.getElementById("key-telegram-input").value;
  const model = document.getElementById("key-model-input").value;
  
  toggleElementLoading("save-keys-btn", true);
  try {
    const res = await fetch(`${API}/settings/keys/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settingsPassword,
        keys: {
          GITHUB_TOKEN: github,
          GEMINI_API_KEY: gemini,
          TELEGRAM_BOT_TOKEN: telegram,
          GEMINI_MODEL: model
        }
      })
    });
    if (res.ok) {
      alert("API keys saved and hot-reloaded! Environment updated successfully.");
      closeSettings();
      // Reload panels to refresh with new credentials
      checkHealth();
      loadIssues();
      loadWorkspace();
      loadJobs();
      loadAdzuna();
    } else {
      const err = await res.json();
      alert("Failed to save keys: " + err.detail);
    }
  } catch (e) {
    alert("Error saving keys: " + e.message);
  } finally {
    toggleElementLoading("save-keys-btn", false);
  }
}

async function changePassword() {
  const newPwd = document.getElementById("change-new-password").value;
  if (!newPwd) {
    alert("Please enter a new password.");
    return;
  }
  try {
    const res = await fetch(`${API}/settings/change_password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        current_password: settingsPassword,
        new_password: newPwd
      })
    });
    if (res.ok) {
      settingsPassword = newPwd;
      document.getElementById("change-new-password").value = "";
      alert("Password changed successfully!");
    } else {
      const err = await res.json();
      alert("Failed to change password: " + err.detail);
    }
  } catch (e) {
    alert("Error changing password: " + e.message);
  }
}

async function forgotPassword(event) {
  event.preventDefault();
  if (!confirm("Initiate settings password recovery? This will reset your password and send a new temporary password directly to your Telegram bot.")) {
    return;
  }
  try {
    const res = await fetch(`${API}/settings/forgot_password`, {
      method: "POST"
    });
    if (res.ok) {
      alert("🔑 Security recovery complete! Check your phone for a new temporary settings password from your Telegram bot.");
      openSettings(); // refresh status
    } else {
      const err = await res.json();
      alert("Recovery failed: " + err.detail);
    }
  } catch (e) {
    alert("Error recovering password: " + e.message);
  }
}

// ─── Live Dynamic Contributions Grid & Org Grouping ──────────────────
let loadedContributions = [];

async function loadContributions() {
  const el = document.getElementById("contributions-wrapper");
  if (!el) return;

  const user = document.getElementById("workspace-user-input")?.value.trim() || "vinayaksonthalia";
  document.getElementById("contribution-user-label").textContent = user;

  el.innerHTML = `<div class="loading"><div class="spinner"></div> Fetching all pull requests by ${esc(user)}…</div>`;

  try {
    const res = await fetch(`${API}/contributions?user=${encodeURIComponent(user)}`);
    const json = await res.json();
    loadedContributions = json.data || [];

    if (!loadedContributions.length) {
      el.innerHTML = getEmptyStateHTML("No Contributions Located", "Verify GitHub PAT permissions and username.");
      return;
    }

    filterContributions();
  } catch (e) {
    el.innerHTML = `<div class="error-msg">Failed to load contributions: ${esc(e.message)}</div>`;
  }
}

function filterContributions() {
  const org = document.getElementById("contrib-org-filter")?.value.trim().toLowerCase() || "";
  const sort = document.getElementById("contrib-sort-filter")?.value || "all";
  
  let data = [...loadedContributions];
  
  if (org) {
    data = data.filter(pr => `${pr.owner}/${pr.repo}`.toLowerCase().includes(org));
  }
  
  if (sort !== "all") {
    data = data.filter(pr => pr.state === sort);
  }
  
  renderContributionsList(data);
}

function renderContributionsList(data) {
  const el = document.getElementById("contributions-wrapper");
  if (!el) return;
  
  let totalMerged = 0;
  let totalOpen = 0;
  let totalClosed = 0;
  data.forEach(pr => {
    if (pr.state === "merged") totalMerged++;
    else if (pr.state === "open") totalOpen++;
    else totalClosed++;
  });

  const statsEl = document.getElementById("contributions-stats");
  if (statsEl) {
    statsEl.innerHTML = `
      <span class="contrib-stat-item merged" style="background: rgba(74, 222, 128, 0.12); color: var(--green); border: 1px solid rgba(74, 222, 128, 0.2); padding: 4px 10px; border-radius: 4px; font-weight: 600;">🟢 ${totalMerged} Merged</span>
      <span class="contrib-stat-item open" style="background: rgba(59, 130, 246, 0.12); color: var(--blue); border: 1px solid rgba(59, 130, 246, 0.2); padding: 4px 10px; border-radius: 4px; font-weight: 600;">🔵 ${totalOpen} Open</span>
      <span class="contrib-stat-item closed" style="background: rgba(244, 63, 94, 0.12); color: var(--pink); border: 1px solid rgba(244, 63, 94, 0.2); padding: 4px 10px; border-radius: 4px; font-weight: 600;">🔴 ${totalClosed} Closed</span>
    `;
  }

  if (!data.length) {
    el.innerHTML = getEmptyStateHTML("No Contributions Match", "Try adjusting your search query or sorting options.");
    return;
  }
  
  const groups = {};
  data.forEach((pr) => {
    const key = `${pr.owner}/${pr.repo}`;
    if (!groups[key]) {
      groups[key] = { owner: pr.owner, repo: pr.repo, open: [], merged: [], closed: [] };
    }
    if (pr.state === "merged") {
      groups[key].merged.push(pr);
    } else if (pr.state === "open") {
      groups[key].open.push(pr);
    } else {
      groups[key].closed.push(pr);
    }
  });

  const sortedKeys = Object.keys(groups).sort((a, b) => {
    const countA = groups[a].open.length + groups[a].merged.length + groups[a].closed.length;
    const countB = groups[b].open.length + groups[b].merged.length + groups[b].closed.length;
    return countB - countA;
  });

  el.innerHTML = sortedKeys.map((key) => {
    const g = groups[key];
    const total = g.open.length + g.merged.length + g.closed.length;
    const id = "org-group-" + key.replace("/", "-");
    
    return `
      <div class="org-group">
        <div class="org-header" onclick="toggleOrgGroup('${id}')">
          <span class="org-name">📂 ${esc(key)}</span>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span class="org-badge">${total} PRs</span>
            <span class="org-arrow" id="${id}-arrow">▶</span>
          </div>
        </div>
        <div class="org-body" id="${id}" style="display: none;">
          ${g.merged.length > 0 ? `
            <div class="pr-subsection">
              <div class="pr-subsection-title">✅ Merged (${g.merged.length})</div>
              <div class="pr-grid">
                ${g.merged.map(pr => `
                  <a href="${esc(pr.html_url)}" target="_blank" class="pr-card pr-merged">
                    <span class="pr-icon">✈️</span>
                    <div class="pr-info">
                      <div class="pr-card-title">${esc(pr.title)}</div>
                      <div class="pr-card-meta">PR #${pr.number} (Merged)</div>
                    </div>
                  </a>
                `).join("")}
              </div>
            </div>
          ` : ""}
          
          ${g.open.length > 0 ? `
            <div class="pr-subsection">
              <div class="pr-subsection-title">⚡ Open (${g.open.length})</div>
              <div class="pr-grid">
                ${g.open.map(pr => `
                  <a href="${esc(pr.html_url)}" target="_blank" class="pr-card pr-open">
                    <span class="pr-icon">🕒</span>
                    <div class="pr-info">
                      <div class="pr-card-title">${esc(pr.title)}</div>
                      <div class="pr-card-meta">PR #${pr.number} (Active)</div>
                    </div>
                  </a>
                `).join("")}
              </div>
            </div>
          ` : ""}
          
          ${g.closed.length > 0 ? `
            <div class="pr-subsection">
              <div class="pr-subsection-title">🛑 Closed/Unmerged (${g.closed.length})</div>
              <div class="pr-grid">
                ${g.closed.map(pr => `
                  <a href="${esc(pr.html_url)}" target="_blank" class="pr-card pr-closed">
                    <span class="pr-icon">🛑</span>
                    <div class="pr-info">
                      <div class="pr-card-title">${esc(pr.title)}</div>
                      <div class="pr-card-meta">PR #${pr.number} (Closed)</div>
                    </div>
                  </a>
                `).join("")}
              </div>
            </div>
          ` : ""}
        </div>
      </div>
    `;
  }).join("");

  if (sortedKeys.length > 0) {
    const firstId = "org-group-" + sortedKeys[0].replace("/", "-");
    toggleOrgGroup(firstId);
  }
}

function toggleOrgGroup(id) {
  const el = document.getElementById(id);
  const arrow = document.getElementById(id + "-arrow");
  if (!el) return;

  const isCollapsed = el.style.display === "none";
  if (isCollapsed) {
    el.style.display = "block";
    if (arrow) arrow.textContent = "▼";
  } else {
    el.style.display = "none";
    if (arrow) arrow.textContent = "▶";
  }
}

// ─── Initialize ────────────────────────────────────────────────────
let currentPrsForTips = [];

// ─── Help Panel & Chat History ──────────────────────────────────────
function toggleHelpPanel() {
  const panel = document.getElementById("help-panel");
  if (!panel) return;
  const isHidden = panel.style.right === "" || panel.style.right === "-400px";
  panel.style.right = isHidden ? "0" : "-400px";
  if (isHidden) {
    renderHelpChat();
  }
}

function renderHelpChat() {
  const container = document.getElementById("help-chat-messages");
  if (!container) return;
  const history = JSON.parse(localStorage.getItem("helpHistory")) || [];
  
  if (history.length === 0) {
    container.innerHTML = `<div style="color: var(--text-secondary); line-height: 1.4;">Welcome to ContriMatch Help! Click any of the Quick Actions presets above or type a custom question below regarding features, jobs, issues, or career tips. You can also paste your resume text here to analyze missing contributions.</div>`;
    return;
  }
  
  container.innerHTML = history.map(chat => `
    <div class="chat-message user" style="margin-bottom: 8px;">
      <div style="font-weight: 700; color: var(--accent-light);">You:</div>
      <div style="margin-top: 2px; line-height: 1.4; white-space: pre-wrap;">${esc(chat.question)}</div>
    </div>
    <div class="chat-message assistant" style="margin-bottom: 12px; border-left: 2px solid var(--teal); padding-left: 8px; margin-top: 4px;">
      <div style="font-weight: 700; color: var(--teal);">ContriMatch Help:</div>
      <div style="margin-top: 2px; line-height: 1.4; white-space: pre-wrap;">${chat.answer}</div>
    </div>
  `).join("");
  
  // Auto scroll to bottom
  container.scrollTop = container.scrollHeight;
}

function saveHelpChat(question, answer) {
  let history = JSON.parse(localStorage.getItem("helpHistory")) || [];
  history.push({ question, answer });
  if (history.length > 10) {
    history = history.slice(history.length - 10);
  }
  localStorage.setItem("helpHistory", JSON.stringify(history));
  renderHelpChat();
}

async function askHelpPreset(presetName) {
  let answer = "";
  if (presetName === "Get Workspace Digest") {
    saveHelpChat(presetName, "🤖 Fetching consolidated summary digest from workspace nodes...");
    try {
      const res = await fetch(`${API}/help`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "Give me a summary of all things", history: [] })
      });
      const json = await res.json();
      answer = json.answer || "Could not retrieve digest.";
    } catch (e) {
      answer = `Error retrieving digest: ${e.message}`;
    }
    // Update the last message in history with the actual answer
    let history = JSON.parse(localStorage.getItem("helpHistory")) || [];
    if (history.length > 0 && history[history.length - 1].question === presetName) {
      history[history.length - 1].answer = answer;
      localStorage.setItem("helpHistory", JSON.stringify(history));
      renderHelpChat();
    }
    return;
  }

  if (presetName === "Forgot Password") {
    answer = "Send any message to your Telegram bot first, then click Settings → Forgot Password. A temp password will arrive on Telegram.";
  } else if (presetName === "Push Digest") {
    answer = "Click Push Digest in the top header. If TELEGRAM_CHAT_ID is set, it works immediately. Otherwise, send any message to the Telegram bot first.";
  } else if (presetName === "Filter jobs") {
    answer = "Use the Location and Tech Stack inputs in the Remote Jobs panel. Type India for India-specific jobs or React for React roles.";
  } else if (presetName === "How to contribute to OSS") {
    answer = "To contribute to OSS, identify unassigned open issues (e.g. from the 'OSS Issues' card), claim them, write code locally using Coral, open a pull request, and get it reviewed by maintainers.";
  } else if (presetName === "Resume Tips") {
    answer = "To get AI-powered Resume Tips: Paste your resume text in the chat input below and click Send. Gemini will automatically analyze it against your active workspace contributions and suggest bullet points!";
  }
  
  saveHelpChat(presetName, answer);
}

async function sendHelpMessage() {
  const input = document.getElementById("help-chat-input");
  if (!input) return;
  const question = input.value.trim();
  if (!question) return;
  
  input.value = "";
  
  // Append user message immediately for responsiveness
  let history = JSON.parse(localStorage.getItem("helpHistory")) || [];
  const container = document.getElementById("help-chat-messages");
  if (container) {
    // Render current history plus the new question
    const tempHistory = [...history, { question, answer: `<div class="spinner" style="width:12px; height:12px; border-width:2px; display:inline-block; vertical-align:middle; margin-right:4px;"></div> Typing...` }];
    container.innerHTML = tempHistory.map(chat => `
      <div class="chat-message user" style="margin-bottom: 8px;">
        <div style="font-weight: 700; color: var(--accent-light);">You:</div>
        <div style="margin-top: 2px; line-height: 1.4; white-space: pre-wrap;">${esc(chat.question)}</div>
      </div>
      <div class="chat-message assistant" style="margin-bottom: 12px; border-left: 2px solid var(--teal); padding-left: 8px; margin-top: 4px;">
        <div style="font-weight: 700; color: var(--teal);">ContriMatch Help:</div>
        <div style="margin-top: 2px; line-height: 1.4;">${chat.answer}</div>
      </div>
    `).join("");
    container.scrollTop = container.scrollHeight;
  }
  
  toggleElementLoading("help-chat-btn", true);
  
  let answer = "";
  try {
    const isResumeQuery = question.toLowerCase().includes("resume") || question.toLowerCase().includes("analyze") || question.length > 150;
    
    if (isResumeQuery) {
      // Auto route to resume tips
      const res = await fetch(`${API}/resume_tips`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prs: currentPrsForTips,
          resume_text: question
        })
      });
      if (res.ok) {
        const json = await res.json();
        const tips = json.tips || [];
        if (tips.length === 0) {
          answer = "Gemini analyzed your text: No missing workspace contributions detected in your resume. It seems fully up to date!";
        } else {
          answer = "Gemini compared your resume with your workspace contributions and recommends adding:<br><br>" + 
                   tips.map(tip => `• ${esc(tip)}`).join("<br><br>");
        }
      } else {
        answer = "I was unable to analyze your resume. Please check your credentials and try again.";
      }
    } else {
      // Send custom question to help assistant
      const res = await fetch(`${API}/help`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history })
      });
      if (res.ok) {
        const json = await res.json();
        answer = esc(json.answer || "No response received.");
      } else {
        answer = "Sorry, I could not reach the Help Assistant API.";
      }
    }
  } catch (e) {
    answer = "Error processing request: " + esc(e.message);
  } finally {
    toggleElementLoading("help-chat-btn", false);
  }
  
  saveHelpChat(question, answer);
}

// ─── Interactive Onboarding Tour Guide Logic ────────────────────────
const tourSteps = [
  {
    selector: "#issues-card",
    title: "Step 1: OSS Issues Tracker",
    description: "Browse live unassigned open bugs and issues from GitHub. You can enter any custom repository in owner/repo format (e.g. <code>facebook/react</code>) and click '+' to filter issues. Click the reload icon (↻) to fetch immediately."
  },
  {
    selector: "#workspace-card",
    title: "Step 2: Developer Workspace Context",
    description: "Sync your personal pull requests and active branches here. Change the username directly in the header (e.g., set to your own GitHub profile name) and press Enter to reload your workspace."
  },
  {
    selector: "#jobs-card",
    title: "Step 3: Remote Job Feed",
    description: "Discover live remote developer opportunities fetched from Remotive. Filter positions by location, tech stack keywords, or job type (Full-time, Contract, etc.). Click 'Reset' to clear active filters."
  },
  {
    selector: "#telegram-chip",
    title: "Step 4: Omnichannel Telegram Bot",
    description: "ContriMatch includes a fully autonomous Telegram agent. Click this chip to launch the bot, where you can chat in natural language to ask questions about your dashboard, jobs, issues, or get summaries."
  },
  {
    selector: "#digest-btn",
    title: "Step 5: Push Digest to Bot",
    description: "Click this button to dynamically compile a multi-source digest (GitHub issues, Remotive openings, HackerNews trends, DEV.to guides) and send it directly to your Telegram bot channel."
  },
  {
    selector: "#settings-btn",
    title: "Step 6: Secure Settings & API Keys",
    description: "Securely store your custom GitHub PAT, Gemini API Key, and Telegram Bot credentials. Set a master settings password to encrypt them locally. If you ever forget your password, retrieve a secure temporary password instantly via your Telegram bot."
  },
  {
    selector: "#match-card",
    title: "Step 7: Cross-Source SQL Match",
    description: "A live multi-source join! Connect GitHub open issues with Remotive jobs by owner, repository, and tech tag (e.g. <code>react</code>) to automatically match OSS contributions to career opportunities."
  },
  {
    selector: "#news-card",
    title: "Step 8: Trending Tech News",
    description: "Monitor developer discussions and announcements. Search HackerNews for specific keywords, sort results locally by points or publication date, and refresh the listing instantly."
  },
  {
    selector: "#articles-card",
    title: "Step 9: DEV.to Articles Feed",
    description: "Browse dev blogs and tutorials from DEV.to. Filter by tag (e.g. <code>opensource</code>), sort them locally by reactions or comments, and learn from other contributors."
  },
  {
    selector: "#adzuna-card",
    title: "Step 10: Global Adzuna Jobs",
    description: "Search millions of global job openings indexed by Adzuna. Filter by custom keyword search queries, location coordinates, or job type to target specific regional markets."
  },
  {
    selector: "#trending-card",
    title: "Step 11: News × Articles Trend Correlate",
    description: "Another powerful join! Run a SQL correlation between HackerNews stories and DEV.to articles on the same topic (e.g. <code>javascript</code>) to link trending stories to matching tutorials."
  },
  {
    selector: "#ask-section",
    title: "Step 12: Ask ContriMatch (AI Agent)",
    description: "Our core AI capability! Type any query in plain English (e.g., 'Find React issues with matching python jobs'). The agent translates it into Coral SQL, queries the database, and displays rich matches."
  },
  {
    selector: "#contributions-card",
    title: "Step 13: My Core Contributions Tracker",
    description: "Track your contributions across organizations. View pull request statuses (Merged, Active, Closed) grouped by repository, filter by name/status, and click reload to see your latest commits."
  }
];

let currentTourStep = -1;

function startTour(isManual = false) {
  // If not manual, check if the user previously selected "Don't show again"
  if (!isManual && localStorage.getItem("contrimatch_tour_done") === "true") {
    return;
  }
  
  // Clear any active highlight classes
  removeTourHighlights();
  
  // Reset checkbox
  const dontShowCheckbox = document.getElementById("tour-dont-show-checkbox");
  if (dontShowCheckbox) {
    dontShowCheckbox.checked = false;
  }
  
  // Add body active class to adjust container stacking context
  document.body.classList.add("tour-active");
  
  // Open layout modal states
  document.getElementById("tour-overlay").classList.add("active");
  const tourDialog = document.getElementById("tour-card");
  if (!tourDialog.open) {
    tourDialog.showModal(); // Puts the card in the browser's top layer — above ALL z-indexes
  }
  
  currentTourStep = 0;
  showTourStep(currentTourStep);
}

function endTour() {
  const dontShowCheckbox = document.getElementById("tour-dont-show-checkbox");
  if (dontShowCheckbox && dontShowCheckbox.checked) {
    localStorage.setItem("contrimatch_tour_done", "true");
  }
  
  // Remove body active class
  document.body.classList.remove("tour-active");
  
  // Close states
  document.getElementById("tour-overlay").classList.remove("active");
  const tourDialog = document.getElementById("tour-card");
  if (tourDialog.open) {
    tourDialog.close();
  }
  
  removeTourHighlights();
  currentTourStep = -1;
}

function removeTourHighlights() {
  document.querySelectorAll(".tour-highlight").forEach(el => {
    el.classList.remove("tour-highlight");
  });
}

function showTourStep(index) {
  removeTourHighlights();
  
  if (index < 0 || index >= tourSteps.length) {
    endTour();
    return;
  }
  
  const step = tourSteps[index];
  const target = document.querySelector(step.selector);
  
  if (target) {
    target.classList.add("tour-highlight");
    // Scroll element smoothly to center view
    target.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  
  // Update step elements in card
  document.getElementById("tour-title").textContent = step.title;
  document.getElementById("tour-description").innerHTML = step.description;
  
  // Update Progress Bar
  const progressPercent = ((index + 1) / tourSteps.length) * 100;
  document.getElementById("tour-progress-fill").style.width = `${progressPercent}%`;
  
  // Toggle visibility of buttons
  const prevBtn = document.getElementById("tour-prev-btn");
  const nextBtn = document.getElementById("tour-next-btn");
  
  if (index === 0) {
    prevBtn.style.display = "none";
  } else {
    prevBtn.style.display = "inline-flex";
  }
  
  if (index === tourSteps.length - 1) {
    nextBtn.textContent = "Finish";
  } else {
    nextBtn.textContent = "Next";
  }
}

function nextTourStep() {
  if (currentTourStep === tourSteps.length - 1) {
    endTour();
  } else {
    currentTourStep++;
    showTourStep(currentTourStep);
  }
}

function prevTourStep() {
  if (currentTourStep > 0) {
    currentTourStep--;
    showTourStep(currentTourStep);
  }
}

// Bind to window to allow inline onclick handlers
window.startTour = startTour;
window.endTour = endTour;
window.nextTourStep = nextTourStep;
window.prevTourStep = prevTourStep;

// Handle Escape key — dialog fires 'cancel' before closing, clean up tour state
document.getElementById("tour-card").addEventListener("cancel", (e) => {
  e.preventDefault(); // Prevent default close so we run our cleanup
  endTour();
});

document.addEventListener("DOMContentLoaded", () => {
  // Apply stored theme if present
  const savedTheme = localStorage.getItem("theme");
  const btn = document.getElementById("theme-btn");
  if (savedTheme === "light") {
    document.body.classList.add("light-theme");
    if (btn) btn.textContent = "🌙 Dark";
  } else {
    if (btn) btn.textContent = "☀️ Light";
  }

  checkHealth();
  renderQueryHistory();
  loadIssues();
  loadWorkspace();
  loadJobs();
  loadAdzuna();
  loadNews();
  loadArticles();
  loadMatches();
  loadTrending();
  loadContributions();
  
  // Auto-launch tour for first-time visitors (check if done flag is not set)
  setTimeout(() => {
    startTour(false);
  }, 1000);
});


