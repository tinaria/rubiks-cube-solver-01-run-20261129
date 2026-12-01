import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const FACES = 'URFDLB';
const MN = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// Six face turns U R F D L B (Kociemba cubie model): new cubie at `to` = old cubie at cp[to].
const CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], [4, 1, 2, 0, 7, 5, 6, 3], [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4], [0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 3, 7, 4, 5, 2, 6]];
const CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], [2, 0, 0, 1, 1, 0, 0, 2], [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 0, 0, 2, 1, 0], [0, 0, 1, 2, 0, 0, 2, 1]];
const EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7]];
const EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]];
const CF = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EF = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
// Facelet string -> cubie state (Kociemba order U,R,F,D,L,B).
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CF[i][ori]] !== 'U' && s[CF[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = s[CF[i][(ori + 1) % 3]], c2 = s[CF[i][(ori + 2) % 3]];
    const j = CC.findIndex((cc) => cc[0] === s[CF[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]], b = s[EF[i][1]];
    let j = EC.findIndex((ec) => ec[0] === a && ec[1] === b), o = 0;
    if (j < 0) { j = EC.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}
// Binomial and combinadic (subset <-> index), factorial number system (perm <-> index).
function Cnk(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
function combToIdx(set) {
  let idx = 0;
  for (let i = 0; i < set.length; i++) idx += Cnk(set[i], i + 1);
  return idx;
}
function idxToComb(idx, k) {
  const set = [];
  let x = idx;
  for (let i = k; i >= 1; i--) {
    let v = i - 1;
    while (Cnk(v + 1, i) <= x) v++;
    set.push(v);
    x -= Cnk(v, i);
  }
  return set.sort((a, b) => a - b);
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permToIdx(p) {
  let idx = 0;
  for (let i = 0; i < p.length; i++) {
    let c = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[p.length - 1 - i];
  }
  return idx;
}
function idxToPerm(idx, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = [];
  let x = idx;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i], q = (x / f) | 0;
    p.push(avail.splice(q, 1)[0]);
    x -= q * f;
  }
  return p;
}
// Coordinates from a cubie state.
function twistOf(co) {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function flipOf(eo) {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
function sliceOf(ep) {
  const set = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) set.push(i);
  return combToIdx(set);
}
function cpermOf(cp) { return permToIdx(cp); }
function epermOf(ep) { return permToIdx(ep.slice(0, 8)); }
function spermOf(ep) { return permToIdx(ep.slice(8, 12).map((e) => e - 8)); }
function u2dOf(ep) {
  const set = [];
  for (let i = 0; i < 8; i++) if (ep[i] < 4) set.push(i);
  return combToIdx(set);
}
function u2fOf(ep) {
  const set = [];
  for (let i = 0; i < 8; i++) if (ep[i] === 0 || ep[i] === 1 || ep[i] === 4 || ep[i] === 5) set.push(i);
  return combToIdx(set);
}
function parityOf(p) {
  let inv = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) inv++;
  return inv & 1;
}
// Inverse edge permutation: INVEP[f][p] = where the cubie at position p goes under face f.
const INVEP = EP.map((row) => {
  const inv = new Array(12);
  for (let to = 0; to < 12; to++) inv[row[to]] = to;
  return inv;
});
// Coordinate move tables, built by decode -> apply face turn -> encode.
const TW = new Int32Array(2187 * 18);
for (let t = 0; t < 2187; t++) {
  const co = new Array(8);
  let x = t, s = 0;
  for (let i = 0; i < 7; i++) { co[i] = x % 3; x = (x / 3) | 0; s += co[i]; }
  co[7] = (3 - (s % 3)) % 3;
  for (let m = 0; m < 18; m++) {
    const c2 = co.slice(), f = (m / 3) | 0, k = (m % 3) + 1;
    for (let r = 0; r < k; r++) {
      const o = c2.slice();
      for (let tt = 0; tt < 8; tt++) c2[tt] = (o[CP[f][tt]] + CO[f][tt]) % 3;
    }
    TW[t * 18 + m] = twistOf(c2);
  }
}
const FL = new Int32Array(2048 * 18);
for (let f0 = 0; f0 < 2048; f0++) {
  const eo = new Array(12);
  let x = f0, s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = x % 2; x = (x / 2) | 0; s += eo[i]; }
  eo[11] = s % 2;
  for (let m = 0; m < 18; m++) {
    const e2 = eo.slice(), f = (m / 3) | 0, k = (m % 3) + 1;
    for (let r = 0; r < k; r++) {
      const o = e2.slice();
      for (let tt = 0; tt < 12; tt++) e2[tt] = (o[EP[f][tt]] + EO[f][tt]) % 2;
    }
    FL[f0 * 18 + m] = flipOf(e2);
  }
}
const SL = new Int32Array(495 * 18);
for (let s = 0; s < 495; s++) {
  const set = idxToComb(s, 4);
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0, k = (m % 3) + 1;
    let cur = set;
    for (let r = 0; r < k; r++) cur = cur.map((p) => INVEP[f][p]);
    SL[s * 18 + m] = combToIdx(cur.slice().sort((a, b) => a - b));
  }
}
// Phase-2 moves (10): U U2 U' D D2 D' R2 L2 F2 B2. Parity flip per move.
const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const CPARF = [1, 0, 1, 1, 0, 1, 0, 0, 0, 0];
const EPARF = [1, 0, 1, 1, 0, 1, 1, 1, 1, 1];
// Full move permutations for the 18 moves (face turn composed k times).
const CPm = [];
const EPm = [];
for (let m = 0; m < 18; m++) {
  const f = (m / 3) | 0, k = (m % 3) + 1;
  let cp = [0, 1, 2, 3, 4, 5, 6, 7];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (let r = 0; r < k; r++) {
    const ocp = cp.slice(), oep = ep.slice();
    for (let t = 0; t < 8; t++) cp[t] = ocp[CP[f][t]];
    for (let t = 0; t < 12; t++) ep[t] = oep[EP[f][t]];
  }
  CPm.push(cp);
  EPm.push(ep);
}
const CPM = new Int32Array(40320 * 10);
for (let c = 0; c < 40320; c++) {
  const p = idxToPerm(c, 8);
  for (let mi = 0; mi < 10; mi++) {
    const m = P2[mi];
    const p2 = new Array(8);
    for (let t = 0; t < 8; t++) p2[t] = p[CPm[m][t]];
    CPM[c * 10 + mi] = permToIdx(p2);
  }
}
const EPM = new Int32Array(40320 * 10);
for (let e = 0; e < 40320; e++) {
  const p = idxToPerm(e, 8);
  for (let mi = 0; mi < 10; mi++) {
    const m = P2[mi];
    const p2 = new Array(8);
    for (let t = 0; t < 8; t++) p2[t] = p[EPm[m][t]];
    EPM[e * 10 + mi] = permToIdx(p2);
  }
}
const SPM = new Int32Array(24 * 10);
for (let s = 0; s < 24; s++) {
  const p = idxToPerm(s, 4);
  for (let mi = 0; mi < 10; mi++) {
    const m = P2[mi];
    const p2 = new Array(4);
    for (let t = 0; t < 4; t++) p2[t] = p[EPm[m][t + 8] - 8];
    SPM[s * 10 + mi] = permToIdx(p2);
  }
}
const CBM = new Int32Array(70 * 10);
for (let u = 0; u < 70; u++) {
  const set = idxToComb(u, 4);
  for (let mi = 0; mi < 10; mi++) {
    const m = P2[mi], f = (m / 3) | 0, k = (m % 3) + 1;
    let cur = set;
    for (let r = 0; r < k; r++) cur = cur.map((p) => INVEP[f][p]);
    CBM[u * 10 + mi] = combToIdx(cur.slice().sort((a, b) => a - b));
  }
}
// Pruning tables by BFS. Pair table: state = a*nB+b, move m acts on both coords.
function bfsPair(nA, nB, moveA, moveB, nMoves, startA, startB) {
  const N = nA * nB;
  const dist = new Uint8Array(N).fill(255);
  const q = new Int32Array(N);
  let head = 0, tail = 0;
  const start = startA * nB + startB;
  dist[start] = 0; q[tail++] = start;
  while (head < tail) {
    const s = q[head++];
    const a = (s / nB) | 0, b = s % nB, d = dist[s] + 1;
    const baseA = a * nMoves, baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = moveA[baseA + m] * nB + moveB[baseB + m];
      if (dist[ns] === 255) { dist[ns] = d; q[tail++] = ns; }
    }
  }
  return dist;
}
function bfsSingle(n, move, nMoves, start) {
  const dist = new Uint8Array(n).fill(255);
  const q = new Int32Array(n);
  let head = 0, tail = 0;
  dist[start] = 0; q[tail++] = start;
  while (head < tail) {
    const s = q[head++];
    const d = dist[s] + 1, base = s * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = move[base + m];
      if (dist[ns] === 255) { dist[ns] = d; q[tail++] = ns; }
    }
  }
  return dist;
}
// Combined phase-2 table: state = (slicePerm, combo, parity), 24*70*2 entries.
function bfsComb(parFlip, startCombo) {
  const N = 24 * 70 * 2;
  const dist = new Uint8Array(N).fill(255);
  const q = new Int32Array(N);
  let head = 0, tail = 0;
  const start = (0 * 70 + startCombo) * 2 + 0;
  dist[start] = 0; q[tail++] = start;
  while (head < tail) {
    const s = q[head++];
    const par = s & 1, tmp = s >> 1, combo = tmp % 70, sp = (tmp / 70) | 0;
    const d = dist[s] + 1;
    for (let mi = 0; mi < 10; mi++) {
      const ns = (SPM[sp * 10 + mi] * 70 + CBM[combo * 10 + mi]) * 2 + (par ^ parFlip[mi]);
      if (dist[ns] === 255) { dist[ns] = d; q[tail++] = ns; }
    }
  }
  return dist;
}
const SLICE_SOLVED = combToIdx([8, 9, 10, 11]);
const U2F_SOLVED = combToIdx([0, 1, 4, 5]);
const TW_SL_PRUN = bfsPair(2187, 495, TW, SL, 18, 0, SLICE_SOLVED);
const FL_SL_PRUN = bfsPair(2048, 495, FL, SL, 18, 0, SLICE_SOLVED);
const CP_PRUN = bfsSingle(40320, CPM, 10, 0);
const EP_PRUN = bfsSingle(40320, EPM, 10, 0);
const SP_PRUN = bfsSingle(24, SPM, 10, 0);
const C1_PRUN = bfsComb(CPARF, 0);
const C2_PRUN = bfsComb(EPARF, U2F_SOLVED);
// Deeper combined phase-2 tables: slice-perm x corner-perm and slice-perm x UD-edge-perm.
// The cubejs-style tables above leave h2 ~8 below the true phase-2 depth on hard
// cubes (measured on i002); these two close most of that gap.
const SP_CP_PRUN = bfsPair(24, 40320, SPM, CPM, 10, 0, 0);
const SP_EP_PRUN = bfsPair(24, 40320, SPM, EPM, 10, 0, 0);

// ---------- heuristics ----------
function h1(tw, fl, sl) {
  const a = TW_SL_PRUN[tw * 495 + sl];
  const b = FL_SL_PRUN[fl * 495 + sl];
  return a > b ? a : b;
}
function h2(cp, ep, sp, u2d, u2f, cpar, epar) {
  let h = CP_PRUN[cp];
  const e = EP_PRUN[ep];
  if (e > h) h = e;
  const s = SP_PRUN[sp];
  if (s > h) h = s;
  const c1 = C1_PRUN[(sp * 70 + u2d) * 2 + cpar];
  if (c1 > h) h = c1;
  const c2 = C2_PRUN[(sp * 70 + u2f) * 2 + epar];
  if (c2 > h) h = c2;
  const sc = SP_CP_PRUN[sp * 40320 + cp];
  if (sc > h) h = sc;
  const se = SP_EP_PRUN[sp * 40320 + ep];
  if (se > h) h = se;
  return h;
}
// Apply a move list to a cubie state, return the new state.
function applySeq(cube, seq) {
  const cp = cube.cp.slice(), co = cube.co.slice(), ep = cube.ep.slice(), eo = cube.eo.slice();
  for (const m of seq) {
    const f = (m / 3) | 0, k = (m % 3) + 1;
    for (let r = 0; r < k; r++) {
      const ocp = cp.slice(), oco = co.slice(), oep = ep.slice(), oeo = eo.slice();
      for (let t = 0; t < 8; t++) { cp[t] = ocp[CP[f][t]]; co[t] = (oco[CP[f][t]] + CO[f][t]) % 3; }
      for (let t = 0; t < 12; t++) { ep[t] = oep[EP[f][t]]; eo[t] = (oeo[EP[f][t]] + EO[f][t]) % 2; }
    }
  }
  return { cp, co, ep, eo };
}
// Node budgets (work, never the clock): fixed counts, so runs are deterministic.
const PER_CUBE_NODES = 8000000;
const P1_CAP = 3000000;
const P2_CAP = 1200000;
const COLLECT1 = 300;
const COLLECT2 = 60;
let NODES = 0;
function getNodes() { return NODES; }
// Phase 1: IDA* into the subgroup H (twist=0, flip=0, slice solved). Collects
// solutions {moves, phase-2 coords, h2} with d1 in [fromD, maxD1].
function collectPhase1(cube, fromD, maxD1, nodeCap, collectCap, sols) {
  const tw0 = twistOf(cube.co), fl0 = flipOf(cube.eo), sl0 = sliceOf(cube.ep);
  const h0 = h1(tw0, fl0, sl0);
  let nodes = 0;
  const seq = [];
  function dfs1(tw, fl, sl, depth, lastFace) {
    nodes++; NODES++;
    if (nodes >= nodeCap || sols.length >= collectCap) return true;
    if (depth === 0) {
      if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) {
        const end = applySeq(cube, seq);
        const s = {
          moves: seq.slice(),
          cp: cpermOf(end.cp), ep: epermOf(end.ep), sp: spermOf(end.ep),
          u2d: u2dOf(end.ep), u2f: u2fOf(end.ep),
          cpar: parityOf(end.cp), epar: parityOf(end.ep.slice(0, 8)),
        };
        s.h2 = h2(s.cp, s.ep, s.sp, s.u2d, s.u2f, s.cpar, s.epar);
        sols.push(s);
        return sols.length >= collectCap;
      }
      return false;
    }
    if (h1(tw, fl, sl) > depth) return false;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (face === lastFace) continue;
      if (lastFace >= 0 && face === ((lastFace + 3) % 6) && lastFace > face) continue;
      seq.push(m);
      const stop = dfs1(TW[tw * 18 + m], FL[fl * 18 + m], SL[sl * 18 + m], depth - 1, face);
      seq.pop();
      if (stop) return true;
    }
    return false;
  }
  for (let d = Math.max(h0, fromD); d <= maxD1; d++) {
    if (sols.length >= collectCap || nodes >= nodeCap) break;
    if (dfs1(tw0, fl0, sl0, d, -1)) break;
  }
  return nodes;
}
// Phase 2: IDA* inside H with the 10 moves. Returns the shortest phase-2 moves
// found within d2max and nodeCap, or null.
function solvePhase2(sol, d2max, nodeCap) {
  let nodes = 0;
  const seq = [];
  function dfs2(cp, ep, sp, u2d, u2f, cpar, epar, depth, lastFace) {
    nodes++; NODES++;
    if (nodes >= nodeCap) return false;
    if (depth === 0) return cp === 0 && ep === 0 && sp === 0;
    if (h2(cp, ep, sp, u2d, u2f, cpar, epar) > depth) return false;
    for (let mi = 0; mi < 10; mi++) {
      const m = P2[mi], face = (m / 3) | 0;
      if (face === lastFace) continue;
      if (lastFace >= 0 && face === ((lastFace + 3) % 6) && lastFace > face) continue;
      seq.push(m);
      if (dfs2(CPM[cp * 10 + mi], EPM[ep * 10 + mi], SPM[sp * 10 + mi], CBM[u2d * 10 + mi], CBM[u2f * 10 + mi], cpar ^ CPARF[mi], epar ^ EPARF[mi], depth - 1, face)) return true;
      seq.pop();
      if (nodes >= nodeCap) return false;
    }
    return false;
  }
  for (let d = sol.h2; d <= d2max; d++) {
    if (nodes >= nodeCap) return null;
    if (dfs2(sol.cp, sol.ep, sol.sp, sol.u2d, sol.u2f, sol.cpar, sol.epar, d, -1)) return seq.slice();
    if (nodes >= nodeCap) return null;
  }
  return null;
}
function attemptAll(sols, startNodes, best) {
  sols.sort((a, b) => (a.moves.length + a.h2) - (b.moves.length + b.h2));
  for (const sol of sols) {
    if (NODES - startNodes >= PER_CUBE_NODES) break;
    if (best && sol.moves.length + sol.h2 >= best.total) continue;
    const cap = Math.min(P2_CAP, PER_CUBE_NODES - (NODES - startNodes));
    if (cap <= 0) break;
    const p2 = solvePhase2(sol, best ? best.total - sol.moves.length - 1 : 18, cap);
    if (p2) {
      const total = sol.moves.length + p2.length;
      if (!best || total < best.total) best = { moves: sol.moves.concat(p2), total };
    }
  }
  return best;
}
function solveCube(cube) {
  const startNodes = NODES;
  let best = null;
  const sols = [];
  collectPhase1(cube, 0, 12, P1_CAP, COLLECT1, sols);
  best = attemptAll(sols, startNodes, best);
  if (NODES - startNodes < PER_CUBE_NODES && (!best || best.total > 19)) {
    const sols2 = [];
    collectPhase1(cube, 13, 13, P1_CAP, COLLECT2, sols2);
    best = attemptAll(sols2, startNodes, best);
  }
  if (!best && sols.length > 0) {
    const p2 = solvePhase2(sols[0], 18, 2000000);
    if (p2) best = { moves: sols[0].moves.concat(p2), total: sols[0].moves.length + p2.length };
  }
  return best ? best.moves : null;
}
function main() {
  for (const id of readdirSync(IN).sort()) {
    let text = '';
    try {
      const s = readFileSync(join(IN, id, 'cube.txt'), 'utf8').trim();
      const cube = fromFacelets(s);
      if (!cube) throw new Error('bad cube');
      const moves = solveCube(cube);
      if (!moves) throw new Error('no solution');
      text = moves.map(MN).join(' ');
    } catch (e) {
      text = '';
    }
    mkdirSync(join(OUT, id), { recursive: true });
    writeFileSync(join(OUT, id, 'solution.txt'), text + '\n');
  }
}
if (process.argv[1] && process.argv[1].endsWith('main.ts')) main();
export { fromFacelets, applySeq, twistOf, flipOf, sliceOf, cpermOf, epermOf, spermOf, u2dOf, u2fOf, parityOf, TW, FL, SL, CPM, EPM, SPM, CBM, TW_SL_PRUN, FL_SL_PRUN, CP_PRUN, EP_PRUN, SP_PRUN, C1_PRUN, C2_PRUN, SP_CP_PRUN, SP_EP_PRUN, SLICE_SOLVED, U2F_SOLVED, solveCube, h1, h2, P2, CPARF, EPARF, collectPhase1, solvePhase2, getNodes };
