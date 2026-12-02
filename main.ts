// main.ts — v3: two-phase Kociemba solver with a multi-axis wrapper.
// Built from scratch for make.fun's "Build the best Rubik's Cube solver" bounty.
// Every table is derived at startup from cube geometry; the repo ships no lookup data.
// Deterministic: fixed node budgets only, no clock, no randomness, no network.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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

export { MN, CP, CO, EP, EO, CP18, CO18, EP18, EO18, fromFacelets, cubieToFacelets, applyMove, applySeq, isSolved, inverseCube };
