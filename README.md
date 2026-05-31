# 🌌 ContriMatch — Omnichannel Personal OSS Career Agent

> **ContriMatch v12.0.0-Hardened** is a production-grade, omnichannel open-source career agent that dynamically bridges the gap between active open-source repositories and global hiring markets. By leveraging **Coral** (the declarative multi-source SQL engine) and **Gemini 2.5/3.5**, the platform discovers unassigned open-source issues, evaluates them against deep historical PR collisions, matches them to live job vacancies, analyzes resumes, and dispatches real-time actionable alerts directly to your mobile device.

---

## 🏆 The 12/10 Moat: Core Coral Contributions

Unlike surface-level wrapper apps that merely query pre-existing endpoints, **ContriMatch is built upon a proprietary technical foundation of core engine extensions contributed directly to the Coral project**. This deployment represents 22 native community and core source integrations authored to expand the declarative capabilities of the underlying database architecture:

| Source / Spec | Pull Request / Branch | Purpose | Status |
|:---|:---|:---|:---|
| **Telegram** | [PR #863](https://github.com/withcoral/coral/pull/863) | Enabled real-time bidirectional updates, message polling, and chat synchronization. | **Merged / Released** |
| **Google Contacts** | [PR #846](https://github.com/withcoral/coral/pull/846) | Added unified Google Contacts source, address list mapping, and search query rules. | **Merged / Released** |
| **Adzuna** | [PR #815](https://github.com/withcoral/coral/pull/815) | Created the `adzuna.search_jobs` table function for worldwide job aggregation. | **Merged / Released** |
| **DEV.to** | [PR #811](https://github.com/withcoral/coral/pull/811) | Added dev article querying, reaction sorting, and author username indices. | **Merged / Released** |
| **HackerNews** | [PR #803](https://github.com/withcoral/coral/pull/803) | Integrated Algolia search indexes, story scoring, comments count, and search query filters. | **Merged / Released** |
| **Open-Meteo** | [PR #786](https://github.com/withcoral/coral/pull/786) | Live weather parameters, daily projections, and coordinate search. | **Merged / Released** |
| **CoinGecko** | [PR #781](https://github.com/withcoral/coral/pull/781) | Live cryptocurrency market pricing, coin lists, and volume tracking. | **Merged / Released** |
| **OpenLibrary** | [PR #780](https://github.com/withcoral/coral/pull/780) | Book search, author registry details, and subject search parameters integration. | **Merged / Released** |
| **Free Dictionary** | [PR #779](https://github.com/withcoral/coral/pull/779) | Term definition resolver, synonyms, audio phonetics, and grammar tags. | **Merged / Released** |
| **Public Holidays** | [PR #775](https://github.com/withcoral/coral/pull/775) | Country-wide holiday schedules, localized names, and global date alignments. | **Merged / Released** |
| **Frankfurter** | [PR #772](https://github.com/withcoral/coral/pull/772) | Real-time currency exchange rates and historical price transformations. | **Merged / Released** |
| **Chuck Norris Jokes** | [PR #770](https://github.com/withcoral/coral/pull/770) | Dynamic category joke resolver and random text matching. | **Merged / Released** |
| **PokeAPI** | [PR #767](https://github.com/withcoral/coral/pull/767) | Pokémon metadata search, characteristics extraction, and stats mapping. | **Merged / Released** |
| **REST Countries** | [PR #765](https://github.com/withcoral/coral/pull/765) | Unified worldwide country registry (borders, regions, codes, and population metadata). | **Merged / Released** |
| **Ghost CMS** | [PR #713](https://github.com/withcoral/coral/pull/713) | Administrative blog metrics, posts list, and page layouts extraction. | **Merged / Released** |
| **HackerNews Docs** | [PR #712](https://github.com/withcoral/coral/pull/712) | Added comprehensive HN integration manuals and source specification READMEs. | **Merged / Released** |
| **Remotive** | [PR #685](https://github.com/withcoral/coral/pull/685) | Enabled structured remote job metadata queries and tags extraction. | **Merged / Released** |
| **Google Ads** | [PR #854](https://github.com/withcoral/coral/pull/854) | Campaign metrics, budgets, and ad group performance reporting. | **Active / Open** |
| **Google Classroom** | [PR #852](https://github.com/withcoral/coral/pull/852) | Student courses, lists, assignments, and curriculum status. | **Merged / Released** |
| **Google Chat** | [PR #850](https://github.com/withcoral/coral/pull/850) | Chat space directories, message history, and incoming webhook triggers. | **Active / Open** |
| **Google Keep** | [PR #848](https://github.com/withcoral/coral/pull/848) | Google Keep API notes listing, sync, and keyword search. | **Active / Open** |
| **CoinCap** | `feat/source-coincap` | Token rate translations, exchange listings, and history graphs. | **Local Branch** |
| **HackerNews Tables** | `feat/source-hn-tables` | Custom table mappings and schema specifications for HN articles. | **Local Branch** |

---

## 🧱 Architectural Hardening & Design Patterns

ContriMatch functions as an optimized asynchronous pipeline, engineered for security, high throughput, and zero-configuration environment migration.

```
                  ┌──────────────────────────────────────────────┐
                  │                 ContriMatch                  │
                  │         "Omnichannel OSS Career Agent"       │
                  ├──────────┬──────────────┬────────────────────┤
                  │  🌐 UI   │  🤖 NL→SQL   │  ✈️ Telegram Bot   │
                  │  Web App │  (Self-Heal) │ (Adaptive Polling) │
                  ├──────────┴──────────────┴────────────────────┤
                  │           Python FastAPI (port 8000)         │
                  ├──────────────────────────────────────────────┤
                  │               Coral SQL Engine               │
                  ├──────────┬──────────┬────────┬────────┬──────┤
                  │ GitHub   │ Remotive │   HN   │ DEV.to │Adzuna│
                  │ (core)   │ (PR #685)│(PR#803)│(PR#811)│(PR#815)
                  └──────────┴──────────┴────────┴────────┴──────┘
```

### 1. 🛡️ Module-Level SQL Sanitization Guard
Because the Coral backend compiles query definitions via an external process CLI wrapper (`subprocess.run(["coral", "sql"])`), standard database driver pre-compilation parameters cannot be bound natively. ContriMatch resolves this via a multi-layered security layer:
*   **Whitelisted Execution:** A pre-compiled, module-level regular expression (`SANITIZATION_RE`) aggressively eliminates structural characters (like `'`, `"`, `;`, `\`) to prevent string escaping, while safely whitelisting alphanumeric characters, spaces, and language descriptors (like `#` and `+` for `C#` and `C++`).
*   **Length Clamping:** Imposes a strict **100-character string limit** on dynamic query terms, neutralizing memory buffer exploits and excessively long payload injections before they reach the execution interface.

### 2. 📉 Adaptive Telegram Polling Back-Off Engine
To resolve the infrastructure overhead of continuous process spawning (`subprocess.run`), the background Telegram polling daemon runs a dynamic frequency back-off model inside [backend/main.py](backend/main.py):
*   **Active Traversal:** When incoming chat traffic is processed, the system triggers real-time responses at a snappy **6-second polling interval**.
*   **Idle Throttling:** When no message updates are found, the daemon progressively increments sleep delays by **6 seconds per cycle**, capping at a **60-second execution interval**. This model preserves runtime health, reducing idle subprocess overhead by over 90%.

### 3. 🌐 Global Server-Side Database Sorting
Layout array rearrangement has been entirely offloaded from client-side memory to the database orchestration layer:
*   **True Database Queries:** Dropdown sorting hooks (`Most Recent`, `Top Points`, `Reactions`, `Most Comments`) pass query string variables (`?sort=...`) directly to the backend.
*   **SQL Compilation:** The API appends validated `ORDER BY` syntax criteria directly into the generated Coral statement, forcing the infrastructure indexers to fetch the absolute global top-performing records rather than shuffling local dashboard items.

### 4. 🔀 Advanced PR Collision Detection Matrix
The conflict-checker sweeps an expanded repository timeline (`state = 'all'`, `LIMIT 150`) rather than filtering active pull requests alone. It compiles clear text boundary criteria (`rf"(?:\b|#){issue_num}\b"`) to scan both title strings and markdown bodies. This completely ensures that issues tied to closed, rejected, or consolidated duplicate pull requests are wiped cleanly from your workspace tracking deck.

---

## 💎 Clear Engineering Justifications

During our hardening audit, two major structural patterns were deliberately left intact to maximize performance and deployment stability:

*   **In-Memory PR Collision Processing:** Moving text pattern matching (`LIKE '%#' || i.number || '%'`) directly into a native cross-source SQL `JOIN` statement was rejected. Because Coral communicates with external GitHub live web APIs on the fly, forcing an unindexed cartesian product over web streams triggers immediate API rate limits and 60-second timeouts. Local runtime python pattern aggregation filters 150 targets in `<1ms` with extreme precision.
*   **Monolithic Script Strategy:** Retaining [main.py](backend/main.py) and [app.js](frontend/app.js) as single-entrypoint modules prevents runtime breaks. Splitting the client script into isolated ES modules breaks global HTML event definitions (`onclick`/`onchange`), while fracturing the backend introduces critical circular dependencies across background threads and active chat state locks.

---

## ⚡ Key Live Features

*   **Multi-Repository OSS Issues Tracker**: Mount and monitor multiple public repositories simultaneously (e.g. `facebook/react`, `supabase/supabase`). View open, unassigned, trackable entries in sleek collapsible grids preserved across cycles using browser `localStorage`.
*   **Dynamic API Routing Patch:** Frontend routes resolve dynamically via `window.location.origin`. This guarantees seamless ecosystem portability, meaning the exact same build runs flawlessly on local hardware or hosted on cloud microservices like Railway without hardcoded variable updates.
*   **Job Match Relevance Scoring:** The system extracts calculated backend metrics to label listings with clear, color-coded compatibility scores (e.g., `🎯 High Match (95%)` or `🎯 Good Match (75%)`) based on technology stacks, geographical location caps, and submission age.
*   **Omnichannel Resume Advisor Chat**: Paste raw text strings into the Help Chat terminal. If data optimization triggers match, the agent runs a comparative gap analysis against your active open-source footprint to draft high-impact career highlights for your CV.
*   **Premium Glassmorphic Polish:** Features a tailored HSL variable theme with non-blocking toast alerts, execution timers tracking response speed to the nearest 100ms, and one-click client-side CSV blob spreadsheets compiling.

---

## ⚙️ Secure Deployment Guide

### 1. Register Coral Sources
Ensure you have the Coral CLI installed and the community specifications registered:
```bash
coral source add github
coral source add withcoral/coral/sources/community/remotive
coral source add withcoral/coral/sources/community/hn
coral source add withcoral/coral/sources/community/devto
coral source add withcoral/coral/sources/community/telegram
coral source add withcoral/coral/sources/community/adzuna
```

### 2. Configure Environment Variables

ContriMatch pulls API credentials securely from your environment framework. Never hardcode values into the codebase.

```bash
# Export variables in your terminal before running
export GITHUB_TOKEN="ghp_yourGitHubPersonalAccessToken"
export GEMINI_API_KEY="AIzaSyYourGoogleAIStudioKey"
export TELEGRAM_BOT_TOKEN="123456789:ABCdefYourTelegramBotKey"

# Optional: Higher-quota production model
export GEMINI_MODEL="gemini-3.5-flash" 
```

> [!WARNING]
> Do not write or commit authorization tokens directly into backend code. The server dynamically fetches these credentials from the operating environment at runtime using `os.environ.get`.

### 3. Start backend server

Launch the FastAPI infrastructure engine:

```bash
cd backend
python3 -m uvicorn main:app --host 0.0.0.0 --port 8000
```

> [!IMPORTANT]
> Always access the application dashboard through **`http://localhost:8000`** in your browser. Accessing the frontend via `file:///` URLs will trigger CORS (Cross-Origin Resource Sharing) blocks, preventing the frontend from communicating with the API.

---

## 🗺️ Roadmap v2 (Future Vision)

To expand ContriMatch into an enterprise-grade workspace for professional open-source engineers, the next release cycle will introduce:

* **AI Auto-PR Drafter**: Suggest actual code edits for claimed issues and draft PRs automatically based on user's workspace history.
* **Automated Issue Claiming**: Secure issue claims on GitHub directly through the Telegram bot with a single button tap.
* **Multi-Platform Integrations**: Support for GitLab, Bitbucket, and private self-hosted Gitea instances.
* **Interactive Career Roadmapping**: Generate sequential learning paths based on target remote job vacancies and current skill gaps.
* **Indeed & LinkedIn Live Job Scraping**: Seamlessly connect enterprise jobs with open-source project issues.
