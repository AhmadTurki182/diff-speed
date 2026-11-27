// Fast drop-in for makefun-diff 1.0.0: byte-identical patches, much less CPU.
//
// The algorithm is the reference's own Myers greedy search, with its exact
// tie-break (a deletion wins when a deletion and an insertion reach the same
// point), no edge-diagonal pruning, and a snake after every move. The speed
// comes from the implementation, not a different script:
//   - every distinct line is interned once to an integer id, so the search
//     compares integers instead of strings;
//   - the search keeps one integer per diagonal (the furthest old line
//     reached), in typed arrays, instead of a linked list of path objects;
//   - every diagonal's furthest point is kept (one row per edit count) so the
//     exact script is rebuilt by walking the rows backwards.
// The patch writer is the reference's, unchanged in behaviour.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
export function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/** Both texts' lines as integer ids, one id per distinct line (a shared map, so equal lines share an id). */
function intern(oldLines, newLines) {
  const map = new Map();
  const a = new Int32Array(oldLines.length);
  const b = new Int32Array(newLines.length);
  let next = 0;
  for (let i = 0; i < oldLines.length; i++) {
    const s = oldLines[i];
    let id = map.get(s);
    if (id === undefined) {
      id = next++;
      map.set(s, id);
    }
    a[i] = id;
  }
  for (let i = 0; i < newLines.length; i++) {
    const s = newLines[i];
    let id = map.get(s);
    if (id === undefined) {
      id = next++;
      map.set(s, id);
    }
    b[i] = id;
  }
  return { a, b };
}

/**
 * The runs of the edit script of a into b: [{ kind, count }], in order.
 * a and b are Int32Arrays of line ids. The search is the reference's Myers
 * greedy search; rows[d] holds, for every diagonal k of d edits, the furthest
 * old line reached after d edits and its snake, so the script is rebuilt by
 * walking the rows backwards with the same tie-break.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  // A furthest point is an old-line count, 0..n (n <= 40000 in this
  // competition's cases), so 16 bits hold it; fall back to 32 bits if not.
  const RowArray = n < 65534 ? Uint16Array : Int32Array;
  const NO_PATH = n < 65534 ? 0xffff : -1;
  const maxEdit = n + m;
  const rows = [];
  // d = 0: the snake from the first lines. Row d holds diagonal k at k + d + 2
  // (two spare slots each side, pre-filled NO_PATH, so edge reads stay in range).
  let row = new RowArray(5).fill(NO_PATH);
  let x = 0;
  while (x < n && x < m && a[x] === b[x]) x++;
  row[2] = x;
  rows.push(row);
  if (x >= n && x >= m) return [];
  let prev = row;
  let D = -1;
  let kF = 0;
  outer: for (let d = 1; d <= maxEdit; d++) {
    const cur = new RowArray(2 * d + 5).fill(NO_PATH);
    // Prev row index of diagonal j is j + d + 1. For diagonal k the deletion
    // comes from k - 1 (index k + d) and the insertion from k + 1 (k + d + 2);
    // the current row writes diagonal k at k + d + 2. All three step by 2.
    let iR = 0;
    let iA = 2;
    let iC = 2;
    for (let k = -d; k <= d; k += 2) {
      const xr = prev[iR];
      const xa = prev[iA];
      const canR = xr !== NO_PATH && xr < n;
      const canA = xa !== NO_PATH && xa - (k + 1) < m;
      if (canR || canA) {
        // The reference's tie-break: the move further into the old text,
        // and the deletion when both reach one point (xr + 1 >= xa).
        let xx;
        if (canR && (!canA || xr + 1 >= xa)) xx = xr + 1;
        else xx = xa;
        let yy = xx - k;
        while (xx < n && yy < m && a[xx] === b[yy]) {
          xx++;
          yy++;
        }
        cur[iC] = xx;
        if (xx >= n && yy >= m) {
          D = d;
          kF = k;
          rows.push(cur);
          break outer;
        }
      }
      iR += 2;
      iA += 2;
      iC += 2;
    }
    rows.push(cur);
    prev = cur;
  }
  // Walk the rows backwards from (D, kF) at (n, m). The runs come out in
  // reverse; same-kind neighbours merge, as the reference's path does.
  const rev = [];
  const pushRev = (kind, count) => {
    const last = rev[rev.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else rev.push({ kind, count });
  };
  let d = D;
  let k = kF;
  x = n;
  let y = m;
  while (d > 0) {
    const prow = rows[d - 1];
    const xr = prow[k + d];
    const xa = prow[k + d + 2];
    const canR = xr !== NO_PATH && xr < n;
    const canA = xa !== NO_PATH && xa - (k + 1) < m;
    let del;
    if (canR && (!canA || xr + 1 >= xa)) del = true;
    else del = false;
    let tx;
    let ty;
    if (del) {
      tx = xr + 1;
      ty = tx - k;
    } else {
      tx = xa;
      ty = tx - k;
    }
    const s = x - tx;
    if (s > 0) pushRev(KEEP, s);
    if (del) {
      pushRev(DELETE, 1);
      x = tx - 1;
      y = ty;
      k = k - 1;
    } else {
      pushRev(INSERT, 1);
      x = tx;
      y = ty - 1;
      k = k + 1;
    }
    d--;
  }
  if (x > 0) pushRev(KEEP, x);
  rev.reverse();
  return rev;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** make.fun's own patch of input.old into input.new (the header). */
export function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aLines = tokenize(input.old);
  const bLines = tokenize(input.new);
  const n = aLines.length;
  const m = bLines.length;
  const { a, b } = intern(aLines, bLines);
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aLines[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  return diffPatch(input);
}
