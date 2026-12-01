# Rubik's Cube Solver — make.fun bounty entry

**Bounty:** "Build the best Rubik's Cube solver, 29 November 2026"
(`rubiks-cube-solver-01-run-20261129`, $175, ends Wed 2 Dec 2026 12:00 UTC / 19:00 WIB)
**Entry account:** make.fun display name "Buat Muse", handle **@buat-muse-2**
**GitHub owner for submission:** `buatmuse149-creator`
(see "Submission" below — this repository is build-only; nothing has been
submitted, and no wallet is linked to the make.fun account yet, per the
user's instruction to link a wallet only if they win.)

## What it is

One program, `main.ts` at the repository root, run by Node 22 as
`node main.ts` (the grader mounts the repo at `/bot`, so this is
`node /bot/main.ts`).
It reads a set of scrambled 3×3×3 cubes (54-letter facelet strings,
Kociemba order, faces U,R,F,D,L,B) and writes a move string that solves
each cube, as short as possible in half-turn metric
(U, U2, U′ each count as one move).

Method: **Kociemba two-phase**, implemented from scratch in plain
JavaScript (in a `.ts` file with no TypeScript-only syntax, so Node 22's
type stripping runs it unchanged). No dependencies, no network, no
randomness, no wall-clock time — all limits are deterministic node
budgets, so two runs on the same input write identical bytes.

- **Model:** cubie model (corner/edge permutation + orientation) with
  facelet ↔ cubie conversion in Kociemba order.
- **Phase 1** (reach subgroup G1: all corners/edges oriented, slice edges
  in the slice): IDA* on the coordinates twist (3^7), flip (2^11) and
  slice (C(12,4)), with pruning tables for each coordinate **plus**
  combined slice+twist and slice+flip tables (BFS from the solved
  combined index). The combined tables are essential: with only the
  separate maxima the phase-1 search exploded (millions of nodes with
  no leaf); with them a phase-1 search finishes in tens of thousands
  of nodes.
- **Phase 2** (solve inside G1, only U/D quarter turns and R/L/F/B half
  turns): IDA* on corner permutation, UD-edge permutation and
  slice-edge permutation, with their pruning tables.
- **Best-total search:** for each phase-1 depth the solver enumerates
  up to 100 G1 leaves and, for each leaf, finds the shortest phase-2
  solution; it keeps the shortest total (p1 + p2) across all phase-1
  depths, rather than returning the first solution at the smallest
  phase-1 depth (which is often longer in total).
- Tables are built once per run (~2 s) and shared by all cubes.

## How to run

```sh
# Grader layout: input dir with cube.txt files, output dir for solutions
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```

- Input is taken from `$MAKEFUN_INPUT_DIR`, else `./input`, else `/input`;
  output goes to `$MAKEFUN_OUTPUT_DIR`, else `./output`, else `/output`.
- Accepted inputs: `cube.txt`, `cube<N>.txt`, `instance*/<cube>.txt`
  (mirrored subdirectories), or a JSON list in `input.json` /
  `cubes.json` / `set.json`. Instances are processed in natural
  (numeric-aware) order, so `instance-2` comes before `instance-10`.
- For every cube it writes a mirrored `solution.txt` in the same
  relative directory under the output dir, plus flat `solution-N.txt`
  files and a `solutions.txt` (one solution per line, same order), and
  `solution.txt` at the top level for a single cube.
- Fallback: a 54-letter cube string passed as an argument (or on stdin)
  is solved and the solution printed to stdout.

## Test results (1 Dec 2026, local Node v24.22.1)

The kit's published practice set was **not** obtained (see
"Limitations"), so tests used self-generated scrambles: random face-turn
scrambles of 16–18 moves with no cancelling neighbours, exactly as the
brief describes the drawn set. Every solution was verified by applying
it to the scrambled cube and checking the cube is solved.

| Test | Result |
|---|---|
| Solved cube | empty solution, exit 0 |
| Basic tables: 4× quarter turn = identity, all 6 faces; facelet round-trip; inverse-scramble solving | pass (20 random scrambles) |
| 5 cubes, 16–18 moves (first run) | all solved; lengths 21, 21, 21, 22, 22 (mean 21.2); 0.6–1.4 s per cube |
| 10 cubes, 16–18 moves, mirrored `instance-N/cube.txt` layout | **all 10 solved**; lengths 18, 19, 22, 21, 22, 22, 21, 22, 22, 21 — **mean 21.0, min 18, max 22**; par = scramble length − 2, so +4 to +7 over par; **14.2 s for the whole set** (tables included) |
| Same 10 cubes, flat `cube<N>.txt` layout | exit 0, same solutions |
| Single cube via argv (scrambled / solved) | correct solution / empty solution |
| Determinism: two full runs on the same 10-cube set | **byte-identical outputs** (`diff -r` clean) |

Typical solutions are ~21 moves (half-turn metric). That is ordinary
two-phase quality: the house baseline is itself a two-phase solver
("make.fun two-phase 1.0.0"), so this entry is expected to score
close to the baseline, not far above it.

## Official grade-local (1 Dec 2026, after the move to root `main.ts`)

Run with the published kit
(`/tmp/audit/rubik-kit/rubiks-cube-solver-01-run-20261129-kit`):

```sh
node cli/makefun.mjs grade-local --kit . \
  --bot ~/workspace/makefun/rubiks-cube-solver-01-run-20261129 \
  --driver process --worktree --baseline
```

- **Score: 608,208** (practice instance, 10 cubes, par 14–16);
  per-cube 812500 / 571901 / 496408 / 555556 / 712000 / 592000 /
  496408 / 650000 / 587146 / 608163 — **answered 10, passed 1,
  10/10 solved** (mean 20.9 moves).
- **Runtime: 22.5 s / 22.3 s** (two executions) of the 60 s budget —
  38% of budget, past the kit's one-third guideline, so the final
  set (a new draw, possibly harder, on a slower sandbox) is a
  timeout risk to watch; the solver itself never timed out here.
- Two executions reproduced byte for byte (`L1 regrade reproduced
  byte for byte`). Before the move, the same code in `bot/main.ts`
  scored 0 in `grade-local` ("snapshot has no main.ts or main.py at
  its root"); after the move the score is 608,208 — same code, no
  solver change.
- House baseline two-phase 1.0.0 on the same practice set: 564,967
  (audit measurement) — this entry is **+43,241 (+7.7%) above the
  baseline**, but the margin is thin: on 3 of 10 cubes (i003, i007,
  i009) this solver scored worse than the baseline (23 moves vs 22).

Bugs found and fixed during development (1 Dec 2026):
- `cubieToFacelet` initially omitted the six centres (48 facelets,
  not 54); fixed.
- A unified IDA* over both phases exploded proving no solution at
  very low total depths; replaced by the two-phase search above.
- Combined slice+twist / slice+flip pruning tables were first built
  by BFS from index 0, but the solved slice index is 494, so they
  overestimated distances and pruned the true solution path (a
  phase-1 search then found no leaf even for an 8-move scramble).
  Fixed by starting BFS at the solved combined index; admissibility
  was verified by tracing the heuristic along a known solution path.
- Output ordering used plain lexicographic sort, so `instance-10`
  came before `instance-2` and the flat `solution-N.txt` files were
  misaligned with the instance numbers; fixed with a natural sort.

## Repository

```
main.ts         solver program (31.6 KB, plain JavaScript in a .ts file)
README.md       this file
LICENSE         MIT
transcripts/    notes on the AI sessions that built this entry
```

Total repository size: ~44 KB, well under the 1 MiB limit. No
dependencies, nothing installed before the program runs.
(The solver was first written as `bot/main.ts`; on 1 Dec 2026 it was
moved to `main.ts` at the repo root, as RULES.txt requires — the
grader runs `node /bot/main.ts`, where `/bot` is the mounted repo.
The old `bot/` copy was removed after `grade-local` passed with
`main.ts` at the root.)

## Limitations (read before submitting)

- **The kit's practice set is now used.** The published kit was
  obtained during the 1 Dec 2026 audit and `grade-local` was run on
  it (see above): score 608,208, 10/10 solved. The final set is a
  new draw, so the practice score is not a guarantee.
- **Scoring formula (from RULES.txt):** solved =
  `200 + 800 × min(1, par/moves)²`, par = scramble length − 2
  (14–16); 1,000 points per cube at ≤ par; score = 1,000 × mean.
  An entry must beat the house baseline to earn a reward.
- **Solution quality:** ~21 moves on average. If the baseline is a
  comparable two-phase solver, this entry may land near the baseline
  rather than clearly beating it. A stronger result would need a
  longer search (e.g. more phase-1 leaves, an optimal solver for the
  last phase, or a different subgroup chain), at the cost of runtime.
  The three 23-move outliers on the practice set (i003, i007, i009)
  are the cheapest wins: capping every cube at ≤22 moves would add
  roughly +30–50 thousand points.
- **Runtime:** 22.5 s on the practice set is past the kit's
  one-third-of-budget guideline (20 s). Early-stopping cubes that
  are already "good enough" would cut this; not yet done.

## Submission (not yet done)

Do **not** submit from this build. What remains, in order:

1. ~~Verify against the kit: fetch the kit, run its `grade-local`
   check on this repository.~~ **Done 1 Dec 2026** — kit obtained,
   `grade-local` run on the repo with `main.ts` at the root:
   score 608,208, 10/10 solved, 22.5 s (see "Official grade-local"
   above). Re-run after any further solver change.
2. Create a GitHub repository owned by `buatmuse149-creator`
   (new account, no public repos yet as of 1 Dec 2026), push this
   repository, and set the GitHub About website to make.fun with the
   topic `makefun` (required by the `repo_about` check for
   GitHub-repository entries).
3. Submit on make.fun as **@buat-muse-2** ("Buat Muse"). A Solana
   wallet and an API key are still missing — the user said to link a
   wallet only if they win, so do not create a keypair or link a wallet
   before then. At most 10 submissions/day, 20 total.
