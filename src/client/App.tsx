import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildSpoilerFreeShareCard,
  cellKey,
  dateKeyFromDate,
  generateDailyPuzzle,
  shiftDateKey,
  traceBeams,
  type DailyPuzzle,
  type Dir,
  type MirrorKind,
} from '../shared/engine';
import { synth } from './sound';

interface LeaderboardRow {
  username: string;
  mirrors: number;
  elapsedSec: number;
  par: number;
  usedHint: boolean;
  score: number;
}

interface SubmissionResult {
  score: number;
  streak: number;
  percentile: number;
  totalPlayers: number;
  shareCard: string;
}

const DIR_ROT: Record<Dir, number> = { 0: -90, 1: 0, 2: 90, 3: 180 };

export function App() {
  const todayKey = useMemo(() => dateKeyFromDate(), []);
  const [dateKey, setDateKey] = useState<string>(todayKey);
  const [puzzle, setPuzzle] = useState<DailyPuzzle>(() => generateDailyPuzzle(todayKey));
  const [username, setUsername] = useState<string>('u/prism_architect');
  const [streak, setStreak] = useState<number>(1);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);

  const [mirrors, setMirrors] = useState<Map<string, Exclude<MirrorKind, 'none'>>>(() => new Map());
  const [moves, setMoves] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [usedHint, setUsedHint] = useState<boolean>(false);
  const [hintCell, setHintCell] = useState<string | null>(null);
  const [solvedResult, setSolvedResult] = useState<SubmissionResult | null>(null);
  const [shareNote, setShareNote] = useState<string>('');
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );
  const [muted, setMuted] = useState<boolean>(false);

  const prevLitCountRef = useRef<number>(0);

  // Load daily puzzle + Redis leaderboard from Devvit server (graceful offline fallback)
  useEffect(() => {
    let cancelled = false;
    setMirrors(new Map());
    setMoves(0);
    setElapsedSec(0);
    setUsedHint(false);
    setHintCell(null);
    setSolvedResult(null);
    setShareNote('');
    prevLitCountRef.current = 0;

    const localPuzzle = generateDailyPuzzle(dateKey);
    setPuzzle(localPuzzle);

    fetch(`/api/daily?date=${encodeURIComponent(dateKey)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (data.puzzle) setPuzzle(data.puzzle);
        if (data.username) setUsername(data.username);
        if (typeof data.streak === 'number') setStreak(data.streak);
        if (Array.isArray(data.leaderboard)) setLeaderboard(data.leaderboard);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [dateKey]);

  const trace = useMemo(() => traceBeams(puzzle.grid, mirrors), [puzzle.grid, mirrors]);

  // Live timer stops upon solve
  useEffect(() => {
    if (trace.allLit) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [trace.allLit, dateKey]);

  // Sound feedback & server-authoritative verification when all targets ignite
  useEffect(() => {
    const lit = trace.litTargets.length;
    if (lit > prevLitCountRef.current && !trace.allLit) {
      synth.playCrystalChime(lit - 1);
    }
    prevLitCountRef.current = lit;

    if (trace.allLit && !solvedResult) {
      synth.playSolvedChord();
      const payload = {
        dateKey: puzzle.dateKey,
        mirrors: Array.from(mirrors.entries()).map(([k, kind]) => {
          const [r, c] = k.split(',').map(Number);
          return { r, c, kind };
        }),
        elapsedSec,
        usedHint,
      };
      const localShare = buildSpoilerFreeShareCard({
        puzzle,
        mirrors,
        trace,
        elapsedSec,
        streak,
        usedHint,
        percentile: mirrors.size <= puzzle.par ? 12 : 34,
      });

      fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          if (res?.verified) {
            setStreak(res.streak);
            if (Array.isArray(res.leaderboard)) setLeaderboard(res.leaderboard);
            setSolvedResult({
              score: res.score,
              streak: res.streak,
              percentile: res.percentile,
              totalPlayers: res.totalPlayers,
              shareCard: res.shareCard,
            });
          } else {
            setSolvedResult({
              score: Math.max(100, 1000 - Math.max(0, mirrors.size - puzzle.par) * 150 - elapsedSec),
              streak,
              percentile: mirrors.size <= puzzle.par ? 12 : 35,
              totalPlayers: Math.max(1, leaderboard.length + 1),
              shareCard: localShare,
            });
          }
        })
        .catch(() => {
          setSolvedResult({
            score: Math.max(100, 1000 - Math.max(0, mirrors.size - puzzle.par) * 150 - elapsedSec),
            streak,
            percentile: mirrors.size <= puzzle.par ? 12 : 35,
            totalPlayers: Math.max(1, leaderboard.length + 1),
            shareCard: localShare,
          });
        });
    }
  }, [trace, solvedResult, puzzle, mirrors, elapsedSec, usedHint, streak, leaderboard.length]);

  const cycleCell = (r: number, c: number, reverse = false) => {
    if (puzzle.grid[r][c].kind !== 'empty' || trace.allLit) return;
    const key = cellKey(r, c);
    setMirrors((prev) => {
      const next = new Map(prev);
      const cur: MirrorKind = next.get(key) ?? 'none';
      const order: MirrorKind[] = reverse
        ? ['none', 'backslash', 'slash']
        : ['none', 'slash', 'backslash'];
      const nxt = order[(order.indexOf(cur) + 1) % order.length];
      if (nxt === 'none') next.delete(key);
      else next.set(key, nxt);
      synth.playMirrorClick(nxt);
      return next;
    });
    setMoves((m) => m + 1);
    if (hintCell === key) setHintCell(null);
  };

  const applyHint = () => {
    if (trace.allLit) return;
    for (const sol of puzzle.solution) {
      const k = cellKey(sol.r, sol.c);
      if (mirrors.get(k) !== sol.kind) {
        setMirrors((prev) => {
          const next = new Map(prev);
          next.set(k, sol.kind);
          return next;
        });
        setUsedHint(true);
        setHintCell(k);
        setMoves((m) => m + 1);
        synth.playMirrorClick(sol.kind);
        return;
      }
    }
  };

  const clearBoard = () => {
    if (trace.allLit) return;
    setMirrors(new Map());
    setHintCell(null);
    synth.playMirrorClick('none');
  };

  const toggleTheme = () => {
    const root = document.documentElement;
    root.classList.add('theme-anim');
    setDarkMode((prev) => {
      const next = !prev;
      root.classList.toggle('dark', next);
      try {
        localStorage.setItem('prism-theme', next ? 'dark' : 'light');
      } catch {}
      return next;
    });
    window.setTimeout(() => root.classList.remove('theme-anim'), 400);
  };

  const toggleMute = () => {
    setMuted((prev) => {
      synth.muted = !prev;
      return !prev;
    });
  };

  const handlePostComment = async () => {
    if (!solvedResult) return;
    try {
      await navigator.clipboard?.writeText(solvedResult.shareCard);
    } catch {}
    try {
      const resp = await fetch('/api/share-comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shareCard: solvedResult.shareCard }),
      });
      const data = await resp.json();
      setShareNote(data.note || 'Spoiler-free trace card copied!');
    } catch {
      setShareNote('Spoiler-free result grid copied to clipboard!');
    }
  };

  const mins = Math.floor(elapsedSec / 60);
  const secs = String(elapsedSec % 60).padStart(2, '0');
  const mirrorCount = mirrors.size;

  return (
    <div className="tp-canvas">
      <header className="masthead">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">/</div>
          <div>
            <div className="brand-name">PRISM CIRCUIT</div>
            <div className="kicker">Reddit Daily Optical Bench · {username}</div>
          </div>
        </div>
        <div className="header-actions">
          <button type="button" className="btn-ghost" onClick={toggleMute}>
            {muted ? 'SFX OFF' : 'SFX ON'}
          </button>
          <button type="button" className="btn-ghost" onClick={toggleTheme}>
            {darkMode ? 'LIGHT PAPER' : 'DARKROOM'}
          </button>
        </div>
      </header>

      <main className="page-shell">
        <section className="hero-head">
          <div>
            <div className="kicker">
              {puzzle.dateKey} · {puzzle.difficulty} Bench · 6×6 Optics
            </div>
            <h1 className="hero-title">
              <span className="hero-num">#{puzzle.issueNumber}</span>
              {puzzle.title}
            </h1>
          </div>
          <div className="day-nav" aria-label="Archive navigation">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setDateKey((d) => shiftDateKey(d, -1))}
            >
              ← Prev Day
            </button>
            {dateKey !== todayKey && (
              <button type="button" className="btn-solid" onClick={() => setDateKey(todayKey)}>
                Today
              </button>
            )}
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setDateKey((d) => shiftDateKey(d, 1))}
            >
              Next →
            </button>
          </div>
        </section>

        <section className="telemetry-strip" aria-label="Puzzle status">
          <div className="metric-item">
            <span className="kicker">Mirrors / Par</span>
            <span className={`metric-val ${mirrorCount <= puzzle.par ? 'good' : 'warn'}`}>
              {mirrorCount} / {puzzle.par}
            </span>
          </div>
          <div className="metric-item">
            <span className="kicker">Crystals Lit</span>
            <span className={`metric-val ${trace.allLit ? 'good' : ''}`}>
              {trace.litTargets.length} / {puzzle.targetCount}
            </span>
          </div>
          <div className="metric-item">
            <span className="kicker">Clock</span>
            <span className="metric-val">{mins}:{secs}</span>
          </div>
          <div className="metric-item">
            <span className="kicker">Daily Streak</span>
            <span className="metric-val">{streak}d</span>
          </div>
        </section>

        <section className="workbench">
          <div className="bench-card">
            <div className="board-wrap">
              {/* Real-time SVG optical beam layer */}
              <svg className="beam-svg" viewBox="0 0 600 600" aria-hidden="true">
                {trace.segments.map((seg, i) => {
                  const x1 = seg.fromC * 100 + 50;
                  const y1 = seg.fromR * 100 + 50;
                  const x2 = seg.toC * 100 + 50;
                  const y2 = seg.toR * 100 + 50;
                  return (
                    <g key={i}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="var(--tp-beam-glow)"
                        strokeWidth="12"
                        strokeLinecap="round"
                      />
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="var(--tp-beam)"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Interactive 6x6 drafting bench */}
              <div className="board-grid" role="grid" aria-label="6 by 6 optical bench">
                {puzzle.grid.map((row, r) =>
                  row.map((tile, c) => {
                    const key = cellKey(r, c);
                    const mirror = mirrors.get(key) ?? 'none';
                    const isLitTarget =
                      tile.kind === 'target' && trace.litTargets.includes(tile.id);
                    const isInteractive = tile.kind === 'empty' && !trace.allLit;

                    return (
                      <button
                        key={key}
                        type="button"
                        className={[
                          'cell-btn',
                          tile.kind === 'wall' ? 'cell-wall' : '',
                          tile.kind !== 'empty' ? 'cell-fixed' : '',
                          isInteractive ? 'interactive' : '',
                          hintCell === key ? 'cell-hint-ring' : '',
                        ].join(' ')}
                        onClick={() => cycleCell(r, c, false)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          cycleCell(r, c, true);
                        }}
                        aria-label={
                          tile.kind === 'empty'
                            ? `Row ${r + 1} Col ${c + 1}, ${mirror === 'none' ? 'empty' : mirror + ' mirror'}`
                            : `Row ${r + 1} Col ${c + 1}, ${tile.kind}`
                        }
                      >
                        {tile.kind === 'emitter' && (
                          <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
                            <g transform={`rotate(${DIR_ROT[tile.dir]} 18 18)`}>
                              <rect x="6" y="8" width="18" height="20" rx="3" fill="var(--tp-accent-a)" />
                              <polygon points="24,11 33,18 24,25" fill="var(--tp-beam)" />
                              <circle cx="15" cy="18" r="3" fill="var(--tp-card)" />
                            </g>
                          </svg>
                        )}

                        {tile.kind === 'splitter' && (
                          <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
                            <polygon
                              points="18,4 32,18 18,32 4,18"
                              fill="color-mix(in oklab, var(--tp-accent-a) 18%, var(--tp-card))"
                              stroke="var(--tp-accent-a)"
                              strokeWidth="2"
                            />
                            <circle cx="18" cy="18" r="3.5" fill="var(--tp-accent-a)" />
                          </svg>
                        )}

                        {tile.kind === 'target' && (
                          <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
                            <circle
                              cx="18"
                              cy="18"
                              r="12"
                              fill={isLitTarget ? 'var(--tp-truth)' : 'var(--tp-card)'}
                              stroke={isLitTarget ? 'var(--tp-truth)' : 'var(--tp-ink-2)'}
                              strokeWidth="2"
                            />
                            <circle
                              cx="18"
                              cy="18"
                              r="4.5"
                              fill={isLitTarget ? '#faf8f3' : 'none'}
                              stroke={isLitTarget ? 'none' : 'var(--tp-ink-2)'}
                              strokeWidth="1.5"
                            />
                          </svg>
                        )}

                        {tile.kind === 'empty' && mirror !== 'none' && (
                          <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
                            {mirror === 'slash' ? (
                              <line
                                x1="9"
                                y1="35"
                                x2="35"
                                y2="9"
                                stroke="var(--tp-ink)"
                                strokeWidth="4.5"
                                strokeLinecap="round"
                              />
                            ) : (
                              <line
                                x1="9"
                                y1="9"
                                x2="35"
                                y2="35"
                                stroke="var(--tp-ink)"
                                strokeWidth="4.5"
                                strokeLinecap="round"
                              />
                            )}
                          </svg>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="bench-toolbar">
              <span className="kicker">
                Click tile to cycle <span className="mark-hl">/ → \ → clear</span> · {moves} taps
              </span>
              <div className="header-actions">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={applyHint}
                  disabled={trace.allLit}
                >
                  Hint
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={clearBoard}
                  disabled={trace.allLit || mirrorCount === 0}
                >
                  Clear Bench
                </button>
              </div>
            </div>
          </div>

          <aside className="side-rail">
            <div className="dossier-block">
              <div className="kicker">How To Solve In 60s</div>
              <div className="legend-list">
                <div className="legend-row">
                  <span className="legend-swatch">→</span>
                  <span>Route the beam to ignite every crystal receiver in <strong>{puzzle.par} mirrors</strong> or fewer.</span>
                </div>
                <div className="legend-row">
                  <span className="legend-swatch">◆</span>
                  <span><strong>Dichroic Prism</strong> splits an incoming ray into two 90° perpendicular beams.</span>
                </div>
                <div className="legend-row">
                  <span className="legend-swatch">◎</span>
                  <span><strong>Translucent Crystal</strong> lights up and lets the beam continue straight through.</span>
                </div>
              </div>
            </div>

            <div className="dossier-block">
              <div className="kicker">Today's Subreddit Board</div>
              <table className="lb-table">
                <tbody>
                  {(leaderboard.length > 0 ? leaderboard.slice(0, 6) : [
                    { username: 'u/optics_owl', mirrors: puzzle.par, elapsedSec: 29, par: puzzle.par, usedHint: false, score: 971 },
                    { username: 'u/refract_k', mirrors: puzzle.par, elapsedSec: 44, par: puzzle.par, usedHint: false, score: 956 },
                  ]).map((row, i) => (
                    <tr key={row.username}>
                      <td className="lb-rank">0{i + 1}</td>
                      <td>{row.username}</td>
                      <td style={{ textAlign: 'right' }}>{row.mirrors}m · {row.elapsedSec}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </aside>
        </section>

        {solvedResult && (
          <section className="verdict-card" aria-live="polite">
            <div className="verdict-spectrum" />
            <div className="verdict-inner">
              <div>
                <span className="stamp">
                  {usedHint ? 'ASSISTED CLEAR' : mirrorCount <= puzzle.par ? 'OPTICAL PAR ACHIEVED' : 'BENCH CLEARED'}
                </span>
                <h2 className="verdict-headline">
                  All {puzzle.targetCount} crystals locked in {mirrorCount} mirrors ({mins}:{secs}).
                </h2>
                <p className="verdict-sub">
                  You placed in the <strong>Top {solvedResult.percentile}%</strong> of today&apos;s{' '}
                  {solvedResult.totalPlayers} subreddit solvers · Active streak:{' '}
                  <strong>{solvedResult.streak} day{solvedResult.streak === 1 ? '' : 's'}</strong>.
                </p>
                <div className="verdict-actions">
                  <button
                    type="button"
                    className="btn-verdict-primary"
                    onClick={handlePostComment}
                  >
                    Post Spoiler-Free Grid to Comments
                  </button>
                  <button
                    type="button"
                    className="btn-verdict-ghost"
                    onClick={() => setDateKey((d) => shiftDateKey(d, -1))}
                  >
                    Play Yesterday&apos;s Archive
                  </button>
                </div>
                {shareNote && <div className="toast">{shareNote}</div>}
              </div>
              <div className="verdict-score-box">
                <div className="kicker" style={{ color: 'inherit', opacity: 0.7 }}>
                  SCORE
                </div>
                <div className="verdict-big">{solvedResult.score}</div>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
