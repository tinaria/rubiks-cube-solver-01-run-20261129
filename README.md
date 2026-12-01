[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/tinaria/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/tinaria/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

# Rubik's Cube solver — make.fun bounty entry

A 3×3×3 Rubik's Cube solver in a single `main.ts` (Node 22, stdlib only,
no dependencies, no network, fully deterministic). It implements Kociemba's
two-phase algorithm from scratch: cubie model, orientation/permutation
coordinates, move tables and pruning tables built at runtime, IDA* search
in both phases, with a fixed node budget per cube (never the wall clock).

## How it works

- **Model**: cubie state (corner/edge permutation + orientation). Move
  tables are computed from the published facelet layout, not copied.
- **Phase 1** (to the subgroup `<U, D, R2, F2, L2, B2>`): IDA* over the
  twist/flip/slice coordinates, guided by *combined* pruning tables
  (`slice+twist` 2187×495 and `slice+flip` 2048×495) built by BFS at
  startup. The combined heuristic cuts the phase-1 search ~500× versus
  separate per-coordinate tables.
- **Phase 2** (inside the subgroup): IDA* over corner/edge/slice
  permutation with the G1 move set, guided by *combined* pruning tables
  (`slice+cperm` 24×40320, `slice+eperm` 24×40320,
  `sliceURtoDFParity` and `sliceURFtoDLFParity` 24×70×2) built by BFS at
  startup, plus the single-coordinate cperm/eperm/sperm tables. The
  combined heuristic is what fixes the weak phase-2 lower bound of the
  previous version.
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

## Measured on the practice set (2026-12-01, v2)

| | this entry (v2) | v1 (submitted) | house baseline two-phase 1.0.0 |
|---|---|---|---|
| score | **625,807** | 599,427 | 564,967 |
| moves (i001–i010) | 16, 21, 22, 21, 20, 20, 22, 19, 22, 21 (avg 20.4) | 16, 22, 24, 22, 20, 22, 23, 20, 22, 21 (avg 21.2) | 21, 22, 22, 22, 22, 22, 22, 22, 22, 21 (avg 21.8) |
| wall time (10 cubes) | ~5 s (grade-local, slowest of 2 runs) | ~10 s | ~4 s |
| answered | 10/10 | 10/10 | 10/10 |

Determinism verified: two runs on the practice set are byte-identical
(grade-local L1 regrade reproduced byte for byte).
Repo size ~147 KB (limit 1 MiB).
