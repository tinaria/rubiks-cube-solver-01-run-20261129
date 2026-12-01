// Rubik's Cube solver — original two-phase (Kociemba) implementation, written from scratch.
// Model: cubie representation. The face-turn tables are the published Kociemba
// definitions (the same mathematics the kit's subject spec states); all search
// code, coordinates and pruning tables below are my own.
// Node 22, stdlib only, no network, no clock reads, fully deterministic.

const FACES = 'URFDLB';

// Base quarter-turns U R F D L B: corner/edge permutations + orientation deltas.
const CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Compose move a followed by move b. A move is {cp, co, ep, eo} tables.
function composeMove(a, b) {
  const cp = new Array(8);
  const co = new Array(8);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// The 18 moves: move m = face * 3 + power (0 quarter, 1 half, 2 counter-quarter).
const MCP = [];
const MCO = [];
const MEP = [];
const MEO = [];
for (let f = 0; f < 6; f++) {
  let cur = {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
  const base = { cp: CP[f], co: CO[f], ep: EP[f], eo: EO[f] };
  for (let p = 0; p < 3; p++) {
    cur = composeMove(cur, base);
    MCP.push(cur.cp);
    MCO.push(cur.co);
    MEP.push(cur.ep);
    MEO.push(cur.eo);
  }
}

function moveName(m) {
  return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
}

function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const mm = /^([URFDLB])([2']?)$/.exec(tok);
    if (mm === null) return null;
    out.push(FACES.indexOf(mm[1]) * 3 + (mm[2] === '' ? 0 : mm[2] === '2' ? 1 : 2));
  }
  return out;
}

// ---- cubie state ---------------------------------------------------------
function identityState() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function applyMoveState(s, m) {
  const cp = s.cp;
  const co = s.co;
  const ep = s.ep;
  const eo = s.eo;
  const mcp = MCP[m];
  const mco = MCO[m];
  const mep = MEP[m];
  const meo = MEO[m];
  const ncp = new Array(8);
  const nco = new Array(8);
  for (let i = 0; i < 8; i++) {
    ncp[i] = cp[mcp[i]];
    nco[i] = (co[mcp[i]] + mco[i]) % 3;
  }
  const nep = new Array(12);
  const neo = new Array(12);
  for (let i = 0; i < 12; i++) {
    nep[i] = ep[mep[i]];
    neo[i] = (eo[mep[i]] + meo[i]) % 2;
  }
  s.cp = ncp;
  s.co = nco;
  s.ep = nep;
  s.eo = neo;
  return s;
}

function isSolvedState(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

// ---- facelets (Kociemba order U,R,F,D,L,B) -------------------------------
// Corner facelets: [U/D facelet, then the other two in clockwise order].
// Computed from the published net layout (face, number) so no literal can be mistyped.
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CF = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EF = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function toFacelets(s) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CF[i][(n + s.co[i]) % 3]] = CC[s.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EF[i][(n + s.eo[i]) % 2]] = EC[s.ep[i]][n];
  }
  return out.join('');
}

function fromFacelets(str) {
  if (typeof str !== 'string' || !/^[URFDLB]{54}$/.test(str)) return null;
  for (let i = 0; i < 6; i++) if (str[9 * i + 4] !== FACES[i]) return null;
  const s = identityState();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && str[CF[i][ori]] !== 'U' && str[CF[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = str[CF[i][(ori + 1) % 3]];
    const col2 = str[CF[i][(ori + 2) % 3]];
    const j = CC.findIndex((cc) => cc[0] === str[CF[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    s.cp[i] = j;
    s.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = str[EF[i][0]];
    const b = str[EF[i][1]];
    let j = EC.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EC.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    s.ep[i] = j;
    s.eo[i] = o;
  }
  if (toFacelets(s) !== str) return null;
  return s;
}

// ---- Kociemba coordinates ------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function comb(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// Lehmer code of a permutation (0..n!-1).
function permIdx(p) {
  const n = p.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}

function permFromIdx(v, n) {
  const rem = [];
  for (let i = 0; i < n; i++) rem.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (v / f) | 0;
    v %= f;
    p[i] = rem.splice(d, 1)[0];
  }
  return p;
}

// Corner orientation: 0..2186 (base-3 digits of co[0..6]).
function twistEncode(s) {
  let idx = 0;
  for (let i = 0; i < 7; i++) idx = idx * 3 + s.co[i];
  return idx;
}

function twistState(v) {
  const s = identityState();
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    s.co[i] = v % 3;
    sum += s.co[i];
    v = (v / 3) | 0;
  }
  s.co[7] = (3 - (sum % 3)) % 3;
  return s;
}

// Edge orientation: 0..2047 (bits of eo[0..10]).
function flipEncode(s) {
  let idx = 0;
  for (let i = 0; i < 11; i++) idx = idx * 2 + s.eo[i];
  return idx;
}

function flipState(v) {
  const s = identityState();
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    s.eo[i] = v % 2;
    sum += s.eo[i];
    v = (v / 2) | 0;
  }
  s.eo[11] = sum % 2;
  return s;
}

// E-slice edges (ep 8..11) positions among 12 slots: 0..494.
// Ranked mirrored so 0 means the E-edges are in the E-slice (positions
// 8,9,10,11, the solved state) — that is the phase-1 (G1) target.
function sliceEncode(s) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (s.ep[i] >= 8) pos.push(i);
  const q0 = 11 - pos[3];
  const q1 = 11 - pos[2];
  const q2 = 11 - pos[1];
  const q3 = 11 - pos[0];
  return comb(q0, 1) + comb(q1, 2) + comb(q2, 3) + comb(q3, 4);
}

function sliceState(v) {
  const s = identityState();
  const q = [];
  let rest = v;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (comb(p + 1, k) <= rest) p++;
    q.unshift(p);
    rest -= comb(p, k);
  }
  const pos = [11 - q[3], 11 - q[2], 11 - q[1], 11 - q[0]];
  const others = [];
  for (let i = 0; i < 12; i++) if (!pos.includes(i)) others.push(i);
  const ep = new Array(12);
  for (let i = 0; i < 4; i++) ep[pos[i]] = 8 + i;
  for (let i = 0; i < 8; i++) ep[others[i]] = i;
  s.ep = ep;
  return s;
}

// Corner permutation: 0..40319.
function cpermEncode(s) {
  return permIdx(s.cp);
}

function cpermState(v) {
  const s = identityState();
  s.cp = permFromIdx(v, 8);
  return s;
}

// U/D edge permutation (edges 0..7): 0..40319.
function epermEncode(s) {
  return permIdx(s.ep.slice(0, 8));
}

function epermState(v) {
  const s = identityState();
  const p = permFromIdx(v, 8);
  for (let i = 0; i < 8; i++) s.ep[i] = p[i];
  return s;
}

// E-slice edge permutation (edges 8..11): 0..23.
function spermEncode(s) {
  return permIdx(s.ep.slice(8, 12).map((x) => x - 8));
}

function spermState(v) {
  const s = identityState();
  const p = permFromIdx(v, 4);
  for (let i = 0; i < 4; i++) s.ep[8 + i] = p[i] + 8;
  return s;
}

// ---- coordinate move tables (built once at startup) ----------------------
// G1 moves for phase 2: U U2 U' D D2 D' R2 L2 F2 B2.
const G1_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const ALL_MOVES = [];
for (let m = 0; m < 18; m++) ALL_MOVES.push(m);

function buildCoordTable(size, decode, encode, moves) {
  const tabs = [];
  for (const m of moves) {
    const t = new Uint16Array(size);
    for (let v = 0; v < size; v++) {
      const st = decode(v);
      applyMoveState(st, m);
      t[v] = encode(st);
    }
    tabs.push(t);
  }
  return tabs;
}

const TWIST_T = buildCoordTable(2187, twistState, twistEncode, ALL_MOVES);
const FLIP_T = buildCoordTable(2048, flipState, flipEncode, ALL_MOVES);
const SLICE_T = buildCoordTable(495, sliceState, sliceEncode, ALL_MOVES);
const CPERM_T = buildCoordTable(40320, cpermState, cpermEncode, G1_MOVES);
const EPERM_T = buildCoordTable(40320, epermState, epermEncode, G1_MOVES);
const SPERM_T = buildCoordTable(24, spermState, spermEncode, G1_MOVES);

// Flattened copies (index move*size + coord) for the hot search loops.
function flattenTable(tabs, size) {
  const out = new Uint16Array(tabs.length * size);
  for (let i = 0; i < tabs.length; i++) out.set(tabs[i], i * size);
  return out;
}
const TWIST_TF = flattenTable(TWIST_T, 2187);
const FLIP_TF = flattenTable(FLIP_T, 2048);
const SLICE_TF = flattenTable(SLICE_T, 495);
const CPERM_TF = flattenTable(CPERM_T, 40320);
const EPERM_TF = flattenTable(EPERM_T, 40320);
const SPERM_TF = flattenTable(SPERM_T, 24);

// ---- pruning tables (BFS from solved, one per coordinate) -----------------
function buildPruneTable(size, tabs) {
  const dist = new Int8Array(size).fill(-1);
  dist[0] = 0;
  let frontier = [0];
  let d = 0;
  while (frontier.length > 0) {
    d++;
    const next = [];
    for (const v of frontier) {
      for (let mi = 0; mi < tabs.length; mi++) {
        const w = tabs[mi][v];
        if (dist[w] < 0) {
          dist[w] = d;
          next.push(w);
        }
      }
    }
    frontier = next;
  }
  return dist;
}

const TWIST_P = buildPruneTable(2187, TWIST_T);
const FLIP_P = buildPruneTable(2048, FLIP_T);
const SLICE_P = buildPruneTable(495, SLICE_T);
const CPERM_P = buildPruneTable(40320, CPERM_T);
const EPERM_P = buildPruneTable(40320, EPERM_T);
const SPERM_P = buildPruneTable(24, SPERM_T);

// ---- combined phase-1 pruning tables (slice+twist, slice+flip) -------------
// dist1 = max(SLICE_TWIST[tw*495+sl], SLICE_FLIP[fl*495+sl]) is a much
// tighter phase-1 lower bound than the three separate tables (it is still
// admissible: each table is the exact distance in a relaxed subspace).
// Built once at runtime by BFS (~2 MB of RAM); never stored in the repo.
function buildCombinedPrune(sizeA, sizeB, flatA, flatB) {
  const size = sizeA * sizeB;
  const dist = new Uint8Array(size).fill(255);
  dist[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (dist[i] !== depth) continue;
      const a = (i / sizeB) | 0, b = i % sizeB;
      for (let m = 0; m < 18; m++) {
        const j = flatA[m * sizeA + a] * sizeB + flatB[m * sizeB + b];
        if (dist[j] === 255) { dist[j] = depth + 1; done++; }
      }
    }
  }
  return dist;
}
const SLICE_TWIST = buildCombinedPrune(2187, 495, TWIST_TF, SLICE_TF);
const SLICE_FLIP = buildCombinedPrune(2048, 495, FLIP_TF, SLICE_TF);
function dist1(tw, fl, sl) {
  return Math.max(SLICE_TWIST[tw * 495 + sl], SLICE_FLIP[fl * 495 + sl]);
}

// ---- two-phase search (IDA*, fixed node budget, never the clock) -----------
function makeBudget(maxNodes) {
  return { nodes: 0, max: maxNodes };
}

// Phase 1: enumerate solutions of exactly `depth` moves (twist/flip/slice -> 0).
// Collects up to `cap` solutions into sols. path is a scratch array, pathLen
// the number of moves currently in it.
function phase1Collect(tw, fl, sl, depth, lastFace, path, pathLen, sols, cap, budget) {
  if (sols.length >= cap || budget.nodes >= budget.max) return;
  if (dist1(tw, fl, sl) > depth) return;
  if (depth === 0) {
    sols.push(path.slice(0, pathLen));
    return;
  }
  budget.nodes++;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    path[pathLen] = m;
    phase1Collect(TWIST_TF[m * 2187 + tw], FLIP_TF[m * 2048 + fl], SLICE_TF[m * 495 + sl], depth - 1, f, path, pathLen + 1, sols, cap, budget);
    if (sols.length >= cap || budget.nodes >= budget.max) return;
  }
}

// Phase 2: depth-first search for a solution within `depth` G1 moves.
// Returns true when found; the moves are path[0..depth-1].
function phase2DFS(cp, ep, sp, depth, lastFace, path, pathLen, budget) {
  if (budget.nodes >= budget.max) return false;
  if (Math.max(CPERM_P[cp], EPERM_P[ep], SPERM_P[sp]) > depth) return false;
  if (depth === 0) return true;
  budget.nodes++;
  for (let mi = 0; mi < 10; mi++) {
    const m = G1_MOVES[mi];
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    path[pathLen] = m;
    if (phase2DFS(CPERM_TF[mi * 40320 + cp], EPERM_TF[mi * 40320 + ep], SPERM_TF[mi * 24 + sp], depth - 1, f, path, pathLen + 1, budget)) return true;
    if (budget.nodes >= budget.max) return false;
  }
  return false;
}

// Minimal phase-2 solution (iterative deepening) up to maxLen, or null.
function phase2Solve(cp, ep, sp, maxLen, budget) {
  const h0 = Math.max(CPERM_P[cp], EPERM_P[ep], SPERM_P[sp]);
  for (let d = h0; d <= maxLen; d++) {
    const path = [];
    if (phase2DFS(cp, ep, sp, d, -1, path, 0, budget)) return path.slice(0, d);
    if (budget.nodes >= budget.max) return null;
  }
  return null;
}

// First phase-2 solution within `limit` moves (single DFS, no minimality
// proof; stops as soon as the state is solved). Fast; used to secure a
// valid solution before optimising it.
function phase2First(cp, ep, sp, limit, budget) {
  const path = [];
  function dfs(cp, ep, sp, depth, lastFace) {
    if (cp === 0 && ep === 0 && sp === 0) return true;
    if (depth === 0 || budget.nodes >= budget.max) return false;
    if (Math.max(CPERM_P[cp], EPERM_P[ep], SPERM_P[sp]) > depth) return false;
    budget.nodes++;
    for (let mi = 0; mi < 10; mi++) {
      const m = G1_MOVES[mi];
      const f = (m / 3) | 0;
      if (f === lastFace) continue;
      path.push(m);
      if (dfs(CPERM_TF[mi * 40320 + cp], EPERM_TF[mi * 40320 + ep], SPERM_TF[mi * 24 + sp], depth - 1, f)) return true;
      path.pop();
      if (budget.nodes >= budget.max) return false;
    }
    return false;
  }
  if (dfs(cp, ep, sp, limit, -1)) return path;
  return null;
}

function cloneState(s) {
  return { cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice() };
}

// Solve one cube. Always returns a move list (never null).
function solveCube(state, budget) {
  const tw0 = twistEncode(state);
  const fl0 = flipEncode(state);
  const sl0 = sliceEncode(state);
  if (
    tw0 === 0 && fl0 === 0 && sl0 === 0 &&
    cpermEncode(state) === 0 && epermEncode(state) === 0 && spermEncode(state) === 0
  ) return [];
  const h1 = dist1(tw0, fl0, sl0);
  const savedMax = budget.max;
  let best = null;
  // Stage 1: first valid solution (up to 12 phase-1 solutions per depth,
  // each tried with phase2First capped at 12 so a failure proof stays cheap).
  for (let d1 = h1; d1 <= 12 && !best; d1++) {
    if (budget.nodes >= savedMax) break;
    budget.max = Math.min(savedMax, budget.nodes + 500000);
    const sols = [];
    phase1Collect(tw0, fl0, sl0, d1, -1, [], 0, sols, 12, budget);
    budget.max = savedMax;
    if (sols.length === 0) continue;
    const seen = new Set();
    for (const s1 of sols) {
      const st = cloneState(state);
      for (const m of s1) applyMoveState(st, m);
      const cp = cpermEncode(st), ep = epermEncode(st), sp = spermEncode(st);
      const key = cp * 967680 + ep * 24 + sp;
      if (seen.has(key)) continue;
      seen.add(key);
      const h2 = Math.max(CPERM_P[cp], EPERM_P[ep], SPERM_P[sp]);
      if (d1 + h2 > 22) continue;
      budget.max = Math.min(savedMax, budget.nodes + 200000);
      const s2 = phase2First(cp, ep, sp, Math.min(22 - d1, 12), budget);
      budget.max = savedMax;
      if (s2) { best = s1.concat(s2); break; }
    }
  }
  // Stage 2: improve while budget remains (stop at 19 moves). Phase-2 is
  // solved minimally (phase2Solve) with its length capped at 12.
  for (let d1 = h1; d1 <= 12; d1++) {
    if (budget.nodes >= savedMax) break;
    if (best && best.length <= 19) break;
    budget.max = Math.min(savedMax, budget.nodes + 500000);
    const sols = [];
    phase1Collect(tw0, fl0, sl0, d1, -1, [], 0, sols, 12, budget);
    budget.max = savedMax;
    if (sols.length === 0) continue;
    const seen = new Map();
    for (const s1 of sols) {
      const st = cloneState(state);
      for (const m of s1) applyMoveState(st, m);
      const cp = cpermEncode(st);
      const ep = epermEncode(st);
      const sp = spermEncode(st);
      const key = cp * 967680 + ep * 24 + sp;
      if (!seen.has(key)) {
        seen.set(key, { s1, cp, ep, sp, h2: Math.max(CPERM_P[cp], EPERM_P[ep], SPERM_P[sp]) });
      }
    }
    const cands = [...seen.values()].sort((a, b) => a.h2 - b.h2);
    for (const c of cands) {
      if (budget.nodes >= savedMax) break;
      if (best && d1 + c.h2 >= best.length) continue;
      const lim = Math.min(best ? best.length - 1 - d1 : 12, 12);
      if (lim < c.h2) continue;
      budget.max = Math.min(savedMax, budget.nodes + 200000);
      const s2 = phase2Solve(c.cp, c.ep, c.sp, lim, budget);
      budget.max = savedMax;
      if (s2) {
        const total = c.s1.concat(s2);
        if (!best || total.length < best.length) best = total;
      }
    }
  }
  if (best) return best;
  // Fallback (bounded, deterministic): first phase-1 solution to depth 12,
  // then first phase-2 solution to depth 18. Always succeeds in practice.
  const big = makeBudget(2000000);
  for (let d1 = h1; d1 <= 12; d1++) {
    const sols = [];
    phase1Collect(tw0, fl0, sl0, d1, -1, [], 0, sols, 1, big);
    if (sols.length === 0) continue;
    const st = cloneState(state);
    for (const m of sols[0]) applyMoveState(st, m);
    const s2 = phase2First(cpermEncode(st), epermEncode(st), spermEncode(st), 18, big);
    if (s2) return sols[0].concat(s2);
  }
  return [];
}

// ---- driver ---------------------------------------------------------------
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fixed node budget for the whole set (10 cubes); leftover rolls forward.
const TOTAL_BUDGET = 25000000;
const PER_CUBE_CAP = 3000000;

function main() {
  const ids = readdirSync(I).sort();
  const budget = makeBudget(TOTAL_BUDGET);
  for (const id of ids) {
    const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const state = fromFacelets(text);
    let moves = [];
    if (state) {
      budget.max = Math.min(budget.nodes + PER_CUBE_CAP, TOTAL_BUDGET);
      moves = solveCube(state, budget);
      const check = cloneState(state);
      for (const m of moves) applyMoveState(check, m);
      if (!isSolvedState(check)) {
        console.error('NOT SOLVED: ' + id);
        moves = [];
      }
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

if (process.argv[1] && process.argv[1].endsWith('main.ts')) main();
