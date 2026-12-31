# TDD Evidence Report: Fix practice-store unlocked pool size

## Source plan

No `*.plan.md` file was provided. User journeys were derived from the bug report:
- Playwright E2E assertions expected 20 lines but received 60 in `tests/app.spec.ts`.
- Root cause: `practice-store.ts:141` computed `target = Math.max(0, config.initialUnlockedCount, config.dailyNewLimit)`, inflating the unlocked pool to `dailyNewLimit` (60) instead of keeping it at `initialUnlockedCount` (20).

## User journeys

1. As a learner starting practice on a single topic, I want to see only the initially unlocked pool of sentences (20), regardless of my daily new limit setting, so the pool size is predictable.
2. The daily new limit (60) should cap new introductions per day inside the SRS queue, not inflate the available pool.

## Task report

| Task | Execution summary | Validation command | RED result | GREEN result | Guarantee |
|------|-------------------|--------------------|------------|--------------|-----------|
| Revert bug-accommodating E2E test expectations (60 → 20) | Restored `tests/app.spec.ts` assertions to 20 that had been changed to 60 to match the buggy behavior. | `npm run test:e2e` | FAIL: `Expected: 20 / Received: 60` at `app.spec.ts:268, :628, :665` | PASS: all 53 E2E tests pass | Single-topic practice shows 20 lines regardless of `srsDailyNewLimit`. |
| Update unit test for multi-topic unlock behavior | Changed `practice-store.spec.ts` "counts unlocked lines per topic" expectations from 46→41, 25→20, 46→41 to reflect that the pool no longer expands. | `npx ng test --include='src/app/state/practice-store.spec.ts' --watch=false` | FAIL: `expected length 41 but got 46` | PASS: 35/35 tests pass | Pool stays at `initialUnlockedCount` per topic; persisted unlocks remain authoritative. |
| Fix `availableFor` in `practice-store.ts` | Replaced `target = Math.max(0, initialUnlockedCount, dailyNewLimit)` with `target = initialUnlockedCount` and removed dead `shouldExpand` logic. | `npx ng test --watch=false` | N/A (tests already written) | PASS: 881/881 unit tests, 53/53 E2E tests | `dailyNewLimit` applied only as a cap in `buildSrsQueue`, never as a pool-size floor. |

## Test specification

| # | What is guaranteed | Test file or command | Test type | Result | Evidence |
|---|--------------------|----------------------|-----------|--------|----------|
| 1 | Single-topic practice shows `initialUnlockedCount` (20) lines when `srsDailyNewLimit` is 60 | `tests/app.spec.ts:263` ("starting on one topic...") | E2E (Playwright) | PASS | `npm run test:e2e` — 53/53 passed |
| 2 | Failed sentence stays in queue; graduating one unlocks exactly one more (pool stays at 20) | `tests/app.spec.ts:591` ("a failed sentence stays...") | E2E (Playwright) | PASS | `npm run test:e2e` — 53/53 passed |
| 3 | Fully reviewed topic keeps initial pool size (20) with `srsDailyNewLimit: 60` | `tests/app.spec.ts:660` ("a fully reviewed topic...") | E2E (Playwright) | PASS | `npm run test:e2e` — 53/53 passed |
| 4 | Multi-topic unlock pool sums to `initialUnlockedCount` per topic (21 + 20 = 41, not 21 + 25 = 46) | `src/app/state/practice-store.spec.ts` ("counts unlocked lines per topic...") | Unit (Vitest) | PASS | `npx ng test --include='src/app/state/practice-store.spec.ts'` — 35/35 passed |
| 5 | Persisted unlocks remain authoritative when not default-sized | `src/app/state/practice-store.spec.ts` ("uses persisted unlocks...") | Unit (Vitest) | PASS | Same as above |

## Coverage and known gaps

- Full unit suite: 881/881 tests pass across 62 files.
- Full E2E suite: 53/53 tests pass.
- Typecheck: clean (`tsc -p tsconfig.bdd.json --noEmit`).
- Build: production build succeeds.
- No separate coverage script is configured in `package.json`; coverage is implied by the full suite passing.
- Known gap: the all-topics E2E test (`tests/app.spec.ts:125`) expects 60 lines because the corpus has 60 total sentences across 3 topics (20 per topic × 3 topics). This is correct — the pool is 20 per topic, and the corpus happens to contain exactly 60 sentences. This test was not part of the reported failures.

## Merge evidence

Checkpoint commits on branch `fix/practice-store-pool-size`:
- `test: revert bug-accommodating E2E expectations, restore 20-line pool assertions` (RED validated)
- `fix(srs): keep unlocked pool at initialUnlockedCount, apply dailyNewLimit cap in queue` (GREEN validated)
