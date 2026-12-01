import express from 'express';
import {
  buildSpoilerFreeShareCard,
  dateKeyFromDate,
  generateDailyPuzzle,
  shiftDateKey,
  traceBeams,
  type MirrorKind,
} from '../shared/engine.js';

interface LeaderboardEntry {
  username: string;
  mirrors: number;
  elapsedSec: number;
  par: number;
  usedHint: boolean;
  score: number;
  completedAt: string;
}

interface StoreAdapter {
  getLeaderboard(dateKey: string): Promise<LeaderboardEntry[]>;
  recordCompletion(dateKey: string, entry: LeaderboardEntry): Promise<{
    streak: number;
    percentile: number;
    totalPlayers: number;
    leaderboard: LeaderboardEntry[];
  }>;
  getUserStreak(username: string): Promise<number>;
  getCurrentUsername(): Promise<string>;
  submitRedditComment(body: string): Promise<{ posted: boolean; mode: 'reddit' | 'local'; note: string }>;
  createDailyPost(dateKey: string): Promise<{ postId: string; title: string }>;
}

// In-memory fallback store with realistic initial community completions for local/offline preview
class MemoryStoreAdapter implements StoreAdapter {
  private boards = new Map<string, LeaderboardEntry[]>();
  private streaks = new Map<string, { count: number; lastDate: string }>();

  private seedBoard(dateKey: string): LeaderboardEntry[] {
    if (!this.boards.has(dateKey)) {
      const p = generateDailyPuzzle(dateKey);
      this.boards.set(dateKey, [
        { username: 'u/optics_owl', mirrors: p.par, elapsedSec: 29, par: p.par, usedHint: false, score: 1000 - 29, completedAt: `${dateKey}T02:14:00Z` },
        { username: 'u/refract_k', mirrors: p.par, elapsedSec: 44, par: p.par, usedHint: false, score: 1000 - 44, completedAt: `${dateKey}T05:41:00Z` },
        { username: 'u/brass_lens', mirrors: p.par + 1, elapsedSec: 61, par: p.par, usedHint: false, score: 850 - 61, completedAt: `${dateKey}T08:12:00Z` },
        { username: 'u/snoo_beam', mirrors: p.par + 1, elapsedSec: 95, par: p.par, usedHint: true, score: 700 - 95, completedAt: `${dateKey}T11:03:00Z` },
      ]);
    }
    return this.boards.get(dateKey)!;
  }

  async getLeaderboard(dateKey: string): Promise<LeaderboardEntry[]> {
    return [...this.seedBoard(dateKey)].sort((a, b) => b.score - a.score).slice(0, 12);
  }

  async getUserStreak(username: string): Promise<number> {
    return this.streaks.get(username)?.count ?? 1;
  }

  async recordCompletion(dateKey: string, entry: LeaderboardEntry) {
    const list = this.seedBoard(dateKey);
    const existingIdx = list.findIndex((x) => x.username === entry.username);
    if (existingIdx >= 0) {
      if (entry.score > list[existingIdx].score) list[existingIdx] = entry;
    } else {
      list.push(entry);
    }
    list.sort((a, b) => b.score - a.score);

    const prev = this.streaks.get(entry.username);
    let nextStreak = 1;
    if (prev) {
      if (prev.lastDate === dateKey) nextStreak = prev.count;
      else if (prev.lastDate === shiftDateKey(dateKey, -1)) nextStreak = prev.count + 1;
    }
    this.streaks.set(entry.username, { count: nextStreak, lastDate: dateKey });

    const rank = list.findIndex((x) => x.username === entry.username) + 1;
    const percentile = Math.max(1, Math.round((rank / list.length) * 100));
    return {
      streak: nextStreak,
      percentile,
      totalPlayers: list.length,
      leaderboard: list.slice(0, 12),
    };
  }

  async getCurrentUsername(): Promise<string> {
    return 'u/prism_architect';
  }

  async submitRedditComment(_body: string) {
    return {
      posted: false,
      mode: 'local' as const,
      note: 'Local preview mode: spoiler-free result card copied to clipboard. In Reddit Devvit, this publishes directly as a comment on the daily post.',
    };
  }

  async createDailyPost(dateKey: string) {
    const p = generateDailyPuzzle(dateKey);
    return { postId: `t3_local_${p.issueNumber}`, title: `PRISM CIRCUIT #${p.issueNumber} — ${p.title} (${dateKey})` };
  }
}

async function createStoreAdapter(): Promise<StoreAdapter> {
  try {
    // Dynamic import so local preview works without Devvit runtime bindings
    const devvitMod: any = await import('@devvit/web/server');
    const { redis, reddit, context } = devvitMod;
    if (!redis || !reddit) return new MemoryStoreAdapter();

    return {
      async getCurrentUsername() {
        try {
          const name = await reddit.getCurrentUsername();
          return name ? `u/${name}` : 'u/redditor';
        } catch {
          return 'u/redditor';
        }
      },
      async getUserStreak(username: string) {
        const raw = await redis.get(`prism:streak:${username}`);
        return raw ? Number(JSON.parse(raw).count || 0) : 0;
      },
      async getLeaderboard(dateKey: string) {
        const raw = await redis.get(`prism:lb:${dateKey}`);
        if (!raw) return [];
        const list = JSON.parse(raw) as LeaderboardEntry[];
        return list.sort((a, b) => b.score - a.score).slice(0, 15);
      },
      async recordCompletion(dateKey: string, entry: LeaderboardEntry) {
        const key = `prism:lb:${dateKey}`;
        const raw = await redis.get(key);
        const list: LeaderboardEntry[] = raw ? JSON.parse(raw) : [];
        const idx = list.findIndex((x) => x.username === entry.username);
        if (idx >= 0) {
          if (entry.score > list[idx].score) list[idx] = entry;
        } else {
          list.push(entry);
        }
        list.sort((a, b) => b.score - a.score);
        await redis.set(key, JSON.stringify(list.slice(0, 200)));

        const streakKey = `prism:streak:${entry.username}`;
        const prevRaw = await redis.get(streakKey);
        let nextStreak = 1;
        if (prevRaw) {
          const prev = JSON.parse(prevRaw) as { count: number; lastDate: string };
          if (prev.lastDate === dateKey) nextStreak = prev.count;
          else if (prev.lastDate === shiftDateKey(dateKey, -1)) nextStreak = prev.count + 1;
        }
        await redis.set(streakKey, JSON.stringify({ count: nextStreak, lastDate: dateKey }));

        const rank = Math.max(1, list.findIndex((x) => x.username === entry.username) + 1);
        const percentile = Math.max(1, Math.round((rank / Math.max(1, list.length)) * 100));
        return {
          streak: nextStreak,
          percentile,
          totalPlayers: list.length,
          leaderboard: list.slice(0, 15),
        };
      },
      async submitRedditComment(body: string) {
        const postId = context?.postId;
        if (!postId) {
          return { posted: false, mode: 'local', note: 'No postId in context; card copied.' };
        }
        await reddit.submitComment({ id: postId, text: body });
        return { posted: true, mode: 'reddit', note: 'Posted spoiler-free optical trace to Reddit comments!' };
      },
      async createDailyPost(dateKey: string) {
        const p = generateDailyPuzzle(dateKey);
        const title = `PRISM CIRCUIT #${p.issueNumber} — ${p.title} (${dateKey}) [Par ${p.par}]`;
        const subName = context?.subredditName;
        const post = await reddit.submitCustomPost({
          subredditName: subName,
          title,
        });
        return { postId: post.id, title };
      },
    };
  } catch {
    return new MemoryStoreAdapter();
  }
}

export function createPrismApp(storePromise: Promise<StoreAdapter> = createStoreAdapter()) {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'prism-circuit', today: dateKeyFromDate() });
  });

  app.get('/api/daily', async (req, res) => {
    try {
      const store = await storePromise;
      const requested = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : dateKeyFromDate();
      const puzzle = generateDailyPuzzle(requested);
      const username = await store.getCurrentUsername();
      const [streak, leaderboard] = await Promise.all([
        store.getUserStreak(username),
        store.getLeaderboard(requested),
      ]);
      res.json({
        today: dateKeyFromDate(),
        username,
        streak,
        puzzle,
        leaderboard,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load daily puzzle' });
    }
  });

  app.post('/api/submit', async (req, res) => {
    try {
      const store = await storePromise;
      const { dateKey, mirrors, elapsedSec, usedHint } = req.body ?? {};
      if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        return res.status(400).json({ error: 'Invalid dateKey' });
      }
      const puzzle = generateDailyPuzzle(dateKey);
      const mirrorMap = new Map<string, Exclude<MirrorKind, 'none'>>();
      if (Array.isArray(mirrors)) {
        for (const item of mirrors) {
          if (
            typeof item?.r === 'number' &&
            typeof item?.c === 'number' &&
            (item.kind === 'slash' || item.kind === 'backslash')
          ) {
            mirrorMap.set(`${item.r},${item.c}`, item.kind);
          }
        }
      }

      // Server-authoritative raytrace verification (prevents spoofed leaderboard scores!)
      const trace = traceBeams(puzzle.grid, mirrorMap);
      if (!trace.allLit) {
        return res.status(400).json({ error: 'Solution does not illuminate all target crystals.' });
      }

      const safeSec = Math.max(1, Math.min(3600, Math.round(Number(elapsedSec) || 60)));
      const parPenalty = Math.max(0, mirrorMap.size - puzzle.par) * 150;
      const hintPenalty = usedHint ? 200 : 0;
      const score = Math.max(100, 1000 - parPenalty - hintPenalty - Math.min(300, safeSec));
      const username = await store.getCurrentUsername();

      const stats = await store.recordCompletion(dateKey, {
        username,
        mirrors: mirrorMap.size,
        elapsedSec: safeSec,
        par: puzzle.par,
        usedHint: Boolean(usedHint),
        score,
        completedAt: new Date().toISOString(),
      });

      const shareCard = buildSpoilerFreeShareCard({
        puzzle,
        mirrors: mirrorMap,
        trace,
        elapsedSec: safeSec,
        streak: stats.streak,
        usedHint: Boolean(usedHint),
        percentile: stats.percentile,
      });

      return res.json({
        verified: true,
        score,
        ...stats,
        shareCard,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Submission verification error' });
    }
  });

  app.post('/api/share-comment', async (req, res) => {
    try {
      const store = await storePromise;
      const { shareCard } = req.body ?? {};
      if (typeof shareCard !== 'string' || shareCard.length < 10 || shareCard.length > 2000) {
        return res.status(400).json({ error: 'Invalid shareCard payload' });
      }
      const result = await store.submitRedditComment(shareCard);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not post comment' });
    }
  });

  // Devvit Scheduler endpoint: automatically drops fresh puzzle post at 00:00 UTC daily
  app.post('/internal/scheduler/daily-post', async (_req, res) => {
    try {
      const store = await storePromise;
      const created = await store.createDailyPost(dateKeyFromDate());
      res.json({ status: 'ok', ...created });
    } catch (err: any) {
      res.status(500).json({ status: 'error', message: err?.message });
    }
  });

  app.post('/internal/menu/create-post', async (_req, res) => {
    try {
      const store = await storePromise;
      const created = await store.createDailyPost(dateKeyFromDate());
      res.json({ showToast: `Published ${created.title}`, ...created });
    } catch (err: any) {
      res.status(500).json({ showToast: `Failed: ${err?.message}` });
    }
  });

  return app;
}

// Start Devvit server when executed as bundle entrypoint
if (typeof process !== 'undefined' && process.env.PRISM_LOCAL_PREVIEW !== '1') {
  (async () => {
    try {
      const devvitMod: any = await import('@devvit/web/server');
      const app = createPrismApp();
      const server = devvitMod.createServer(app);
      server.listen(devvitMod.getServerPort());
    } catch {
      // Running outside Devvit runtime (handled by local-preview.ts)
    }
  })();
}
