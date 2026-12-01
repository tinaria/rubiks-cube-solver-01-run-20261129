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
function sliceEncode(s) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (s.ep[i] >= 8) pos.push(i);
  return comb(pos[0], 1) + comb(pos[1], 2) + comb(pos[2], 3) + comb(pos[3], 4);
}

function sliceState(v) {
  const s = identityState();
  const pos = [];
  let rest = v;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (comb(p + 1, k) <= rest) p++;
    pos.unshift(p);
    rest -= comb(p, k);
  }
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
