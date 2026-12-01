import { describe, expect, it } from 'vitest';
import {
  buildSpoilerFreeShareCard,
  cellKey,
  generateDailyPuzzle,
  shiftDateKey,
  solveOptimalMirrors,
  traceBeams,
  type FixedTile,
  type MirrorKind,
} from '../src/shared/engine';

describe('PRISM CIRCUIT optical engine & 365-day daily generator', () => {
  it('traces reflections, dichroic prism splits, and terminates safely on mirror loops', () => {
    const grid: FixedTile[][] = Array.from({ length: 4 }, () =>
      Array.from({ length: 4 }, (): FixedTile => ({ kind: 'empty' }))
    );
    grid[0][0] = { kind: 'emitter', dir: 1 }; // Right
    grid[0][2] = { kind: 'splitter' };
    grid[2][2] = { kind: 'target', id: 1 };

    const empty = traceBeams(grid, new Map());
    expect(empty.litTargets).toEqual([1]);
    expect(empty.allLit).toBe(true);
    expect(empty.loopDetected).toBe(false);

    // Build a genuine closed optical loop using a splitter + 2 mirrors and verify termination
    const loopGrid: FixedTile[][] = Array.from({ length: 4 }, () =>
      Array.from({ length: 4 }, (): FixedTile => ({ kind: 'empty' }))
    );
    loopGrid[0][0] = { kind: 'emitter', dir: 1 }; // Right -> hits splitter at (0,1)
    loopGrid[0][1] = { kind: 'splitter' };        // Splits Up (OOB) and Down -> (2,1)
    loopGrid[3][3] = { kind: 'target', id: 1 };
    const loopMirrors = new Map<string, Exclude<MirrorKind, 'none'>>([
      ['2,1', 'backslash'], // Down -> Right -> (2,3)
      ['2,3', 'slash'],     // Right -> Up -> (0,3)
      ['0,3', 'backslash'], // Up -> Left -> (0,1) splitter -> splits Up/Down -> re-enters (2,1)!
    ]);
    const loopRes = traceBeams(loopGrid, loopMirrors);
    expect(loopRes.loopDetected).toBe(true);
    expect(loopRes.allLit).toBe(false);
  });

  it('deterministically generates 365 consecutive daily puzzles that are 100% solvable at exact Par', () => {
    const start = '2026-12-01';
    for (let i = 0; i < 365; i++) {
      const dateKey = shiftDateKey(start, i);
      const p1 = generateDailyPuzzle(dateKey);
      const p2 = generateDailyPuzzle(dateKey);

      // Deterministic check
      expect(p1.par).toBe(p2.par);
      expect(p1.solution).toEqual(p2.solution);
      expect(p1.par).toBeGreaterThanOrEqual(1);
      expect(p1.par).toBeLessThanOrEqual(5);
      expect(p1.targetCount).toBeGreaterThanOrEqual(2);

      // Verify solution illuminates all targets
      const solMap = new Map<string, Exclude<MirrorKind, 'none'>>();
      for (const m of p1.solution) {
        solMap.set(cellKey(m.r, m.c), m.kind);
      }
      const res = traceBeams(p1.grid, solMap);
      expect(res.allLit).toBe(true);

      // Verify no zero-mirror trivial solution
      const zeroRes = traceBeams(p1.grid, new Map());
      expect(zeroRes.allLit).toBe(false);
    }
  });

  it('produces spoiler-free Reddit comment cards without leaking slash orientations', () => {
    const puzzle = generateDailyPuzzle('2026-12-02');
    const solMap = new Map<string, Exclude<MirrorKind, 'none'>>();
    for (const m of puzzle.solution) {
      solMap.set(cellKey(m.r, m.c), m.kind);
    }
    const trace = traceBeams(puzzle.grid, solMap);
    const card = buildSpoilerFreeShareCard({
      puzzle,
      mirrors: solMap,
      trace,
      elapsedSec: 42,
      streak: 5,
      usedHint: false,
      percentile: 9,
    });
    expect(card).toContain(`PRISM CIRCUIT #${puzzle.issueNumber}`);
    expect(card).toContain('OPTICAL PAR');
    expect(card).toContain('Top 9%');
    expect(card).toContain('5d streak');
    expect(card).toContain('🟨');
    expect(card).not.toContain('\\');
  });

  it('exact solver beats suboptimal placements', () => {
    const puzzle = generateDailyPuzzle('2026-12-08');
    const exact = solveOptimalMirrors(puzzle.grid, puzzle.par);
    expect(exact).not.toBeNull();
    expect(exact!.length).toBe(puzzle.par);
  });
});
