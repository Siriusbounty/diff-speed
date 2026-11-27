// diff-speed-01: a faster drop-in for makefun-diff 1.0.0.
//
// Independent implementation of the rule stated in the kit's RULES.txt and in the
// header of the house baseline's vendor/makefun-diff/index.js (which this code does
// not copy): lines split after every '\n' only; common prefix, then common suffix,
// trimmed; between them Myers's greedy search keeping on each diagonal the furthest
// point and preferring deletion over insertion on ties; then the patch format with
// 3 kept lines of context, hunks merging runs at most 6 kept lines apart, '%' after
// a line that ends its text with no newline, and identical texts as the first line
// alone.
//
// Speed comes from (a) interning each distinct line to a small integer id, so the
// search compares ints instead of strings, (b) a Myers search over Int32Array V
// rows with no per-step allocation (the reference builds a linked list of path
// objects), keeping the full V history so the exact greedy path is recovered by
// backtracking with the same tie-break, and (c) fast line splitting with indexOf.
//
// Deterministic: no clock, no randomness, no state kept between cases; every
// run(input) builds its own interning map and V rows.

/** Marker for an unreachable diagonal: larger than any line count, so the bounds
 *  checks below reject it without a separate definedness test. */
const UNDEF = 1e9;

/** Ops in an edit script's runs. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its '\n' (the last one without, when the text does
 *  not end in one). The empty text has no lines; '\n' has one, an empty line. */
function tokenize(text) {
  const lines = [];
  let start = 0;
  for (;;) {
    const idx = text.indexOf('\n', start);
    if (idx === -1) {
      if (start < text.length) lines.push(text.slice(start));
      return lines;
    }
    lines.push(text.slice(start, idx + 1));
    start = idx + 1;
  }
}

/**
 * The edit script of the middle slices as runs [kind, count] in order, by the
 * header's rule. ai/bi are the interned line ids of the two slices.
 * Returns the runs; the caller adds the trimmed prefix/suffix KEEP runs.
 *
 * Forward pass: V[d] is an Int32Array of length d+3 holding, at indices 1..d+1,
 * the furthest old-lines-consumed x on each diagonal k = -d, -d+2, ..., d (index
 * j+1 holds k = 2j-d); indices 0 and d+2 are UNDEF padding so both neighbours of
 * every diagonal read in bounds. A diagonal's x is the max of the deletion
 * candidate (V[d-1][k-1]+1, valid while it consumes another old line) and the
 * insertion candidate (V[d-1][k+1], valid while it consumes another new line);
 * the value is the same whichever wins a tie, so the forward pass takes the max
 * and the backtrack below re-applies the deletion-preferred tie-break. After
 * the move, the snake follows equal lines as far as it goes. The first
 * (d, k) whose snake reaches both ends is the script, k scanned upward as in
 * the reference.
 *
 * The id arrays carry a sentinel past their end (ai[N] = -1, bi[M] = -2, both
 * distinct from every real id, which is >= 0, and from each other), so a snake
 * stops by itself at either end with no bounds check: past its end an array
 * reads its sentinel, which equals no id on the other side.
 *
 * The V rows are pooled across cases: every entry of a row is rewritten each
 * time the row is used, so reusing a row is exact, and it keeps a run from
 * allocating tens of megabytes of short-lived rows per case.
 */
const _rows = [];
function _row(d) {
  let r = _rows[d];
  if (r === undefined || r.length < d + 3) {
    r = new Int32Array(d + 3);
    _rows[d] = r;
  }
  return r;
}

function editRuns(ai, bi) {
  const N = ai.length - 1;
  const M = bi.length - 1;
  // d = 0: the snake from (0, 0); the sentinels stop it at either end.
  let x = 0;
  while (ai[x] === bi[x]) x++;
  let cur = _row(0);
  cur[0] = UNDEF;
  cur[1] = x;
  cur[2] = UNDEF;
  let D = 0;
  if (x !== N || x !== M) {
    const maxEdit = N + M;
    outer: for (let d = 1; d <= maxEdit; d++) {
      const prev = _row(d - 1);
      cur = _row(d);
      cur[0] = UNDEF;
      cur[d + 2] = UNDEF;
      // Sliding window, two diagonals per step: a pair reads prev[j], prev[j+1]
      // and prev[j+2] once between them, so each row entry is read once.
      let v1 = prev[0];
      let j = 0;
      let k = -d;
      for (; j + 1 <= d; j += 2, k += 4) {
        const v2 = prev[j + 1];
        const v3 = prev[j + 2];
        let delX = v1 < N ? v1 + 1 : -1;
        let insX = v2 - k <= M ? v2 : -1;
        let xx = delX >= insX ? delX : insX;
        if (xx < 0) {
          cur[j + 1] = UNDEF;
        } else {
          let yy = xx - k;
          while (ai[xx] === bi[yy]) {
            xx++;
            yy++;
          }
          cur[j + 1] = xx;
          if (xx === N && yy === M) {
            D = d;
            break outer;
          }
        }
        const k2 = k + 2;
        delX = v2 < N ? v2 + 1 : -1;
        insX = v3 - k2 <= M ? v3 : -1;
        xx = delX >= insX ? delX : insX;
        if (xx < 0) {
          cur[j + 2] = UNDEF;
        } else {
          let yy = xx - k2;
          while (ai[xx] === bi[yy]) {
            xx++;
            yy++;
          }
          cur[j + 2] = xx;
          if (xx === N && yy === M) {
            D = d;
            break outer;
          }
        }
        v1 = v3;
      }
      if (j <= d) {
        // The tail diagonal when d is even (an odd count of diagonals).
        const v2 = prev[j + 1];
        const delX = v1 < N ? v1 + 1 : -1;
        const insX = v2 - k <= M ? v2 : -1;
        let xx = delX >= insX ? delX : insX;
        if (xx < 0) {
          cur[j + 1] = UNDEF;
        } else {
          let yy = xx - k;
          while (ai[xx] === bi[yy]) {
            xx++;
            yy++;
          }
          cur[j + 1] = xx;
          if (xx === N && yy === M) {
            D = d;
            break outer;
          }
        }
      }
    }
    if (D === 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  }

  // Backtrack from (D, N-M), re-applying the deletion-preferred tie-break at
  // each depth, to recover the exact path the forward pass took.
  const revKind = [];
  const revSnake = [];
  let d = D;
  let k = N - M;
  let xEnd = _row(D)[((k + D) / 2) + 1];
  for (; d >= 1; d--) {
    const j = (k + d) / 2;
    const prev = _row(d - 1);
    const v1 = prev[j];
    const v2 = prev[j + 1];
    const delX = v1 < N ? v1 + 1 : -1;
    const insX = v2 - k <= M ? v2 : -1;
    let isDel;
    let xPre;
    if (delX >= insX) {
      isDel = true;
      xPre = delX;
    } else {
      isDel = false;
      xPre = insX;
    }
    revKind.push(isDel ? DELETE : INSERT);
    revSnake.push(xEnd - xPre);
    xEnd = isDel ? xPre - 1 : xPre;
    k = isDel ? k - 1 : k + 1;
  }
  // The d = 0 snake: what the backtrack stopped at.
  const snake0 = xEnd;

  const runs = [];
  if (snake0 > 0) runs.push([KEEP, snake0]);
  for (let i = revKind.length - 1; i >= 0; i--) {
    const kind = revKind[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1]++;
    else runs.push([kind, 1]);
    const sn = revSnake[i];
    if (sn > 0) runs.push([KEEP, sn]);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and '%' on a line
 *  of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // Intern lines to ids shared by both texts: equal lines get equal ids, so the
  // search compares integers. The string arrays stay for the patch output.
  const ids = new Map();
  let nextId = 0;
  const ai = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const s = a[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = nextId++;
      ids.set(s, id);
    }
    ai[i] = id;
  }
  const bi = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    const s = b[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = nextId++;
      ids.set(s, id);
    }
    bi[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && ai[prefix] === bi[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ai[n - 1 - suffix] === bi[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  // The middle slices, copied with their sentinels (see editRuns).
  const nMid = n - suffix - prefix;
  const mMid = m - suffix - prefix;
  const aiMid = new Int32Array(nMid + 1);
  aiMid.set(ai.subarray(prefix, n - suffix));
  aiMid[nMid] = -1;
  const biMid = new Int32Array(mMid + 1);
  biMid.set(bi.subarray(prefix, m - suffix));
  biMid[mMid] = -2;
  const mid = editRuns(aiMid, biMid);
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept
  // lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    const kind = r[0];
    const count = r[1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}
