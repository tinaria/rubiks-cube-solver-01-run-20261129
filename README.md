[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/tinaria/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/tinaria/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

# Rubik's Cube solver — make.fun bounty entry (v3, multi-axis)

A 3×3×3 Rubik's Cube solver in a single `main.ts` (Node 22, stdlib only,
no dependencies, no network, fully deterministic). It implements Kociemba's
two-phase algorithm from scratch: cubie model, orientation/permutation
coordinates, move tables and pruning tables built at runtime, IDA* search
in both phases, with a fixed node budget per cube (never the wall clock).
v3 adds a multi-axis wrapper: each cube is solved in three orientations
(identity UD, F→U, R→U), keeping the shortest solution that replay-verifies
on the original cube. (Solving the inverse cube per axis was verified
during development but is disabled in this build for wall margin.)

## How it works

- **Model**: cubie state (corner/edge permutation + orientation). All move
  tables are derived at startup from 3D facelet geometry, not copied.
  Every table is verified against the standard Kociemba quarter-turn
  tables; every move table is checked to be a valid permutation.
- **Phase 1** (to the subgroup `<U, D, R2, F2, L2, B2>`): IDA* over the
  twist/flip/slice coordinates, guided by *combined* pruning tables
  (`slice+twist` 2187×495 and `slice+flip` 2048×495) built by BFS at
  startup. The combined heuristic cuts the phase-1 search ~500× versus
  separate per-coordinate tables.
- **Phase 2** (inside the subgroup): IDA* over corner/edge/slice
  permutation with the G1 move set, guided by pruning tables built by BFS
  at startup: single-coordinate cperm (40320), eperm (40320), sperm (24),
  plus the *combined* `slice+cperm` 24×40320 and `slice+eperm` 24×40320.
  The combined heuristic is what fixes the weak phase-2 lower bound of
  the previous version. (A corner U-side projection, 24×70×2, was tried
  and dropped: it is a non-closed projection with no valid incremental
  move table, and its correct depth never exceeds the cperm depth.)
- **Multi-axis**: the cube is rotated to two further axes (old F face
  becomes U, old R face becomes U) by a facelet permutation plus a color
  relabel, solved there, and the moves are mapped back through the
  inverse rotation. Solving the inverse cube the same way per axis
  (6 draws total) was verified during development but is disabled in this
  build for wall margin, so this build uses 3 draws per cube.
  Every candidate is replay-verified on the original cube; only
  candidates that reach solved count.
- **Strategy**: stage 1 collects up to 300 phase-1 solutions (d1 ≤ 12),
  sorted by (d1 + phase-2 lower bound) and each tried in phase 2 in
  that order; stage 2 collects d1 = 13 solutions while the best total
  is above 19 and node budget remains. A bounded fallback always returns
  a valid solution, so all 10 cubes are answered.
- **Verification**: every solution is replayed on the cube and checked
  solved before it is written.

## Run

```sh
MAKEFUN_INPUT_DIR=<input> MAKEFUN_OUTPUT_DIR=<output> node main.ts
```

Reads `<input>/i001..i010/cube.txt` (54-letter Kociemba facelet strings)
and writes `<output>/<id>/solution.txt` (space-separated half-turn-metric
moves). Two runs produce byte-identical output.

## Measured on the practice set (2026-12-02, v3)

| | this entry (v3) | v2 (submitted) | house baseline two-phase 1.0.0 |
|---|---|---|---|
| score | **645,426** | 625,807 | 564,967 |
| moves (i001–i010) | 16, 21, 21, 21, 19, 20, 20, 19, 21, 21 (avg 19.9) | 16, 21, 22, 21, 20, 20, 22, 19, 22, 21 (avg 20.4) | 21, 22, 22, 22, 22, 22, 22, 22, 22, 21 (avg 21.8) |
| wall time (10 cubes) | ~17.5 s (grade-local, slowest of 2 runs; inside a third of the 60 s budget) | ~5 s | ~4 s |
| answered | 10/10 | 10/10 | 10/10 |

5 of 10 cubes improve via a rotated orientation (i002, i003, i005, i007,
i009). The inverse stretch would improve 1 more (i005 19 → 18) but is
disabled in this build for wall margin. All 10
multi-axis solutions replay-verify on the original cubes.

Determinism verified: two runs on the practice set are byte-identical
(grade-local L1 regrade reproduced byte for byte).
Repo size ~209 KB (limit 1 MiB); code size 33,395 bytes over 4 files.
