# Devpost Submission Kit — Reddit's Game of the Day Hackathon 2026

> **Contest URL**: https://redditgameofday2026.devpost.com/  
> **Strict Deadline**: **December 8, 2026 at 6:00 PM PST** (= **December 9, 2026 at 10:00 AM Beijing Time**)  
> **Prize Pool**: `$35,000 USD` across 23 cash prizes (`$15,000` Best Daily Game · `$6,000` Best Ported · `10 × $1,000` Honorable Mentions · `6 × $500` Helpers · `5 × $200` Feedback)

---

## 3-Minute Human Submission Checklist

1. **Create a public test subreddit** (e.g. `r/PrismCircuitTest`, must have `< 200 members`).
2. **Upload via Devvit CLI**:
   ```powershell
   cd "C:\Users\Han\Desktop\大模型搞钱搞比赛项目\01_比赛项目\2026_全网赏金猎人_BountyHunter\01_reddit_game_of_the_day_prism_circuit"
   npx devvit login
   npm run build
   npx devvit upload
   npx devvit install r/PrismCircuitTest
   ```
3. **Create the live demo post**: Open `r/PrismCircuitTest`, click the three-dot menu → `Create Today's Prism Circuit Post`, play once, and click `Post Spoiler-Free Grid to Comments` so judges see real comments immediately!
4. **Paste the copy below into Devpost** along with:
   - App link on `developers.reddit.com`
   - Public test subreddit post URL (`https://www.reddit.com/r/PrismCircuitTest/comments/...`)
   - Optional 45-second screen recording of solving today's puzzle + posting the emoji trace comment.

---

## Copy-Paste Devpost Project Description

### Tagline
**PRISM CIRCUIT** — A 60-second daily optical beam-routing puzzle built for Reddit Devvit Web, with exact Par math, Redis streaks, and one-click spoiler-free emoji comment grids.

### Inspiration
The best daily games on Reddit combine three things: rules you understand in 5 seconds, an "aha!" deduction moment under 60 seconds, and a spoiler-free result artifact you immediately want to drop into the comments. We wanted to bring the tactile satisfaction of optical drafting benches and laser-prism puzzles natively inside a Reddit post.

### What It Does
- **Same Daily Bench Worldwide**: Every UTC day (`00:00 UTC`), a Devvit Scheduler task publishes a new interactive optical bench with a unique issue number (`#335`, `#336`, ...) and verified exact Par (3–5 mirrors).
- **Dichroic Prisms & Translucent Crystals**: Route the beam around obsidian walls using `/` and `\` mirrors, split beams 90° through dichroic prisms, and chain through translucent crystals.
- **Anti-Cheat Server Verification + Redis Board**: Completions are re-traced server-side before updating the subreddit leaderboard, daily percentile (`Top X%`), and user streak.
- **One-Click Spoiler-Free Comment Grid**: Players post their optical path card straight into the Reddit thread comments—showing lit crystals, mirrors used, time, and streak without revealing `/` vs `\` mirror angles.

### How We Built It
- **Frontend**: React 19 + TypeScript + Vite (`dist/client`) with custom inline SVG raytracing, zero-dependency Web Audio tactile feedback, and dual Light Archival Paper / Optical Darkroom themes.
- **Optical Engine**: Deterministic seeded generator + exact iterative-deepening solver (`src/shared/engine.ts`), verified by Vitest across 365 consecutive daily puzzles (`100%` solvable, exact minimum Par, zero infinite-loop hangs).
- **Backend**: Devvit Web (`devvit.json`) Express server (`src/server/index.ts`) integrated with Redis leaderboards, user streaks, `reddit.submitComment()`, and automated `0 0 * * *` daily posting.
