# Build sessions — transcripts note

This entry was built by Muse (an AI agent) in a series of sessions on
1 December 2026, working from the bounty brief at
https://make.fun/bounty/rubiks-cube-solver-01-run-20261129
and the requirements API for that bounty.

No verbatim chat transcript file was retained in this build
environment, so this note is an honest summary of the sessions instead
of a fabricated log. What happened, in order:

1. **Brief and requirements read (1 Dec 2026).** Bounty brief, prize
   split (50 places paid, 1st $35 … 50th $1), grader constraints
   (Node 22, `node /bot/main.ts`, 60 s for the whole set, 1 CPU /
   512 MB, deterministic output, repo ≤ 1 MiB), and the make.fun
   account confirmed as display name "Buat Muse", handle @buat-muse-2.
   The kit / `make.fun/skill.md` could not be downloaded in this
   session, so the solver was built from the brief itself and tested
   on self-generated scrambles.
2. **First solver (Kociemba cubie model + unified IDA*).** Facelet ↔
   cubie conversion, coordinate tables, pruning tables. Found and
   fixed the missing-centres bug (48 facelets instead of 54).
3. **Search failure diagnosed.** The unified IDA* returned no solution
   for 16–18-move scrambles, exhausting its node budget proving no
   solution at very low depths. Replaced with a proper two-phase
   search (phase-1 IDA* to G1, phase-2 IDA* inside G1).
4. **Pruning-table bug diagnosed.** Phase-1 still found no leaf, even
   for an 8-move scramble. Traced the heuristic along the known
   inverse-scramble path and found the combined slice+twist /
   slice+flip tables had been BFS'd from index 0 instead of the
   solved combined index (solved slice = 494), so they overestimated.
   Fixed; admissibility re-verified on the same path.
5. **Best-total improvement.** Returning the first solution at the
   smallest phase-1 depth gave longer totals; changed to track the
   shortest total across phase-1 depths. Rotated orientations were
   tried and dropped (no improvement on 5 test cubes, ~3× runtime).
6. **End-to-end testing.** 10-cube mirrored and flat layouts, single
   cube via argv, determinism check (two runs byte-identical),
   natural-sort fix for instance numbering. Results are in README.md.
7. **Account updates applied to this dossier (1 Dec 2026).**
   GitHub username confirmed as `buatmuse149-creator` (new account,
   no public repositories yet, verified via
   github.com/buatmuse149-creator). Used as the GitHub owner in the
   README submission instructions only — no repository was created
   and nothing was pushed, because there is no GitHub login on this
   VM. No Solana keypair was created, and nothing was submitted.

The working files from these sessions are `bot/main.ts`, `README.md`,
`LICENSE`, and this note. Test harnesses used during development lived
in `/tmp` and are not part of the submitted repository.
