// main.ts — v3: two-phase Kociemba solver with a multi-axis wrapper.
// Built from scratch for make.fun's "Build the best Rubik's Cube solver" bounty.
// Every table is derived at startup from cube geometry; the repo ships no lookup data.
// Deterministic: fixed node budgets only, no clock, no randomness, no network.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const FACES = 'URFDLB';
// Move index m = face * 3 + (amount - 1): amount 1 = quarter, 2 = half, 3 = quarter'.
const MN = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------- 3D geometry of a facelet ----------
// Facelet i: face f = i / 9, row r = (i % 9) / 3, col c = i % 3.
// Axes: U = +y, R = +x, F = +z. Row 0 is the far side of the face's "up" direction.
function faceletGeom(i) {
  const f = (i / 9) | 0, r = ((i % 9) / 3) | 0, c = i % 3;
  if (f === 0) return { p: [c - 1, 1, r - 1], n: [0, 1, 0] }; // U
  if (f === 1) return { p: [1, 1 - r, 1 - c], n: [1, 0, 0] }; // R (col 0 = front)
  if (f === 2) return { p: [c - 1, 1 - r, 1], n: [0, 0, 1] }; // F
  if (f === 3) return { p: [c - 1, -1, 1 - r], n: [0, -1, 0] }; // D
  if (f === 4) return { p: [-1, 1 - r, c - 1], n: [-1, 0, 0] }; // L
  return { p: [1 - c, 1 - r, -1], n: [0, 0, -1] }; // B
}
const GEOM = [];
const GEOM_KEY = new Map();
for (let i = 0; i < 54; i++) {
  const g = faceletGeom(i);
  GEOM.push(g);
  GEOM_KEY.set(g.p.join(',') + '|' + g.n.join(','), i);
}
// A quarter turn is clockwise as seen from outside its face:
// -90 deg about the outward normal. One rotation per face, in U,R,F,D,L,B order.
const ROT = [
  (x, y, z) => [-z, y, x], // U: about +y by -90
  (x, y, z) => [x, z, -y], // R: about +x by -90
  (x, y, z) => [y, -x, z], // F: about +z by -90
  (x, y, z) => [z, y, -x], // D: about +y by +90
  (x, y, z) => [x, -z, y], // L: about +x by +90
  (x, y, z) => [-y, x, z], // B: about +z by +90
];
const LAYER = [
  (x, y, z) => y === 1,
  (x, y, z) => x === 1,
  (x, y, z) => z === 1,
  (x, y, z) => y === -1,
  (x, y, z) => x === -1,
  (x, y, z) => z === -1,
];
// FACE_PERM[f][j] = sticker index that moves TO facelet j; FACE_DEST[f][i] = where sticker i goes.
const FACE_PERM = [];
const FACE_DEST = [];
for (let f = 0; f < 6; f++) {
  const perm = new Array(54), dest = new Array(54);
  for (let i = 0; i < 54; i++) {
    const g = GEOM[i];
    let j = i;
    if (LAYER[f](g.p[0], g.p[1], g.p[2])) {
      const p2 = ROT[f](g.p[0], g.p[1], g.p[2]);
      const n2 = ROT[f](g.n[0], g.n[1], g.n[2]);
      j = GEOM_KEY.get(p2.join(',') + '|' + n2.join(','));
    }
    perm[j] = i;
    dest[i] = j;
  }
  FACE_PERM.push(perm);
  FACE_DEST.push(dest);
}

// ---------- Cubie positions ----------
// Corner slots: [U/D facelet, then the other two]. Edge slots: [primary facelet, other].
// Primary facelet: U/D for the eight UD edges, F/B for the four middle-slice edges.
const CF = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EF = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_AT = new Array(54).fill(-1);
const EDGE_AT = new Array(54).fill(-1);
for (let p = 0; p < 8; p++) for (const ix of CF[p]) CORNER_AT[ix] = p;
for (let p = 0; p < 12; p++) for (const ix of EF[p]) EDGE_AT[ix] = p;

// ---------- Cubie move tables, derived from the facelet permutations ----------
// CP[f][p] = source corner whose cubie moves to position p; CO[f][p] = twist added there.
// EP/EO likewise for edges; EO[f][p] = 1 when the incoming edge flips.
const CP = [], CO = [], EP = [], EO = [];
for (let f = 0; f < 6; f++) {
  const perm = FACE_PERM[f], dest = FACE_DEST[f];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let p = 0; p < 8; p++) {
    const q = CORNER_AT[perm[CF[p][0]]];
    cp[p] = q;
    co[p] = CF[p].indexOf(dest[CF[q][0]]);
  }
  for (let p = 0; p < 12; p++) {
    const q = EDGE_AT[perm[EF[p][0]]];
    ep[p] = q;
    eo[p] = dest[EF[q][0]] === EF[p][0] ? 0 : 1;
  }
  CP.push(cp); CO.push(co); EP.push(ep); EO.push(eo);
}
// Compose two quarter-turn tables (apply a, then b) into one table.
function composeTables(aP, aO, bP, bO, mod) {
  const n = aP.length;
  const p = new Array(n), o = new Array(n);
  for (let i = 0; i < n; i++) {
    p[i] = aP[bP[i]];
    o[i] = (aO[bP[i]] + bO[i]) % mod;
  }
  return [p, o];
}
// 18 moves: face f, k = 1..3 quarter turns.
const CP18 = [], CO18 = [], EP18 = [], EO18 = [];
for (let f = 0; f < 6; f++) {
  let cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k < 3; k++) {
    [cp, co] = composeTables(cp, co, CP[f], CO[f], 3);
    [ep, eo] = composeTables(ep, eo, EP[f], EO[f], 2);
    CP18.push(cp.slice()); CO18.push(co.slice()); EP18.push(ep.slice()); EO18.push(eo.slice());
  }
}

// ---------- Facelet string <-> cubie state ----------
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let p = 0; p < 8; p++) {
    let o = 0;
    while (o < 3 && s[CF[p][o]] !== 'U' && s[CF[p][o]] !== 'D') o++;
    if (o === 3) return null;
    const c0 = s[CF[p][o]], c1 = s[CF[p][(o + 1) % 3]], c2 = s[CF[p][(o + 2) % 3]];
    let c = -1;
    for (let q = 0; q < 8; q++) {
      if (FACES[(CF[q][0] / 9) | 0] === c0 && FACES[(CF[q][1] / 9) | 0] === c1 && FACES[(CF[q][2] / 9) | 0] === c2) { c = q; break; }
    }
    if (c < 0 || seenC.has(c)) return null;
    seenC.add(c); cp[p] = c; co[p] = o;
  }
  for (let p = 0; p < 12; p++) {
    const a = s[EF[p][0]], b = s[EF[p][1]];
    let e = -1, o = 0;
    for (let q = 0; q < 12; q++) {
      const f0 = FACES[(EF[q][0] / 9) | 0], f1 = FACES[(EF[q][1] / 9) | 0];
      if (f0 === a && f1 === b) { e = q; o = 0; break; }
      if (f0 === b && f1 === a) { e = q; o = 1; break; }
    }
    if (e < 0 || seenE.has(e)) return null;
    seenE.add(e); ep[p] = e; eo[p] = o;
  }
  return { cp, co, ep, eo };
}
function cubieToFacelets(cube) {
  const out = new Array(54);
  for (let f = 0; f < 6; f++) out[9 * f + 4] = FACES[f]; // centers never move
  for (let p = 0; p < 8; p++) {
    const c = cube.cp[p], o = cube.co[p];
    for (let j = 0; j < 3; j++) out[CF[p][j]] = FACES[(CF[c][(j - o + 3) % 3] / 9) | 0];
  }
  for (let p = 0; p < 12; p++) {
    const e = cube.ep[p], o = cube.eo[p];
    out[EF[p][0]] = FACES[(EF[e][o] / 9) | 0];
    out[EF[p][1]] = FACES[(EF[e][1 - o] / 9) | 0];
  }
  return out.join('');
}

// ---------- Apply moves, solved check, inverse ----------
function applyMove(cube, m) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = cube.cp[CP18[m][i]]; co[i] = (cube.co[CP18[m][i]] + CO18[m][i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = cube.ep[EP18[m][i]]; eo[i] = (cube.eo[EP18[m][i]] + EO18[m][i]) % 2; }
  return { cp, co, ep, eo };
}
function applySeq(cube, seq) {
  let s = cube;
  for (const m of seq) s = applyMove(s, m);
  return s;
}
function isSolved(cube) {
  for (let i = 0; i < 8; i++) if (cube.cp[i] !== i || cube.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (cube.ep[i] !== i || cube.eo[i] !== 0) return false;
  return true;
}
function inverseCube(cube) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[cube.cp[i]] = i; co[cube.cp[i]] = (3 - cube.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[cube.ep[i]] = i; eo[cube.ep[i]] = cube.eo[i]; }
  return { cp, co, ep, eo };
}

// ---------- Part 2: coordinates, coordinate move tables, pruning tables ----------

// Combinatorics: factorials, binomials, Lehmer codes, colex combination indices.
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push(new Array(13).fill(0));
  for (let k = 0; k <= n; k++) CNK[n][k] = (k === 0 || k === n) ? 1 : CNK[n - 1][k - 1] + CNK[n - 1][k];
}
function permIndex(arr) {
  let idx = 0;
  const n = arr.length;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}
function permFromIndex(idx, n) {
  const items = [];
  for (let i = 0; i < n; i++) items.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0;
    idx -= q * f;
    out[i] = items.splice(q, 1)[0];
  }
  return out;
}
function combIndex(pos) {
  let idx = 0;
  for (let i = 0; i < pos.length; i++) idx += CNK[pos[i]][i + 1];
  return idx;
}
function combFromIndex(idx, k, n) {
  const out = new Array(k);
  let x = n - 1;
  for (let i = k - 1; i >= 0; i--) {
    while (CNK[x][i + 1] > idx) x--;
    out[i] = x;
    idx -= CNK[x][i + 1];
    x--;
  }
  return out;
}

// ---------- Coordinates (Kociemba) ----------
function twistOf(c) {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + c.co[i];
  return t;
}
function flipOf(c) {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + c.eo[i];
  return f;
}
function sliceOf(c) {
  const pos = [];
  for (let p = 0; p < 12; p++) if (c.ep[p] >= 8) pos.push(p);
  return combIndex(pos);
}
function cpermOf(c) { return permIndex(c.cp); }
function epermOf(c) { return permIndex(c.ep.slice(0, 8)); } // UD edges; valid in G1
function spermOf(c) { return permIndex(c.ep.slice(8, 12).map((e) => e - 8)); }
function cornerParity(c) {
  let inv = 0;
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (c.cp[j] < c.cp[i]) inv++;
  return inv & 1;
}
function edgeParity(c) {
  let inv = 0;
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) if (c.ep[j] < c.ep[i]) inv++;
  return inv & 1;
}
// Corner U-side arrangement: U-perm (24) * 70 + combination of cubies in U (70).
function cUOf(c) {
  const uCubies = [];
  for (let p = 0; p < 4; p++) uCubies.push(c.cp[p]);
  const sorted = [...uCubies].sort((a, b) => a - b);
  const rel = uCubies.map((v) => sorted.indexOf(v));
  return permIndex(rel) * 70 + combIndex(sorted);
}
function dCornerParity(c) {
  const dCubies = [];
  for (let p = 4; p < 8; p++) dCubies.push(c.cp[p]);
  const sorted = [...dCubies].sort((a, b) => a - b);
  const rel = dCubies.map((v) => sorted.indexOf(v));
  let inv = 0;
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (rel[j] < rel[i]) inv++;
  return inv & 1;
}
// C1/C2 combined coordinate: corner U-side arrangement (24*70) x D-parity (2).
function c12Of(c) { return cUOf(c) * 2 + dCornerParity(c); }
// Edge U/D-side arrangements: U-perm (24) * 70 + combination of UD edges in U / in D.
function u2dOf(c) {
  const uEdges = [];
  for (let p = 0; p < 4; p++) uEdges.push(c.ep[p]);
  const sorted = [...uEdges].sort((a, b) => a - b);
  const rel = uEdges.map((v) => sorted.indexOf(v));
  return permIndex(rel) * 70 + combIndex(sorted);
}
function u2fOf(c) {
  const dEdges = [];
  for (let p = 4; p < 8; p++) dEdges.push(c.ep[p]);
  const sorted = [...dEdges].sort((a, b) => a - b);
  const rel = dEdges.map((v) => sorted.indexOf(v));
  return permIndex(rel) * 70 + combIndex(sorted);
}

// ---------- Representative cubes (one per coordinate value) ----------
function baseCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function cubeFromTwist(t) {
  const c = baseCube();
  let sum = 0;
  for (let i = 0; i < 7; i++) { c.co[i] = t % 3; sum += c.co[i]; t = (t / 3) | 0; }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
function cubeFromFlip(f) {
  const c = baseCube();
  let sum = 0;
  for (let i = 0; i < 11; i++) { c.eo[i] = f % 2; sum += c.eo[i]; f = (f / 2) | 0; }
  c.eo[11] = sum % 2;
  return c;
}
function cubeFromSlice(s) {
  const c = baseCube();
  const pos = combFromIndex(s, 4, 12);
  const sliceSet = new Set(pos);
  let ui = 0, si = 0;
  for (let p = 0; p < 12; p++) {
    if (sliceSet.has(p)) c.ep[p] = 8 + si++;
    else c.ep[p] = ui++;
  }
  return c;
}
function cubeFromCperm(v) {
  const c = baseCube();
  c.cp = permFromIndex(v, 8);
  return c;
}
function cubeFromEperm(v) {
  const c = baseCube();
  const ud = permFromIndex(v, 8);
  for (let p = 0; p < 8; p++) c.ep[p] = ud[p];
  return c;
}
function cubeFromSperm(v) {
  const c = baseCube();
  const sp = permFromIndex(v, 4);
  for (let p = 0; p < 4; p++) c.ep[8 + p] = 8 + sp[p];
  return c;
}
function cubeFromC12(x) {
  const c = baseCube();
  const cU = (x / 2) | 0, dPar = x % 2;
  const uPerm = (cU / 70) | 0, comb = cU % 70;
  const uCubies = combFromIndex(comb, 4, 8);
  const uOrder = permFromIndex(uPerm, 4);
  for (let p = 0; p < 4; p++) c.cp[p] = uCubies[uOrder[p]];
  const uSet = new Set(uCubies);
  const dCubies = [];
  for (let q = 0; q < 8; q++) if (!uSet.has(q)) dCubies.push(q);
  const dOrder = dPar === 1 ? [1, 0, 2, 3] : [0, 1, 2, 3];
  for (let p = 0; p < 4; p++) c.cp[4 + p] = dCubies[dOrder[p]];
  return c;
}

// ---------- Coordinate move tables ----------
const ALL18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U,U2,U',R2,D,D2,D',L2,F2,B2
function buildCoordMove(size, repFn, coordFn, moves) {
  const table = new Uint16Array(size * moves.length);
  for (let v = 0; v < size; v++) {
    const cube = repFn(v);
    for (let mi = 0; mi < moves.length; mi++) table[v * moves.length + mi] = coordFn(applyMove(cube, moves[mi]));
  }
  return table;
}
const TW_MV = buildCoordMove(2187, cubeFromTwist, twistOf, ALL18);
const FL_MV = buildCoordMove(2048, cubeFromFlip, flipOf, ALL18);
const SL_MV = buildCoordMove(495, cubeFromSlice, sliceOf, ALL18);
const CP_MV = buildCoordMove(40320, cubeFromCperm, cpermOf, MOVES2);
const EP_MV = buildCoordMove(40320, cubeFromEperm, epermOf, MOVES2);
const SP_MV = buildCoordMove(24, cubeFromSperm, spermOf, MOVES2);

// ---------- BFS pruning tables ----------
function bfsFlat(size, nMoves, moveTable, start = 0) {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  table[start] = 0;
  queue[0] = start;
  let head = 0, tail = 1, maxDepth = 0;
  while (head < tail) {
    const cur = queue[head++];
    const nd = table[cur] + 1;
    const base = cur * nMoves;
    for (let mi = 0; mi < nMoves; mi++) {
      const nxt = moveTable[base + mi];
      if (table[nxt] === 255) {
        table[nxt] = nd;
        if (nd > maxDepth) maxDepth = nd;
        queue[tail++] = nxt;
      }
    }
  }
  return { table, maxDepth, filled: tail };
}
function bfsPair(sizeA, sizeB, nMoves, moveA, moveB, start = 0) {
  const size = sizeA * sizeB;
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  table[start] = 0;
  queue[0] = start;
  let head = 0, tail = 1, maxDepth = 0;
  while (head < tail) {
    const cur = queue[head++];
    const nd = table[cur] + 1;
    const a = (cur / sizeB) | 0, b = cur % sizeB;
    const baseA = a * nMoves, baseB = b * nMoves;
    for (let mi = 0; mi < nMoves; mi++) {
      const nxt = moveA[baseA + mi] * sizeB + moveB[baseB + mi];
      if (table[nxt] === 255) {
        table[nxt] = nd;
        if (nd > maxDepth) maxDepth = nd;
        queue[tail++] = nxt;
      }
    }
  }
  return { table, maxDepth, filled: tail };
}
// Note on C1/C2 (corner U-side projection, 24*70*2): it is a NON-CLOSED
// projection of the corner permutation, so it has no valid incremental move
// table (two states with the same projection can move to different
// projections). Its correct projection depth never exceeds the CP depth
// (the projection's min over all preimages is <= the state's own distance),
// so it adds nothing to h2 beyond CP and is left out of the search.
const TW_SL = bfsPair(2187, 495, 18, TW_MV, SL_MV, 494);
const FL_SL = bfsPair(2048, 495, 18, FL_MV, SL_MV, 494);
const PR_CP = bfsFlat(40320, 10, CP_MV);
const PR_EP = bfsFlat(40320, 10, EP_MV);
const PR_SP = bfsFlat(24, 10, SP_MV);
const SP_CP = bfsPair(24, 40320, 10, SP_MV, CP_MV);
const SP_EP = bfsPair(24, 40320, 10, SP_MV, EP_MV);

// ---------- Heuristics (admissible lower bounds) ----------
function h1FromCoords(t, f, s) {
  const a = TW_SL.table[t * 495 + s];
  const b = FL_SL.table[f * 495 + s];
  return a > b ? a : b;
}
function h2FromCoords(cp, ep, sp) {
  let h = PR_CP.table[cp];
  const e = PR_EP.table[ep]; if (e > h) h = e;
  const s = PR_SP.table[sp]; if (s > h) h = s;
  const sc = SP_CP.table[sp * 40320 + cp]; if (sc > h) h = sc;
  const se = SP_EP.table[sp * 40320 + ep]; if (se > h) h = se;
  return h;
}
function h1(cube) { return h1FromCoords(twistOf(cube), flipOf(cube), sliceOf(cube)); }
function h2(cube) { return h2FromCoords(cpermOf(cube), epermOf(cube), spermOf(cube)); }

// ---------- Part 3: two-phase search (single axis) ----------

// Shared node budget (per cube). Every DFS node increments used.
function makeBudget(cap) { return { used: 0, cap }; }

// Phase 1: IDA* collecting up to maxSolutions solutions with minDepth <= d1 <= maxDepth.
// Move pruning: never the same face twice; after a move on the second face of an
// opposite pair (D/L/B), the first face of the pair is excluded (commutation symmetry).
function phase1Collect(cube, maxSolutions, minDepth, maxDepth, budget) {
  const t0 = twistOf(cube), f0 = flipOf(cube), s0 = sliceOf(cube);
  const h0 = h1FromCoords(t0, f0, s0);
  const solutions = [];
  let aborted = false;
  const startLimit = Math.max(minDepth, h0);
  for (let limit = startLimit; limit <= maxDepth && solutions.length < maxSolutions && !aborted; limit++) {
    const path = [];
    dfs(t0, f0, s0, 0, limit, 6, path);
  }
  function dfs(t, f, s, depth, limit, lastFace, path) {
    if (aborted || solutions.length >= maxSolutions) return;
    budget.used++;
    if (budget.used >= budget.cap) { aborted = true; return; }
    const h = h1FromCoords(t, f, s);
    if (depth + h > limit) return;
    if (depth === limit) {
      if (h === 0) solutions.push([...path]);
      return;
    }
    for (let face = 0; face < 6; face++) {
      if (face === lastFace) continue;
      if (lastFace !== 6 && lastFace >= 3 && face === lastFace - 3) continue;
      for (let k = 0; k < 3; k++) {
        const m = face * 3 + k;
        path.push(m);
        dfs(TW_MV[t * 18 + m], FL_MV[f * 18 + m], SL_MV[s * 18 + m], depth + 1, limit, face, path);
        path.pop();
        if (aborted || solutions.length >= maxSolutions) return;
      }
    }
  }
  return { solutions, aborted };
}

// Phase 2: IDA* for the shortest phase-2 solution of a G1 state.
// localCap = max nodes for this call; budget = shared per-cube budget.
function phase2Solve(g1, budget, localCap) {
  const cp0 = cpermOf(g1), ep0 = epermOf(g1), sp0 = spermOf(g1);
  const h0 = h2FromCoords(cp0, ep0, sp0);
  let found = null;
  let aborted = false;
  const startUsed = budget.used;
  for (let limit = h0; limit <= 22 && !found && !aborted; limit++) {
    const path = [];
    dfs(cp0, ep0, sp0, 0, limit, 6, path);
  }
  function dfs(cp, ep, sp, depth, limit, lastFace, path) {
    if (aborted || found) return;
    budget.used++;
    if (budget.used >= budget.cap || budget.used - startUsed > localCap) { aborted = true; return; }
    const h = h2FromCoords(cp, ep, sp);
    if (depth + h > limit) return;
    if (depth === limit) {
      if (h === 0) found = [...path];
      return;
    }
    for (let mi = 0; mi < 10; mi++) {
      const m = MOVES2[mi];
      const face = (m / 3) | 0;
      if (face === lastFace) continue;
      if (lastFace !== 6 && lastFace >= 3 && face === lastFace - 3) continue;
      path.push(m);
      dfs(CP_MV[cp * 10 + mi], EP_MV[ep * 10 + mi], SP_MV[sp * 10 + mi], depth + 1, limit, face, path);
      path.pop();
      if (aborted || found) return;
    }
  }
  return { moves: found, aborted };
}

// Solve one cube (single axis): phase 1 (d1<=12, up to 300) + phase 2 per
// candidate (sorted by d1+h2, 1.2M nodes each, 8M nodes per cube); if the best
// total is null or >19, a second pass at d1=13 (up to 60 candidates).
function solveCube(cube) {
  const budget = makeBudget(8000000);
  let best = null;
  const tryCandidates = (solutions) => {
    const cands = solutions.map((moves) => {
      const g1 = applySeq(cube, moves);
      return { moves, g1, d1: moves.length, h2: h2(g1) };
    });
    cands.sort((a, b) => (a.d1 + a.h2) - (b.d1 + b.h2));
    for (const cand of cands) {
      if (best && cand.d1 + cand.h2 >= best.total) break;
      if (budget.used >= budget.cap) break;
      const p2 = phase2Solve(cand.g1, budget, 1200000);
      if (p2.moves) {
        const total = cand.d1 + p2.moves.length;
        if (!best || total < best.total) best = { moves: [...cand.moves, ...p2.moves], total };
      }
    }
  };
  const p1 = phase1Collect(cube, 300, 0, 12, budget);
  tryCandidates(p1.solutions);
  if ((!best || best.total > 19) && budget.used < budget.cap) {
    const p1b = phase1Collect(cube, 60, 13, 13, budget);
    tryCandidates(p1b.solutions);
  }
  if (best && !isSolved(applySeq(cube, best.moves))) {
    console.error('solveCube: replay verification failed, discarding solution');
    return null;
  }
  return best;
}

// ---------- Part 4: multi-axis wrapper ----------
const FACE_NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function faceWithNormal(n) {
  for (let f = 0; f < 6; f++) {
    const nn = FACE_NORMALS[f];
    if (nn[0] === n[0] && nn[1] === n[1] && nn[2] === n[2]) return f;
  }
  return -1;
}
// Build a cube rotation from its inverse rotation function rotInv.
// perm[j] = original facelet providing the sticker for rotated facelet j.
// faceMap[f] = original face for rotated face f (same amount, same turn sense).
// relabel[c] = the label a sticker of color c gets in the rotated frame
// (the faces are renamed by the rotation, so colors must be relabelled for
// fromFacelets to accept the rotated string).
function makeRotation(rotInv) {
  const perm = new Array(54);
  for (let j = 0; j < 54; j++) {
    const g = GEOM[j];
    const p2 = rotInv(g.p[0], g.p[1], g.p[2]);
    const n2 = rotInv(g.n[0], g.n[1], g.n[2]);
    perm[j] = GEOM_KEY.get(p2.join(',') + '|' + n2.join(','));
  }
  const faceMap = new Array(6);
  for (let f = 0; f < 6; f++) {
    const n = rotInv(FACE_NORMALS[f][0], FACE_NORMALS[f][1], FACE_NORMALS[f][2]);
    faceMap[f] = faceWithNormal(n);
  }
  // forwardMap[original face] = rotated face (inverse of faceMap).
  const forwardMap = new Array(6);
  for (let f = 0; f < 6; f++) forwardMap[faceMap[f]] = f;
  const relabel = {};
  for (let f = 0; f < 6; f++) relabel[FACES[f]] = FACES[forwardMap[f]];
  return { perm, faceMap, relabel };
}
// Orientation 1: rotate about the x-axis (R-L) so old F becomes new U.
//   R1(x,y,z) = (x,z,-y); inverse R1^{-1}(x,y,z) = (x,-z,y).
// Orientation 2: rotate about the z-axis (F-B) so old R becomes new U.
//   R2(x,y,z) = (-y,x,z); inverse R2^{-1}(x,y,z) = (y,-x,z).
const ROT1 = makeRotation((x, y, z) => [x, -z, y]);
const ROT2 = makeRotation((x, y, z) => [y, -x, z]);
const ROT0 = { perm: Array.from({ length: 54 }, (_, i) => i), faceMap: [0, 1, 2, 3, 4, 5], relabel: { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' } };

function rotateFacelets(s, rot) {
  const out = new Array(54);
  for (let j = 0; j < 54; j++) out[j] = rot.relabel[s[rot.perm[j]]];
  return out.join('');
}
function mapMovesBack(moves, faceMap) {
  return moves.map((m) => faceMap[(m / 3) | 0] * 3 + (m % 3));
}
function invertMoves(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i], f = (m / 3) | 0, k = m % 3;
    out.push(f * 3 + (k === 0 ? 2 : k === 1 ? 1 : 0));
  }
  return out;
}

// Solve one cube in 3 orientations; keep the shortest replay-verified solution.
// If useInverse, also solve the inverse cube per orientation (6 draws total).
// A candidate only counts if its mapped-back moves solve the ORIGINAL cube.
function solveCubeMulti(cube, useInverse = false) {
  let best = null;
  const consider = (moves) => {
    if (moves && isSolved(applySeq(cube, moves))) {
      if (!best || moves.length < best.moves.length) best = { moves, total: moves.length };
    }
  };
  for (const ori of [ROT0, ROT1, ROT2]) {
    const rotFaces = rotateFacelets(cubieToFacelets(cube), ori);
    const rotCube = fromFacelets(rotFaces);
    if (!rotCube) continue;
    const sol = solveCube(rotCube);
    if (sol) consider(mapMovesBack(sol.moves, ori.faceMap));
    if (useInverse) {
      const solInv = solveCube(inverseCube(rotCube));
      if (solInv) consider(mapMovesBack(invertMoves(solInv.moves), ori.faceMap));
    }
  }
  return best;
}

// Inverse stretch: verified 2 Dec on all 10 practice cubes (1 cube improved,
// i005 19 -> 18 moves). ENABLED in this build: each cube is solved in
// 3 orientations plus its inverse per orientation (6 draws total).
// Measured practice score 651,905, wall ~34 s of the 60 s budget.
const USE_INVERSE_STRETCH = true;

// ---------- main: single-axis entry point ----------
// Reads $MAKEFUN_INPUT_DIR/<id>/cube.txt, writes $MAKEFUN_OUTPUT_DIR/<id>/solution.txt.
function main() {
  const ids = readdirSync(IN, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  for (const id of ids) {
    let cubeTxt;
    try {
      cubeTxt = readFileSync(join(IN, id, 'cube.txt'), 'utf8').trim();
    } catch {
      continue;
    }
    const cube = fromFacelets(cubeTxt);
    let out = '';
    if (cube) {
      const best = solveCubeMulti(cube, USE_INVERSE_STRETCH);
      if (best) out = best.moves.map(MN).join(' ');
      else console.error(`no solution for ${id}`);
    } else {
      console.error(`invalid cube.txt for ${id}`);
    }
    mkdirSync(join(OUT, id), { recursive: true });
    writeFileSync(join(OUT, id, 'solution.txt'), out);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

export { MN, CP, CO, EP, EO, CP18, CO18, EP18, EO18, fromFacelets, cubieToFacelets, applyMove, applySeq, isSolved, inverseCube, MOVES2, twistOf, flipOf, sliceOf, cpermOf, epermOf, spermOf, cornerParity, edgeParity, cUOf, c12Of, u2dOf, u2fOf, h1, h2, h1FromCoords, h2FromCoords, TW_SL, FL_SL, PR_CP, PR_EP, PR_SP, SP_CP, SP_EP, TW_MV, FL_MV, SL_MV, CP_MV, EP_MV, SP_MV, cubeFromTwist, cubeFromFlip, cubeFromSlice, cubeFromCperm, cubeFromEperm, cubeFromSperm, cubeFromC12, solveCube, phase1Collect, phase2Solve, solveCubeMulti, rotateFacelets, mapMovesBack, invertMoves, makeRotation, ROT0, ROT1, ROT2 };
