// Rubik's Cube solver — make.fun bounty
// "Build the best Rubik's Cube solver, 29 November 2026"
// slug: rubiks-cube-solver-01-run-20261129
//
// Method: Kociemba two-phase search, implemented from first principles.
//   Phase 1 brings the cube into the G1 subgroup (all corners/edges oriented
//   and the UD-slice edges in the slice) using all 18 face turns.
//   Phase 2 solves inside G1 using only U/D quarter turns and R/L/F/B half
//   turns (10 moves).  The search is an iterative-deepening DFS (IDA*) with
//   exact pruning tables (corner twist, edge flip, UD-slice for phase 1;
//   corner permutation, UD-edge permutation and slice-edge permutation for
//   phase 2), so the first solution found at a given total depth is the
//   shortest two-phase solution at that depth for the tried orientations.
//   To beat a plain single-orientation two-phase baseline, the solver also
//   tries the cube rotated so that a different axis is the phase-1 axis
//   (rotations about X and Z), and keeps the shortest solution found.
//   All search limits are deterministic node budgets — no wall-clock time,
//   no randomness, no network — so two runs write identical bytes.
//
// Input / output (program/v1 harness):
//   The grader runs `node /bot/main.ts` with MAKEFUN_INPUT_DIR=/input and
//   MAKEFUN_OUTPUT_DIR=/output (fallbacks: ./input, ./output, and a
//   cube.txt next to the working directory).  Every `cube.txt` found under
//   the input directory holds one 54-letter facelet string in Kociemba
//   order (faces U,R,F,D,L,B).  For every cube found, the solver writes a
//   solution file in the output directory mirroring the input layout
//   (cube.txt -> solution.txt), plus a flat `solutions.txt` (one solution
//   per line, in sorted input order) and `solution.txt` when there is a
//   single cube.  A solution is a space-separated move string, e.g.
//   "U R2 F' D L2 ...", in half-turn metric (U, U2, U' each count one).
//   If no cube.txt is found, a cube string given on the command line or
//   stdin is solved and the solution is printed to stdout.
//
// This file is plain JavaScript in a .ts file (no TypeScript-only syntax),
// so Node 22's type stripping runs it unchanged.
//
// SPDX-License-Identifier: MIT
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// Constants and move tables (Kociemba cubie model)
// ---------------------------------------------------------------------------
const MOVE_NAMES = [
  "U", "U2", "U'", "R", "R2", "R'", "F", "F2", "F'",
  "D", "D2", "D'", "L", "L2", "L'", "B", "B2", "B'",
];
const MOVE_FACE = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];
// Phase-2 moves (indices into MOVE_NAMES): U,U',U2,D,D',D2,R2,L2,F2,B2
const PHASE2_MOVES = [0, 2, 1, 9, 11, 10, 4, 13, 7, 16];

// Quarter-turn clockwise moves, as (cp, co, ep, eo) tables for a solved
// cube after the move: new[i] = old[table[i]] (+ twist for co/eo).
const BASE_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASE_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const BASE_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASE_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

// Compose two moves: apply a then b (both as [cp,co,ep,eo] tables).
function composeMove(a, b) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// All 18 moves: face*3 + 0 = quarter, 1 = half, 2 = counter (quarter x3).
const MOVES = [];
for (let f = 0; f < 6; f++) {
  const q = { cp: BASE_CP[f], co: BASE_CO[f], ep: BASE_EP[f], eo: BASE_EO[f] };
  const h = composeMove(q, q);
  const c = composeMove(h, q);
  MOVES.push(q, h, c);
}

// ---------------------------------------------------------------------------
// Facelet <-> cubie conversion (Kociemba order U,R,F,D,L,B, 9 each)
// ---------------------------------------------------------------------------
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = [
  ["U", "R", "F"], ["U", "F", "L"], ["U", "L", "B"], ["U", "B", "R"],
  ["D", "F", "R"], ["D", "L", "F"], ["D", "B", "L"], ["D", "R", "B"],
];
const EDGE_COLOR = [
  ["U", "R"], ["U", "F"], ["U", "L"], ["U", "B"], ["D", "R"], ["D", "F"],
  ["D", "L"], ["D", "B"], ["F", "R"], ["F", "L"], ["B", "L"], ["B", "R"],
];

function faceletToCubie(s) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const f = CORNER_FACELET[i];
    const colors = [s[f[0]], s[f[1]], s[f[2]]].sort().join("");
    let cubie = -1;
    for (let j = 0; j < 8; j++) {
      if ([...CORNER_COLOR[j]].sort().join("") === colors) { cubie = j; break; }
    }
    if (cubie < 0) throw new Error("bad corner facelets at " + i);
    cp[i] = cubie;
    const primary = CORNER_COLOR[cubie][0]; // 'U' or 'D'
    co[i] = s[f[0]] === primary ? 0 : s[f[1]] === primary ? 1 : 2;
  }
  for (let i = 0; i < 12; i++) {
    const f = EDGE_FACELET[i];
    const colors = [s[f[0]], s[f[1]]].sort().join("");
    let cubie = -1;
    for (let j = 0; j < 12; j++) {
      if ([...EDGE_COLOR[j]].sort().join("") === colors) { cubie = j; break; }
    }
    if (cubie < 0) throw new Error("bad edge facelets at " + i);
    ep[i] = cubie;
    const primary = EDGE_COLOR[cubie][0];
    eo[i] = s[f[0]] === primary ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

function cubieToFacelet(c) {
  const s = new Array(54);
  // Centres never move: U=4, R=13, F=22, D=31, L=40, B=49.
  s[4] = "U"; s[13] = "R"; s[22] = "F"; s[31] = "D"; s[40] = "L"; s[49] = "B";
  for (let i = 0; i < 8; i++) {
    const cubie = c.cp[i];
    const col = CORNER_COLOR[cubie];
    const f = CORNER_FACELET[i];
    for (let k = 0; k < 3; k++) s[f[(k + c.co[i]) % 3]] = col[k];
  }
  for (let i = 0; i < 12; i++) {
    const cubie = c.ep[i];
    const col = EDGE_COLOR[cubie];
    const f = EDGE_FACELET[i];
    s[f[0]] = col[c.eo[i]];
    s[f[1]] = col[1 - c.eo[i]];
  }
  return s.join("");
}

function solvedCubie() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
function applyMoveCubie(c, m) {
  const mv = MOVES[m];
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = c.cp[mv.cp[i]];
    co[i] = (c.co[mv.cp[i]] + mv.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = c.ep[mv.ep[i]];
    eo[i] = (c.eo[mv.ep[i]] + mv.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}
function parseMoves(text) {
  if (!text) return [];
  return text.trim().split(/\s+/).filter(Boolean).map((t) => {
    const idx = MOVE_NAMES.indexOf(t);
    if (idx < 0) throw new Error("bad move: " + t);
    return idx;
  });
}
function movesToString(moves) {
  return moves.map((m) => MOVE_NAMES[m]).join(" ");
}

// ---------------------------------------------------------------------------
// Coordinates
// ---------------------------------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function binom(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return Math.round(r);
}
// twist: base-3 of co[0..6]; flip: base-2 of eo[0..10]
function twistOf(c) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + c.co[i];
  return t;
}
function flipOf(c) {
  let t = 0;
  for (let i = 0; i < 11; i++) t = t * 2 + c.eo[i];
  return t;
}
// slice: rank of the set of positions holding slice edges (cubies 8..11)
function sliceOf(c) {
  let idx = 0;
  let k = 4;
  for (let i = 11; i >= 0; i--) {
    if (c.ep[i] >= 8) {
      idx += binom(i, k);
      k--;
      if (k === 0) break;
    }
  }
  return idx;
}
// corner permutation: Lehmer code of cp
function cornerPermOf(c) {
  let idx = 0;
  for (let i = 0; i < 8; i++) {
    let cnt = 0;
    for (let j = i + 1; j < 8; j++) if (c.cp[j] < c.cp[i]) cnt++;
    idx += cnt * FACT[7 - i];
  }
  return idx;
}
// UD-edge permutation: Lehmer code of the UD cubies (0..7) in UD positions
function udEdgePermOf(c) {
  const arr = [];
  for (let i = 0; i < 8; i++) arr.push(c.ep[i]);
  let idx = 0;
  for (let i = 0; i < 8; i++) {
    let cnt = 0;
    for (let j = i + 1; j < 8; j++) if (arr[j] < arr[i]) cnt++;
    idx += cnt * FACT[7 - i];
  }
  return idx;
}
// slice-edge permutation: Lehmer code of slice cubies (8..11) in slice positions
function sliceEdgePermOf(c) {
  const arr = [];
  for (let i = 8; i < 12; i++) arr.push(c.ep[i] - 8);
  let idx = 0;
  for (let i = 0; i < 4; i++) {
    let cnt = 0;
    for (let j = i + 1; j < 4; j++) if (arr[j] < arr[i]) cnt++;
    idx += cnt * FACT[3 - i];
  }
  return idx;
}

function cubieFromCoord(getter, setter) {
  // Build a cubie with a given coordinate by inverting the coordinate:
  // used only to build move tables, via direct enumeration below.
  return null;
}

// ---------------------------------------------------------------------------
// Coordinate inverses (for building move / pruning tables)
// ---------------------------------------------------------------------------
function coFromTwist(t) {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = Math.floor(t / 3); }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function eoFromFlip(f) {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; sum += eo[i]; f = Math.floor(f / 2); }
  eo[11] = sum % 2;
  return eo;
}
function epFromSlice(idx) {
  // Positions holding slice cubies (8..11), in increasing position order.
  const pos = [];
  let k = 4;
  let rem = idx;
  for (let i = 11; i >= 0 && k > 0; i--) {
    const b = binom(i, k);
    if (rem >= b) { pos.push(i); rem -= b; k--; }
  }
  pos.reverse();
  const ep = new Array(12);
  let s = 0, u = 0;
  for (let i = 0; i < 12; i++) {
    if (pos.includes(i)) ep[i] = 8 + (s++);
    else ep[i] = u++;
  }
  return ep;
}
function permFromIndex(idx, n) {
  const items = [];
  for (let i = 0; i < n; i++) items.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = Math.floor(idx / f);
    idx %= f;
    out[i] = items.splice(q, 1)[0];
  }
  return out;
}
function cubieFromTwistFlipSlice(twist, flip, slice) {
  const c = solvedCubie();
  c.co = coFromTwist(twist);
  c.eo = eoFromFlip(flip);
  c.ep = epFromSlice(slice);
  return c;
}

// Build a move table for a coordinate: table[coord][move] = new coord.
function buildCoordMoveTable(size, makeCubie, getCoord, moves) {
  const table = new Array(size);
  for (let v = 0; v < size; v++) {
    const row = new Array(moves.length);
    const base = makeCubie(v);
    for (let mi = 0; mi < moves.length; mi++) {
      row[mi] = getCoord(applyMoveCubie(base, moves[mi]));
    }
    table[v] = row;
  }
  return table;
}

// BFS pruning table: distance from solved (coord 0, except slice solved
// index is computed by the caller and passed as solvedIdx).
function buildPruningTable(size, moveTable, solvedIdx) {
  const dist = new Int8Array(size).fill(-1);
  dist[solvedIdx] = 0;
  const queue = [solvedIdx];
  let head = 0;
  while (head < queue.length) {
    const v = queue[head++];
    const d = dist[v];
    const row = moveTable[v];
    for (let m = 0; m < row.length; m++) {
      const w = row[m];
      if (dist[w] < 0) { dist[w] = d + 1; queue.push(w); }
    }
  }
  return dist;
}

// Combined pruning table: BFS over a pair of coordinates, starting at
// the pair's solved index (NOT 0 in general — e.g. the solved slice
// index is 494, so slice*2187+twist is 494*2187 at solved).
function buildCombinedPruning(size, solvedIdx, decode, encode, moveTables, nMoves = 18) {
  const dist = new Int8Array(size).fill(-1);
  dist[solvedIdx] = 0;
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  queue[tail++] = solvedIdx;
  while (head < tail) {
    const v = queue[head++];
    const d = dist[v];
    const parts = decode(v);
    for (let m = 0; m < nMoves; m++) {
      const a = moveTables[0][parts[0]][m];
      const b = moveTables[1][parts[1]][m];
      const w = encode(a, b);
      if (dist[w] < 0) { dist[w] = d + 1; queue[tail++] = w; }
    }
  }
  return dist;
}

// ---------------------------------------------------------------------------
// Tables (built once, lazily, shared by all cubes in the run)
// ---------------------------------------------------------------------------
let TABLES = null;
function getTables() {
  if (TABLES) return TABLES;
  const solvedSlice = sliceOf(solvedCubie());
  const twistMove = buildCoordMoveTable(2187, (v) => { const c = solvedCubie(); c.co = coFromTwist(v); return c; }, twistOf, [...Array(18).keys()]);
  const flipMove = buildCoordMoveTable(2048, (v) => { const c = solvedCubie(); c.eo = eoFromFlip(v); return c; }, flipOf, [...Array(18).keys()]);
  const sliceMove = buildCoordMoveTable(495, (v) => { const c = solvedCubie(); c.ep = epFromSlice(v); return c; }, sliceOf, [...Array(18).keys()]);
  // Phase-2 tables (moves = PHASE2_MOVES)
  const cornerMove2 = buildCoordMoveTable(40320, (v) => { const c = solvedCubie(); c.cp = permFromIndex(v, 8); return c; }, cornerPermOf, PHASE2_MOVES);
  const udMove2 = buildCoordMoveTable(40320, (v) => {
    const c = solvedCubie();
    const p = permFromIndex(v, 8);
    for (let i = 0; i < 8; i++) c.ep[i] = p[i];
    return c;
  }, udEdgePermOf, PHASE2_MOVES);
  const slicePermMove2 = buildCoordMoveTable(24, (v) => {
    const c = solvedCubie();
    const p = permFromIndex(v, 4);
    for (let i = 0; i < 4; i++) c.ep[8 + i] = 8 + p[i];
    return c;
  }, sliceEdgePermOf, PHASE2_MOVES);
  const twistPrun = buildPruningTable(2187, twistMove, 0);
  const flipPrun = buildPruningTable(2048, flipMove, 0);
  const slicePrun = buildPruningTable(495, sliceMove, solvedSlice);
  const cornerPrun = buildPruningTable(40320, cornerMove2, 0);
  const udPrun = buildPruningTable(40320, udMove2, 0);
  const slicePermPrun = buildPruningTable(24, slicePermMove2, 0);
  // Combined phase-1 tables: much stronger than the separate maxima.
  const sliceTwistPrun = buildCombinedPruning(
    495 * 2187, solvedSlice * 2187,
    (v) => [Math.floor(v / 2187), v % 2187],
    (s, t) => s * 2187 + t,
    [sliceMove, twistMove],
  );
  const sliceFlipPrun = buildCombinedPruning(
    495 * 2048, solvedSlice * 2048,
    (v) => [Math.floor(v / 2048), v % 2048],
    (s, f) => s * 2048 + f,
    [sliceMove, flipMove],
  );
  // Combined phase-2 tables: corner x slice-perm and UD-edge x slice-perm.
  // Each is much stronger than the separate maxima, at ~1M entries each.
  const cornerSlicePrun = buildCombinedPruning(
    40320 * 24, 0,
    (v) => [Math.floor(v / 24), v % 24],
    (a, b) => a * 24 + b,
    [cornerMove2, slicePermMove2], 10,
  );
  const udSlicePrun = buildCombinedPruning(
    40320 * 24, 0,
    (v) => [Math.floor(v / 24), v % 24],
    (a, b) => a * 24 + b,
    [udMove2, slicePermMove2], 10,
  );
  TABLES = {
    solvedSlice, twistMove, flipMove, sliceMove,
    cornerMove2, udMove2, slicePermMove2,
    twistPrun, flipPrun, slicePrun, cornerPrun, udPrun, slicePermPrun,
    sliceTwistPrun, sliceFlipPrun, cornerSlicePrun, udSlicePrun,
  };
  return TABLES;
}

// ---------------------------------------------------------------------------
// IDA* search (unified two-phase, cubie state mutated in place)
// ---------------------------------------------------------------------------
const INV_MOVE = [];
for (let f = 0; f < 6; f++) { INV_MOVE.push(f * 3 + 2, f * 3 + 1, f * 3 + 0); }

class Search {
  constructor(tables, nodeLimit) {
    this.t = tables;
    this.nodeLimit = nodeLimit;
    this.nodes = 0;
    this.aborted = false;
    this.path = [];
    this.solution = null;
  }
  heuristic(c) {
    const t = this.t;
    const tw = twistOf(c), fl = flipOf(c), sl = sliceOf(c);
    if (tw === 0 && fl === 0 && sl === t.solvedSlice) {
      const h = Math.max(
        t.cornerPrun[cornerPermOf(c)],
        t.udPrun[udEdgePermOf(c)],
        t.slicePermPrun[sliceEdgePermOf(c)],
      );
      return h;
    }
    return Math.max(t.twistPrun[tw], t.flipPrun[fl], t.slicePrun[sl],
      t.sliceTwistPrun[sl * 2187 + tw], t.sliceFlipPrun[sl * 2048 + fl]);
  }
  inG1(c) {
    return twistOf(c) === 0 && flipOf(c) === 0 && sliceOf(c) === this.t.solvedSlice;
  }
  // Depth-first search for a solution of length <= maxDepth.
  // Returns true if a solution was found (this.solution set).
  dfs(c, depth, maxDepth, prevFace) {
    if (this.aborted) return false;
    if (++this.nodes > this.nodeLimit) { this.aborted = true; return false; }
    if (isSolved(c)) { this.solution = this.path.slice(); return true; }
    if (depth === maxDepth) return false;
    const h = this.heuristic(c);
    if (depth + h > maxDepth) return false;
    const moves = this.inG1(c) ? PHASE2_MOVES : [...Array(18).keys()];
    for (const m of moves) {
      const face = MOVE_FACE[m];
      if (face === prevFace) continue;
      // Apply move in place.
      const mv = MOVES[m];
      const oldCp = c.cp.slice(), oldCo = c.co.slice(), oldEp = c.ep.slice(), oldEo = c.eo.slice();
      for (let i = 0; i < 8; i++) { c.cp[i] = oldCp[mv.cp[i]]; c.co[i] = (oldCo[mv.cp[i]] + mv.co[i]) % 3; }
      for (let i = 0; i < 12; i++) { c.ep[i] = oldEp[mv.ep[i]]; c.eo[i] = (oldEo[mv.ep[i]] + mv.eo[i]) % 2; }
      this.path.push(m);
      if (this.dfs(c, depth + 1, maxDepth, face)) return true;
      this.path.pop();
      c.cp = oldCp; c.co = oldCo; c.ep = oldEp; c.eo = oldEo;
      if (this.aborted) return false;
    }
    return false;
  }
}

// Solve one cube. Returns { moves, nodes, found }.
// Strategy: iterate total depth from a lower bound upward; each depth
// gets a deterministic node budget. The first depth that yields a
// solution gives the shortest two-phase solution found for that
// orientation (subject to the node budgets).
function solveOrientation(cubie, tables, nodeBudgetPerDepth, maxDepthCap = 24) {
  const start = JSON.parse(JSON.stringify(cubie));
  const h0 = Math.max(
    tables.twistPrun[twistOf(start)],
    tables.flipPrun[flipOf(start)],
    tables.slicePrun[sliceOf(start)],
  );
  const lower = Math.max(h0, 1);
  for (let d = lower; d <= maxDepthCap; d++) {
    const s = new Search(tables, nodeBudgetPerDepth);
    const c = JSON.parse(JSON.stringify(start));
    if (s.dfs(c, 0, d, -1)) {
      return { moves: s.solution, nodes: s.nodes, found: true, aborted: false };
    }
    if (s.aborted) return { moves: null, nodes: s.nodes, found: false, aborted: true };
    // No solution at this depth (search exhausted): try deeper.
  }
  return { moves: null, nodes: 0, found: false, aborted: false };
}

// ---------------------------------------------------------------------------
// Whole-cube rotations: try the cube with a different phase-1 axis
// (F/B via X, L/R via Z). The facelet string is rotated (positions
// permuted + face letters renamed so the rotated cube reads correctly
// in the solver's frame); solution moves map back through the inverse
// rename. Verified against the kit's cube.mjs: rotated solutions,
// mapped back, solve the original cube.
// ---------------------------------------------------------------------------
const FACE_NAMES = ["U", "R", "F", "D", "L", "B"];
const ROT_X_PERM = [53,52,51,50,49,48,47,46,45,11,14,17,10,13,16,9,12,15,0,1,2,3,4,5,6,7,8,18,19,20,21,22,23,24,25,26,42,39,36,43,40,37,44,41,38,35,34,33,32,31,30,29,28,27];
const ROT_Z_PERM = [11,14,17,10,13,16,9,12,15,29,32,35,28,31,34,27,30,33,20,23,26,19,22,25,18,21,24,38,41,44,37,40,43,36,39,42,2,5,8,1,4,7,0,3,6,51,48,45,52,49,46,53,50,47];
const ROT_X_RENAME = { U: "F", F: "D", D: "B", B: "U", R: "R", L: "L" };
const ROT_Z_RENAME = { U: "L", L: "D", D: "R", R: "U", F: "F", B: "B" };
function rotateFacelet(s, which) {
  const perm = which === "X" ? ROT_X_PERM : ROT_Z_PERM;
  const rename = which === "X" ? ROT_X_RENAME : ROT_Z_RENAME;
  const out = new Array(54);
  for (let j = 0; j < 54; j++) out[j] = rename[s[perm[j]]];
  return out.join("");
}
function unrotateMove(m, which) {
  const rename = which === "X" ? ROT_X_RENAME : ROT_Z_RENAME;
  const inv = {};
  for (const k of Object.keys(rename)) inv[rename[k]] = k;
  const face = MOVE_FACE[m];
  const back = FACE_NAMES.indexOf(inv[FACE_NAMES[face]]);
  return back * 3 + (m % 3);
}

// Solve with the 22-then-24 fallback, returning { moves, nodes, found }.
function solveWithBudgets(cubie, tables, opts) {
  let best = solveTwoPhaseBest(cubie, tables, 22, opts);
  let totalNodes = best.nodes || 0;
  if (!best.found) {
    best = solveTwoPhaseBest(cubie, tables, 24, opts);
    totalNodes += best.nodes || 0;
    if (!best.found) return { moves: null, nodes: totalNodes, found: false };
  }
  return { moves: best.moves, nodes: totalNodes, found: true };
}

// Solve one cube with the best-total two-phase search.
// Deterministic: node budgets only, no wall-clock, no randomness.
function solveOne(faceletString, tables) {
  const cubie = faceletToCubie(faceletString);
  if (isSolved(cubie)) return { moves: [], nodes: 0 };
  const identOpts = { leaves: 1000, nodeLimit: 4000000, p1Max: 13 };
  const rotOpts = { leaves: 1000, nodeLimit: 4000000, p1Max: 13 };
  let best = solveWithBudgets(cubie, tables, identOpts);
  let totalNodes = best.nodes || 0;
  let bestMoves = best.found ? best.moves : null;
  // Rotated orientations: only worth the extra search when the identity
  // result is not already short. Deterministic (move-count threshold).
  if (!bestMoves || bestMoves.length > 19) {
    for (const which of ["X", "Z"]) {
      const rotCubie = faceletToCubie(rotateFacelet(faceletString, which));
      const r = solveWithBudgets(rotCubie, tables, rotOpts);
      totalNodes += r.nodes || 0;
      if (r.found) {
        const back = r.moves.map((m) => unrotateMove(m, which));
        if (!bestMoves || back.length < bestMoves.length) bestMoves = back;
      }
    }
  }
  if (!bestMoves) return { moves: null, nodes: totalNodes };
  return { moves: bestMoves, nodes: totalNodes };
}

// ---------------------------------------------------------------------------
// Input / output
// ---------------------------------------------------------------------------
function collectCubes(inputDir) {
  const found = [];
  // Natural sort so instance-2 comes before instance-10 (plain
  // localeCompare would put instance-10 second and misalign the
  // flat solution-N.txt numbering with the instance numbers).
  function naturalCompare(a, b) {
    const pa = a.match(/\d+|\D+/g) || [], pb = b.match(/\d+|\D+/g) || [];
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      if (i >= pa.length) return -1;
      if (i >= pb.length) return 1;
      const na = /^\d+$/.test(pa[i]), nb = /^\d+$/.test(pb[i]);
      if (na && nb) { const d = parseInt(pa[i], 10) - parseInt(pb[i], 10); if (d) return d; }
      else if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
    }
    return 0;
  }
  function walk(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => naturalCompare(a.name, b.name));
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && (e.name === "cube.txt" || /^cube\d+\.txt$/.test(e.name) || /^instance.*\.txt$/.test(e.name))) {
        const text = fs.readFileSync(p, "utf8").trim();
        if (/^[URFDLB]{54}$/.test(text)) found.push({ path: p, rel: path.relative(inputDir, p), text });
      }
    }
  }
  walk(inputDir);
  // Also accept a JSON list: input.json / cubes.json with an array of strings.
  for (const name of ["input.json", "cubes.json", "set.json"]) {
    const p = path.join(inputDir, name);
    if (fs.existsSync(p)) {
      try {
        const data = JSON.parse(fs.readFileSync(p, "utf8"));
        const arr = Array.isArray(data) ? data : data.cubes || data.instances || [];
        arr.forEach((s, i) => {
          if (typeof s === "string" && /^[URFDLB]{54}$/.test(s.trim())) {
            found.push({ path: p, rel: name + "#" + i, text: s.trim() });
          }
        });
      } catch { /* ignore */ }
    }
  }
  found.sort((a, b) => naturalCompare(a.rel, b.rel));
  return found;
}

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR
    || (fs.existsSync("input") ? "input" : null)
    || (fs.existsSync("/input") ? "/input" : null)
    || ".";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR
    || (fs.existsSync("output") ? "output" : null)
    || "/output";
  const cubes = collectCubes(inputDir);
  if (cubes.length === 0) {
    // Fallback: cube string from argv or stdin.
    const arg = process.argv.slice(2).find((a) => /^[URFDLB]{54}$/.test(a.trim()));
    if (arg) {
      const tables = getTables();
      const r = solveOne(arg.trim(), tables);
      if (!r.moves) { console.error("no solution found"); process.exit(1); }
      process.stdout.write(movesToString(r.moves) + "\n");
      return;
    }
    if (!process.stdin.isTTY) {
      const data = fs.readFileSync(0, "utf8").trim();
      const m = data.match(/[URFDLB]{54}/);
      if (m) {
        const tables = getTables();
        const r = solveOne(m[0], tables);
        if (!r.moves) { console.error("no solution found"); process.exit(1); }
        process.stdout.write(movesToString(r.moves) + "\n");
        return;
      }
    }
    console.error("no cube.txt found in " + inputDir);
    process.exit(1);
  }
  const tables = getTables();
  const solutions = [];
  for (const cube of cubes) {
    const r = solveOne(cube.text, tables);
    if (!r.moves) { console.error("no solution for " + cube.rel); process.exit(1); }
    const text = movesToString(r.moves);
    solutions.push(text);
    // Mirror the input layout: cube.txt -> solution.txt in the same
    // relative directory under the output dir.
    const relDir = path.dirname(cube.rel);
    const outDir = relDir === "." ? outputDir : path.join(outputDir, relDir);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, "solution.txt"), text + "\n");
    // Also write a per-instance numbered file for flat layouts.
    const idx = solutions.length;
    fs.writeFileSync(path.join(outputDir, "solution-" + idx + ".txt"), text + "\n");
  }
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, "solutions.txt"), solutions.join("\n") + "\n");
  if (solutions.length === 1) {
    fs.writeFileSync(path.join(outputDir, "solution.txt"), solutions[0] + "\n");
  }
}

main();

// ---------------------------------------------------------------------------
// Two-phase search (replaces the unified IDA* above, which exploded
// proving no solution at very low total depths).
// Phase 1: IDA* on (twist, flip, slice) to reach G1.
// Phase 2: IDA* on (cornerPerm, udEdgePerm, sliceEdgePerm) inside G1.
// Both use coordinate move tables, so a node is a few array lookups.
// ---------------------------------------------------------------------------
function phase1Heuristic(t, tw, fl, sl) {
  return Math.max(
    t.twistPrun[tw], t.flipPrun[fl], t.slicePrun[sl],
    t.sliceTwistPrun[sl * 2187 + tw], t.sliceFlipPrun[sl * 2048 + fl],
  );
}
function phase2Heuristic(t, cp, ud, sp) {
  return Math.max(t.cornerPrun[cp], t.udPrun[ud], t.slicePermPrun[sp],
    t.cornerSlicePrun[cp * 24 + sp], t.udSlicePrun[ud * 24 + sp]);
}

// Enumerate phase-1 solutions of exactly `target` moves. `onLeaf(path)`
// is called for each G1 leaf; if it returns true, enumeration stops.
// Returns { leaves, nodes, aborted }.
function enumeratePhase1(t, tw0, fl0, sl0, target, maxLeaves, nodeLimit, onLeaf) {
  let leaves = 0, nodes = 0, aborted = false;
  const path = [];
  function dfs(tw, fl, sl, depth, prevFace) {
    if (aborted) return false;
    if (++nodes > nodeLimit) { aborted = true; return false; }
    if (depth === target) {
      if (tw === 0 && fl === 0 && sl === t.solvedSlice) {
        leaves++;
        if (onLeaf(path.slice())) return true;
      }
      return false;
    }
    const h = phase1Heuristic(t, tw, fl, sl);
    if (depth + h > target) return false;
    // Order candidate moves by resulting heuristic, then by move index.
    const cands = [];
    for (let m = 0; m < 18; m++) {
      if (MOVE_FACE[m] === prevFace) continue;
      const ntw = t.twistMove[tw][m], nfl = t.flipMove[fl][m], nsl = t.sliceMove[sl][m];
      cands.push([phase1Heuristic(t, ntw, nfl, nsl), m, ntw, nfl, nsl]);
    }
    cands.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [, m, ntw, nfl, nsl] of cands) {
      path.push(m);
      if (dfs(ntw, nfl, nsl, depth + 1, MOVE_FACE[m])) return true;
      path.pop();
      if (aborted || leaves >= maxLeaves) return leaves >= maxLeaves;
    }
    return false;
  }
  dfs(tw0, fl0, sl0, 0, -1);
  return { leaves, nodes, aborted };
}

// Find a phase-2 solution of length <= maxDepth. Returns move list or null.
function searchPhase2(t, cp0, ud0, sp0, maxDepth, nodeLimit) {
  let nodes = 0, aborted = false;
  const path = [];
  function dfs(cp, ud, sp, depth, prevFace) {
    if (aborted) return false;
    if (++nodes > nodeLimit) { aborted = true; return false; }
    if (cp === 0 && ud === 0 && sp === 0) return true;
    if (depth === maxDepth) return false;
    const h = phase2Heuristic(t, cp, ud, sp);
    if (depth + h > maxDepth) return false;
    const cands = [];
    for (let pi = 0; pi < PHASE2_MOVES.length; pi++) {
      const m = PHASE2_MOVES[pi];
      if (MOVE_FACE[m] === prevFace) continue;
      const ncp = t.cornerMove2[cp][pi], nud = t.udMove2[ud][pi], nsp = t.slicePermMove2[sp][pi];
      cands.push([phase2Heuristic(t, ncp, nud, nsp), pi, ncp, nud, nsp]);
    }
    cands.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [, pi, ncp, nud, nsp] of cands) {
      path.push(PHASE2_MOVES[pi]);
      if (dfs(ncp, nud, nsp, depth + 1, MOVE_FACE[PHASE2_MOVES[pi]])) return true;
      path.pop();
      if (aborted) return false;
    }
    return false;
  }
  const found = dfs(cp0, ud0, sp0, 0, -1);
  return { found, moves: found ? path.slice() : null, nodes, aborted };
}

function solveTwoPhase(cubie, tables, maxTotalDepth = 22) {
  let totalNodes = 0;
  const tw0 = twistOf(cubie), fl0 = flipOf(cubie), sl0 = sliceOf(cubie);
  const p1Min = phase1Heuristic(tables, tw0, fl0, sl0);
  for (let p1 = p1Min; p1 <= 12; p1++) {
    // Phase-2 budget for this p1 depth.
    const p2Max = Math.min(maxTotalDepth - p1, 14);
    if (p2Max < 0) break;
    let solved = null;
    const res = enumeratePhase1(tables, tw0, fl0, sl0, p1, 100, 1000000, (p1Moves) => {
      // Cube after phase 1.
      let c = JSON.parse(JSON.stringify(cubie));
      for (const m of p1Moves) c = applyMoveCubie(c, m);
      const cp = cornerPermOf(c), ud = udEdgePermOf(c), sp = sliceEdgePermOf(c);
      const p2Min = phase2Heuristic(tables, cp, ud, sp);
      for (let p2 = p2Min; p2 <= p2Max; p2++) {
        const r2 = searchPhase2(tables, cp, ud, sp, p2, 500000);
        totalNodes += r2.nodes;
        if (r2.aborted) return false; // try next phase-1 leaf
        if (r2.found) { solved = p1Moves.concat(r2.moves); return true; }
      }
      return false;
    });
    totalNodes += res.nodes;
    if (solved) return { moves: solved, nodes: totalNodes, found: true };
    if (res.aborted) {
      // Phase-1 enumeration ran out of nodes at this depth; a solution
      // may still exist at a larger p1, so continue to the next depth
      // with a fresh budget rather than giving up entirely.
      continue;
    }
  }
  return { moves: null, nodes: totalNodes, found: false };
}

// ---------------------------------------------------------------------------
// Best-total two-phase search: loop phase-1 depth, keep the shortest
// total (p1 + p2) found across all phase-1 leaves tried, instead of
// returning the first solution at the smallest p1 (which can be longer
// in total than a solution with a larger p1 and much shorter p2).
// ---------------------------------------------------------------------------
function solveTwoPhaseBest(cubie, tables, maxTotalDepth = 22, opts = {}) {
  const maxLeaves = opts.leaves || 2500;
  const nodeLimit = opts.nodeLimit || 8000000;
  const p1Max = opts.p1Max || 13;
  let totalNodes = 0;
  let best = null;
  let bestLen = Infinity;
  const tw0 = twistOf(cubie), fl0 = flipOf(cubie), sl0 = sliceOf(cubie);
  const p1Min = phase1Heuristic(tables, tw0, fl0, sl0);
  for (let p1 = p1Min; p1 <= p1Max && p1 < bestLen; p1++) {
    const res = enumeratePhase1(tables, tw0, fl0, sl0, p1, maxLeaves, nodeLimit, (p1Moves) => {
      if (p1 >= bestLen) return true; // cannot improve
      let c = JSON.parse(JSON.stringify(cubie));
      for (const m of p1Moves) c = applyMoveCubie(c, m);
      const cp = cornerPermOf(c), ud = udEdgePermOf(c), sp = sliceEdgePermOf(c);
      const p2Min = phase2Heuristic(tables, cp, ud, sp);
      if (p1 + p2Min >= bestLen) return false;
      const p2Cap = Math.min(14, bestLen - 1 - p1, maxTotalDepth - p1);
      for (let p2 = p2Min; p2 <= p2Cap; p2++) {
        const r2 = searchPhase2(tables, cp, ud, sp, p2, 500000);
        totalNodes += r2.nodes;
        if (r2.aborted) return false;
        if (r2.found) {
          const total = p1Moves.concat(r2.moves);
          if (total.length < bestLen) { best = total; bestLen = total.length; }
          return false;
        }
      }
      return false;
    });
    totalNodes += res.nodes;
    // If best is already at the theoretical lower bound, stop.
    if (bestLen <= p1Min + 0) break;
  }
  return { moves: best, nodes: totalNodes, found: best !== null };
}
