# PRISM CIRCUIT — Daily Optical Logic Bench for Reddit Devvit Web

> **Built for Reddit's Game of the Day Hackathon 2026** (`$35,000 USD` prize pool, 23 cash awards)

**PRISM CIRCUIT** is a bite-sized 60-second daily optical deduction game designed natively for **Reddit Devvit Web** (`devvit.json`). Every day at `00:00 UTC`, every Redditor receives the exact same deterministic, mathematically verified 6×6 optical drafting board with a strict **Par** mirror budget.

---

## Core Gameplay & Daily Retention Loop

1. **Tap any empty drafting tile** to cycle `/` → `\` → `empty` (right-click reverses).
2. **Route the optical beam** from the Cobalt Emitter (`→`) through **Dichroic Prisms** (`◆`, which split incoming beams 90° left and right) to illuminate every translucent **Target Crystal** (`◎`).
3. **Beat Today's Exact Par**: Every single puzzle for 365+ consecutive days is generated deterministically from the UTC date and solved by our built-in **Exact Iterative-Deepening Optical Solver** (`src/shared/engine.ts`) to guarantee 100% solvability, zero trivial solutions, and an exact minimum Par (3–5 mirrors).
4. **Native Reddit Social Loop**:
   - **Server-Authoritative Redis Verification** (`POST /api/submit`): Re-traces the submitted mirror placement on the Devvit server before writing scores to Redis so leaderboards cannot be spoofed.
   - **Subreddit Daily Leaderboard & Percentile**: Instantly see `Top X% of today's solvers` and live daily streak (`🔥 Nd streak`).
   - **One-Click Spoiler-Free Comment Card**: Posts a clean emoji optical trace grid directly to the daily Reddit post comments via `reddit.submitComment()` — hiding mirror orientations (`/` vs `\`) so players compare efficiency without spoiling the board!
   - **Automated Daily Post Scheduler**: Configured in `devvit.json` (`scheduler.tasks.daily-prism-post`, cron `0 0 * * *`) plus a Moderator menu action (`Create Today's Prism Circuit Post`).

---

## Quickstart (Local Preview, Tests & 1-Command Reddit Deploy)

### 1. Install, Run 365-Day Verification Tests & Build
```bash
npm install
npm test
npm run typecheck
npm run build
```

### 2. Run Standalone Local Preview (Zero Reddit Auth Needed)
```bash
npm run preview:local
```
Open `http://localhost:3381` to play, switch archive days, test Light Paper / Optical Darkroom themes, solve with Hint or manually, and inspect the spoiler-free comment card.

### 3. Deploy Live to Reddit (Devvit Web)
```bash
npm install -g devvit
devvit login
npm run build
devvit upload
devvit install r/<your-test-subreddit>
```
Then open your test subreddit (`< 200 members`), click the subreddit menu → **Create Today's Prism Circuit Post**, and share the live post URL on Devpost!
