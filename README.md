# Diff Speed — a faster drop-in for makefun-diff 1.0.0

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/AhmadTurki182/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/AhmadTurki182/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own `makefun-diff` 1.0.0, entered in make.fun's
[Diff two texts faster](https://make.fun/bounty/diff-speed-01-run-20261126)
bounty ($100, top 10 @ $10 each).

`solve.js` returns, for every `{ old, new }` input, exactly the patch
`makefun-diff` 1.0.0 returns: the same Myers greedy edit script (deletion wins
ties, no edge-diagonal pruning, snakes followed to the end) and the same patch
format. The speed comes from the implementation, not a different script:

- every distinct line is interned once to an integer id, so the search
  compares integers instead of strings;
- the search keeps one integer per diagonal (the furthest old line reached),
  in typed arrays, instead of a linked list of path objects;
- every diagonal's furthest point is kept (one row per edit count) so the
  exact script is rebuilt by walking the rows backwards.

`main.ts` is the harness driver: it reads every case from `/input/cases.json`,
answers each with `run`, and writes `/output/answers.json`. No dependencies,
nothing installed, Node 22.

## Local check

Practice set (4 cases, ~20k–40k lines each) against the kit's reference
answers: all 4 identical. See the kit's `grade-local` for the server's own
grading on the practice set.
