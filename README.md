# diff-speed-01 entry: a faster drop-in for makefun-diff 1.0.0

`solve.js` is an independent, dependency-free ES module implementing exactly the
rule in the kit's `RULES.txt` (and in the header of the house baseline's
`vendor/makefun-diff/index.js`, which this code does not copy): lines split after
every `\n` only; common prefix then common suffix trimmed; between them Myers's
greedy search keeping on each diagonal the furthest-reaching path and preferring
deletion over insertion on ties; then the `makefun-diff/1` patch with 3 kept
lines of context, hunks merging runs at most 6 kept lines apart, `%` after a
line that ends its text with no newline, and identical texts as the first line
alone. `main.ts` is the house driver, unchanged: it reads every case from
`/input/cases.json`, answers each with `run`, and writes `/output/answers.json`.

## How it is faster

- Every distinct line is interned once to a small integer id (shared by both
  texts), so the search compares integers instead of strings; the middle
  slices carry distinct sentinels past their ends (-1 / -2), so a snake stops
  by itself at either end with no bounds check.
- The Myers search runs over pooled `Int32Array` V rows with no per-step
  allocation — the reference builds a linked list of path objects — and keeps
  the full V history so the exact greedy path is recovered by backtracking
  with the same deletion-preferred tie-break. Rows are reused across cases
  (each is fully rewritten per use), and the inner loop processes two
  diagonals per step with a sliding window so each row entry is read once.
- Lines are split with an `indexOf` loop instead of `split` + rebuild.

## Files

- `solve.js` — the entry; `export function run(input)` returns makefun-diff
  1.0.0's patch string for `{ old, new }`.
- `main.ts` — the driver (house baseline's, unchanged).
- `package.json`, `README.md`, `LICENSE` (MIT).
