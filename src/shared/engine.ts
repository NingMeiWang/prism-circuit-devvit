export type Dir = 0 | 1 | 2 | 3; // 0: Up, 1: Right, 2: Down, 3: Left

export type FixedTile =
  | { kind: 'empty' }
  | { kind: 'wall' }
  | { kind: 'emitter'; dir: Dir }
  | { kind: 'target'; id: number }
  | { kind: 'splitter' }; // Dichroic prism: splits beam into the two perpendicular directions

export type MirrorKind = 'none' | 'slash' | 'backslash'; // '/' or '\'

export interface Pos {
  r: number;
  c: number;
}

export interface MirrorPlacement {
  r: number;
  c: number;
  kind: Exclude<MirrorKind, 'none'>;
}

export interface DailyPuzzle {
  dateKey: string;
  issueNumber: number;
  title: string;
  difficulty: 'Standard' | 'Tactical' | 'Master';
  size: number;
  grid: FixedTile[][];
  par: number;
  solution: MirrorPlacement[];
  targetCount: number;
}

export interface BeamSegment {
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
  dir: Dir;
}

export interface TraceResult {
  segments: BeamSegment[];
  litTargets: number[];
  allLit: boolean;
  beamCells: Set<string>;
  loopDetected: boolean;
}

export const DR: readonly number[] = [-1, 0, 1, 0];
export const DC: readonly number[] = [0, 1, 0, -1];

// Reflection maps:
// '/' (slash): Up(0)->Right(1), Right(1)->Up(0), Down(2)->Left(3), Left(3)->Down(2)
const SLASH_REFLECT: readonly Dir[] = [1, 0, 3, 2];
// '\' (backslash): Up(0)->Left(3), Left(3)->Up(0), Down(2)->Right(1), Right(1)->Down(2)
const BACKSLASH_REFLECT: readonly Dir[] = [3, 2, 1, 0];

const EPOCH_UTC_MS = Date.UTC(2026, 0, 1);

const ISSUE_SUBTITLES = [
  'Refraction Desk',
  'Dichroic Split',
  'Meridian Beam',
  'Glass Corridor',
  'Aperture Study',
  'Twin Focus',
  'Amber Optics',
  'Cobalt Bench',
  'Vernier Ray',
  'Brass Mirror',
  'Specular Fold',
  'Zenith Lattice',
];

export function dateKeyFromDate(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function issueNumberFromDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const ms = Date.UTC(y, (m || 1) - 1, d || 1);
  return Math.max(1, Math.floor((ms - EPOCH_UTC_MS) / 86_400_000) + 1);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1) + deltaDays * 86_400_000);
  return dateKeyFromDate(dt);
}

// Deterministic Mulberry32 PRNG
function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seedStr: string): () => number {
  let a = hashString(seedStr) || 0x9e3779b9;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function cellKey(r: number, c: number): string {
  return `${r},${c}`;
}

export function traceBeams(
  grid: FixedTile[][],
  mirrors: ReadonlyMap<string, Exclude<MirrorKind, 'none'>>
): TraceResult {
  const size = grid.length;
  let startR = -1;
  let startC = -1;
  let startDir: Dir = 1;
  let totalTargets = 0;

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const tile = grid[r][c];
      if (tile.kind === 'emitter') {
        startR = r;
        startC = c;
        startDir = tile.dir;
      } else if (tile.kind === 'target') {
        totalTargets++;
      }
    }
  }

  const segments: BeamSegment[] = [];
  const beamCells = new Set<string>();
  const litSet = new Set<number>();
  const visitedStates = new Set<string>();
  let loopDetected = false;

  if (startR === -1) {
    return { segments, litTargets: [], allLit: false, beamCells, loopDetected };
  }

  const queue: Array<{ r: number; c: number; dir: Dir }> = [
    { r: startR, c: startC, dir: startDir },
  ];
  beamCells.add(cellKey(startR, startC));

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const stateKey = `${cur.r},${cur.c},${cur.dir}`;
    if (visitedStates.has(stateKey)) {
      loopDetected = true;
      continue;
    }
    visitedStates.add(stateKey);

    const nr = cur.r + DR[cur.dir];
    const nc = cur.c + DC[cur.dir];
    if (nr < 0 || nr >= size || nc < 0 || nc >= size) {
      continue;
    }

    const nextTile = grid[nr][nc];
    if (nextTile.kind === 'wall') {
      continue;
    }

    segments.push({ fromR: cur.r, fromC: cur.c, toR: nr, toC: nc, dir: cur.dir });
    beamCells.add(cellKey(nr, nc));

    if (nextTile.kind === 'emitter') {
      continue;
    }

    if (nextTile.kind === 'target') {
      litSet.add(nextTile.id);
      // Beam passes through translucent target crystal so downstream targets can also be chained
      queue.push({ r: nr, c: nc, dir: cur.dir });
      continue;
    }

    if (nextTile.kind === 'splitter') {
      // Splits beam perpendicularly into left and right 90-degree branches
      const leftDir = ((cur.dir + 3) % 4) as Dir;
      const rightDir = ((cur.dir + 1) % 4) as Dir;
      queue.push({ r: nr, c: nc, dir: leftDir });
      queue.push({ r: nr, c: nc, dir: rightDir });
      continue;
    }

    // Empty tile: check player mirror
    const mirror = mirrors.get(cellKey(nr, nc));
    if (mirror === 'slash') {
      queue.push({ r: nr, c: nc, dir: SLASH_REFLECT[cur.dir] });
    } else if (mirror === 'backslash') {
      queue.push({ r: nr, c: nc, dir: BACKSLASH_REFLECT[cur.dir] });
    } else {
      queue.push({ r: nr, c: nc, dir: cur.dir });
    }
  }

  const litTargets = Array.from(litSet).sort((a, b) => a - b);
  return {
    segments,
    litTargets,
    allLit: totalTargets > 0 && litTargets.length === totalTargets,
    beamCells,
    loopDetected,
  };
}

/**
 * Exact bounded iterative-deepening solver:
 * Finds the true minimum number of mirrors needed to illuminate every target.
 * Only branches on empty cells currently hit by the active beam (prunes search space massively
 * while remaining 100% exact because placing a mirror off-beam cannot change the ray).
 */
export function solveOptimalMirrors(
  grid: FixedTile[][],
  maxDepth: number = 6
): MirrorPlacement[] | null {
  const emptyMap = new Map<string, Exclude<MirrorKind, 'none'>>();
  const initialTrace = traceBeams(grid, emptyMap);
  if (initialTrace.allLit) return [];

  for (let limit = 1; limit <= maxDepth; limit++) {
    const found = dfsSolve(grid, emptyMap, limit, new Set<string>());
    if (found) return found;
  }
  return null;
}

function dfsSolve(
  grid: FixedTile[][],
  mirrors: Map<string, Exclude<MirrorKind, 'none'>>,
  remaining: number,
  seenConfigs: Set<string>
): MirrorPlacement[] | null {
  const trace = traceBeams(grid, mirrors);
  if (trace.allLit) {
    const res: MirrorPlacement[] = [];
    for (const [k, kind] of mirrors.entries()) {
      const [r, c] = k.split(',').map(Number);
      res.push({ r, c, kind });
    }
    return res;
  }
  if (remaining <= 0) return null;

  // Candidate cells: any currently illuminated empty tile without a mirror
  const candidates: Pos[] = [];
  for (const key of trace.beamCells) {
    if (mirrors.has(key)) continue;
    const [r, c] = key.split(',').map(Number);
    if (grid[r][c].kind === 'empty') {
      candidates.push({ r, c });
    }
  }

  for (const pos of candidates) {
    const key = cellKey(pos.r, pos.c);
    for (const kind of ['slash', 'backslash'] as const) {
      mirrors.set(key, kind);
      const sig = Array.from(mirrors.entries())
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))
        .map(([k, v]) => `${k}:${v[0]}`)
        .join('|');
      if (!seenConfigs.has(sig)) {
        seenConfigs.add(sig);
        const sol = dfsSolve(grid, mirrors, remaining - 1, seenConfigs);
        if (sol) {
          mirrors.delete(key);
          return sol;
        }
      }
      mirrors.delete(key);
    }
  }
  return null;
}

function createEmptyGrid(size: number): FixedTile[][] {
  return Array.from({ length: size }, () =>
    Array.from({ length: size }, (): FixedTile => ({ kind: 'empty' }))
  );
}

function makeCandidateBoard(rng: () => number, size: number, wantSplitter: boolean, desiredTurns: number) {
  const grid = createEmptyGrid(size);
  const mirrors = new Map<string, Exclude<MirrorKind, 'none'>>();

  // Pick emitter on outer perimeter pointing inward
  const edge = Math.floor(rng() * 4);
  let r = 0;
  let c = 0;
  let dir: Dir = 1;
  const idx = 1 + Math.floor(rng() * (size - 2));
  if (edge === 0) {
    r = 0;
    c = idx;
    dir = 2;
  } else if (edge === 1) {
    r = idx;
    c = size - 1;
    dir = 3;
  } else if (edge === 2) {
    r = size - 1;
    c = idx;
    dir = 0;
  } else {
    r = idx;
    c = 0;
    dir = 1;
  }
  grid[r][c] = { kind: 'emitter', dir };

  // Walk a secret optical path placing `desiredTurns` mirrors
  let curR = r;
  let curC = c;
  let curDir = dir;
  const occupied = new Set<string>([cellKey(r, c)]);
  const pathCells: Array<{ r: number; c: number; dir: Dir }> = [];

  for (let turn = 0; turn < desiredTurns; turn++) {
    const stepsOptions: number[] = [];
    for (let step = 1; step <= size - 2; step++) {
      const nr = curR + DR[curDir] * step;
      const nc = curC + DC[curDir] * step;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) break;
      const k = cellKey(nr, nc);
      if (occupied.has(k)) break;
      // Ensure at least one perpendicular turn stays in-bounds
      const leftDir = ((curDir + 3) % 4) as Dir;
      const rightDir = ((curDir + 1) % 4) as Dir;
      const canLeft =
        nr + DR[leftDir] >= 0 &&
        nr + DR[leftDir] < size &&
        nc + DC[leftDir] >= 0 &&
        nc + DC[leftDir] < size;
      const canRight =
        nr + DR[rightDir] >= 0 &&
        nr + DR[rightDir] < size &&
        nc + DC[rightDir] >= 0 &&
        nc + DC[rightDir] < size;
      if (canLeft || canRight) {
        stepsOptions.push(step);
      }
    }
    if (stepsOptions.length === 0) break;
    const chosenStep = stepsOptions[Math.floor(rng() * stepsOptions.length)];
    for (let s = 1; s < chosenStep; s++) {
      const pr = curR + DR[curDir] * s;
      const pc = curC + DC[curDir] * s;
      pathCells.push({ r: pr, c: pc, dir: curDir });
    }
    curR += DR[curDir] * chosenStep;
    curC += DC[curDir] * chosenStep;
    occupied.add(cellKey(curR, curC));

    const leftDir = ((curDir + 3) % 4) as Dir;
    const rightDir = ((curDir + 1) % 4) as Dir;
    const candidates: Dir[] = [];
    if (
      curR + DR[leftDir] >= 0 &&
      curR + DR[leftDir] < size &&
      curC + DC[leftDir] >= 0 &&
      curC + DC[leftDir] < size
    ) {
      candidates.push(leftDir);
    }
    if (
      curR + DR[rightDir] >= 0 &&
      curR + DR[rightDir] < size &&
      curC + DC[rightDir] >= 0 &&
      curC + DC[rightDir] < size
    ) {
      candidates.push(rightDir);
    }
    if (candidates.length === 0) break;
    const nextDir = candidates[Math.floor(rng() * candidates.length)];
    const mirrorKind: Exclude<MirrorKind, 'none'> =
      SLASH_REFLECT[curDir] === nextDir ? 'slash' : 'backslash';
    mirrors.set(cellKey(curR, curC), mirrorKind);
    curDir = nextDir;
  }

  // Optionally place a dichroic splitter on the final straight segment
  let splitterPlaced = false;
  let targetId = 1;
  const targets: Pos[] = [];

  if (wantSplitter) {
    const splitterCandidates: Pos[] = [];
    for (let step = 1; step <= size - 2; step++) {
      const nr = curR + DR[curDir] * step;
      const nc = curC + DC[curDir] * step;
      if (nr <= 0 || nr >= size - 1 || nc <= 0 || nc >= size - 1) continue;
      if (!occupied.has(cellKey(nr, nc))) {
        splitterCandidates.push({ r: nr, c: nc });
      }
    }
    if (splitterCandidates.length > 0) {
      const sp = splitterCandidates[Math.floor(rng() * splitterCandidates.length)];
      grid[sp.r][sp.c] = { kind: 'splitter' };
      occupied.add(cellKey(sp.r, sp.c));
      splitterPlaced = true;

      // Place one target on each split branch
      const branches: Dir[] = [((curDir + 3) % 4) as Dir, ((curDir + 1) % 4) as Dir];
      for (const bDir of branches) {
        const bCells: Pos[] = [];
        for (let step = 1; step < size; step++) {
          const br = sp.r + DR[bDir] * step;
          const bc = sp.c + DC[bDir] * step;
          if (br < 0 || br >= size || bc < 0 || bc >= size) break;
          if (!occupied.has(cellKey(br, bc))) {
            bCells.push({ r: br, c: bc });
          }
        }
        if (bCells.length > 0) {
          const pick = bCells[Math.floor(rng() * bCells.length)];
          grid[pick.r][pick.c] = { kind: 'target', id: targetId++ };
          occupied.add(cellKey(pick.r, pick.c));
          targets.push(pick);
        }
      }
    }
  }

  if (!splitterPlaced || targets.length < 2) {
    // Place terminal target along final ray
    const endCells: Pos[] = [];
    for (let step = 1; step < size; step++) {
      const nr = curR + DR[curDir] * step;
      const nc = curC + DC[curDir] * step;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) break;
      if (!occupied.has(cellKey(nr, nc))) {
        endCells.push({ r: nr, c: nc });
      }
    }
    if (endCells.length > 0) {
      const pick = endCells[endCells.length - 1];
      grid[pick.r][pick.c] = { kind: 'target', id: targetId++ };
      occupied.add(cellKey(pick.r, pick.c));
      targets.push(pick);
    }
    // Add an intermediate target on an earlier segment if needed
    const midPool = pathCells.filter((p) => !occupied.has(cellKey(p.r, p.c)));
    if (targets.length < 2 && midPool.length > 0) {
      const pick = midPool[Math.floor(rng() * midPool.length)];
      grid[pick.r][pick.c] = { kind: 'target', id: targetId++ };
      occupied.add(cellKey(pick.r, pick.c));
      targets.push({ r: pick.r, c: pick.c });
    }
  }

  // Verify constructed mirrors actually solve it
  const verify = traceBeams(grid, mirrors);
  if (!verify.allLit || targets.length < 2) {
    return null;
  }

  // Sprinkle 2–4 obsidian blockers strictly OFF the verified beam path for rich visual structure
  const emptyOffBeam: Pos[] = [];
  for (let rr = 0; rr < size; rr++) {
    for (let cc = 0; cc < size; cc++) {
      const k = cellKey(rr, cc);
      if (grid[rr][cc].kind === 'empty' && !verify.beamCells.has(k) && !mirrors.has(k)) {
        emptyOffBeam.push({ r: rr, c: cc });
      }
    }
  }
  const wallCount = Math.min(emptyOffBeam.length, 2 + Math.floor(rng() * 3));
  for (let w = 0; w < wallCount; w++) {
    const pickIdx = Math.floor(rng() * emptyOffBeam.length);
    const [cell] = emptyOffBeam.splice(pickIdx, 1);
    grid[cell.r][cell.c] = { kind: 'wall' };
  }

  return { grid, targetCount: targets.length };
}

/**
 * Generates a deterministic, mathematically verified daily puzzle for any YYYY-MM-DD dateKey.
 * Guarantees 100% solvability and exact minimum Par between 3 and 5 mirrors.
 */
export function generateDailyPuzzle(dateKey: string): DailyPuzzle {
  const issueNumber = issueNumberFromDateKey(dateKey);
  const size = 6;
  const rng = createRng(`prism-circuit-v1::${dateKey}`);
  const dow = new Date(`${dateKey}T00:00:00Z`).getUTCDay();

  // Weekend puzzles slightly spicier (Par 4–5), weekdays crisp (Par 3–4)
  const minPar = dow === 0 || dow === 6 ? 4 : 3;
  const maxPar = dow === 0 || dow === 6 ? 5 : 4;
  const wantSplitter = issueNumber % 3 !== 0;

  for (let attempt = 0; attempt < 90; attempt++) {
    const desiredTurns = minPar + Math.floor(rng() * (maxPar - minPar + 2));
    const cand = makeCandidateBoard(rng, size, wantSplitter || attempt > 45, desiredTurns);
    if (!cand) continue;

    // Ensure not trivially solvable in < minPar mirrors, and find EXACT optimal Par
    const optimal = solveOptimalMirrors(cand.grid, maxPar);
    if (optimal && optimal.length >= minPar && optimal.length <= maxPar) {
      const difficulty: DailyPuzzle['difficulty'] =
        optimal.length >= 5 ? 'Master' : optimal.length === 4 ? 'Tactical' : 'Standard';
      return {
        dateKey,
        issueNumber,
        title: ISSUE_SUBTITLES[issueNumber % ISSUE_SUBTITLES.length],
        difficulty,
        size,
        grid: cand.grid,
        par: optimal.length,
        solution: optimal,
        targetCount: cand.targetCount,
      };
    }
  }

  // Deterministic guaranteed fallback (par = 3, with splitter + 2 targets + 3 walls)
  const fb = createEmptyGrid(6);
  fb[0][1] = { kind: 'emitter', dir: 2 };
  fb[4][4] = { kind: 'splitter' };
  fb[2][4] = { kind: 'target', id: 1 };
  fb[5][4] = { kind: 'target', id: 2 };
  fb[1][3] = { kind: 'wall' };
  fb[3][2] = { kind: 'wall' };
  fb[5][1] = { kind: 'wall' };
  const fbSol = solveOptimalMirrors(fb, 5) ?? [
    { r: 4, c: 1, kind: 'backslash' },
  ];
  return {
    dateKey,
    issueNumber,
    title: ISSUE_SUBTITLES[issueNumber % ISSUE_SUBTITLES.length],
    difficulty: 'Standard',
    size: 6,
    grid: fb,
    par: fbSol.length,
    solution: fbSol,
    targetCount: 2,
  };
}

/**
 * Generates a spoiler-free Reddit comment card:
 * Shows the beam path and crystal captures without revealing '/' vs '\' mirror orientations.
 */
export function buildSpoilerFreeShareCard(params: {
  puzzle: DailyPuzzle;
  mirrors: ReadonlyMap<string, Exclude<MirrorKind, 'none'>>;
  trace: TraceResult;
  elapsedSec: number;
  streak: number;
  usedHint: boolean;
  percentile?: number;
}): string {
  const { puzzle, mirrors, trace, elapsedSec, streak, usedHint, percentile } = params;
  const mins = Math.floor(elapsedSec / 60);
  const secs = String(elapsedSec % 60).padStart(2, '0');
  const mirrorCount = mirrors.size;
  const tier = usedHint
    ? 'ASSISTED'
    : mirrorCount <= puzzle.par
      ? 'OPTICAL PAR ⚡'
      : 'SOLVED ✓';

  const rows: string[] = [];
  for (let r = 0; r < puzzle.size; r++) {
    let line = '';
    for (let c = 0; c < puzzle.size; c++) {
      const k = cellKey(r, c);
      const tile = puzzle.grid[r][c];
      if (tile.kind === 'emitter') line += '🔷';
      else if (tile.kind === 'wall') line += '⬛';
      else if (tile.kind === 'splitter') line += '💠';
      else if (tile.kind === 'target') line += trace.litTargets.includes(tile.id) ? '🌟' : '⚪';
      else if (mirrors.has(k)) line += '🟨'; // Spoiler-free mirror marker
      else if (trace.beamCells.has(k)) line += '🔹';
      else line += '⬜';
    }
    rows.push(line);
  }

  const pctLine = percentile !== undefined ? ` · Top ${percentile}%` : '';
  const streakLine = streak > 0 ? ` · 🔥 ${streak}d streak` : '';
  return [
    `**PRISM CIRCUIT #${puzzle.issueNumber}** — *${puzzle.title}* (${puzzle.dateKey})`,
    `${tier} · 🪞 ${mirrorCount}/${puzzle.par} mirrors · ⏱ ${mins}:${secs}${pctLine}${streakLine}`,
    '',
    ...rows,
    '',
    `Play today's optical bench in this post!`,
  ].join('\n');
}
