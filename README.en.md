# Rubik's Cube Solver (ZB / CFOP)

[简体中文](README.md) | **English** | **Live Demo (GitHub Pages)**: https://sjdjs-max.github.io/Cube-solver/

A 3×3×3 Rubik's Cube solver supporting both offline local execution and online GitHub Pages access, with complete **ZB** and **CFOP** routes plus partial targets such as Cross / XCross / XXCross / XXXC / XXXXC / F2L. Formula data, cubing.js, 3D viewer assets, and zero-dependency WebAssembly kernels are bundled in the repository: running locally requires no internet access.

Highlights:

- Multiple cross colors, 24 inspection orientations, face / wide / slice move sets, and an execution-rotation limit;
- Target-aware pre-solve search (Cross, XCross, XXCross, XXXC, XXXXC, plus “+ Free pair” insertions, secondary deep keyhole pre-solve continuation, 2-pair 4-piece joint pruning tables, and Extreme-mode full-scramble NISS pseudo-block presolve);
- F2L library plus on-the-fly computed macros, empty-slot / 2-slot multislotting insertions, and EO-aware diversity beam search;
- ZB route: F2L → ZBLS (table + computed fallback) → ZBLL / LL skip;
- CFOP route: OLL / PLL, with optional COLL, OLLCP, 1LLL, and OLS (VLS / WV / SV / CLS);
- Computed OLS search outside the supplied formula sheet with an LL-Skip Hunter; an OLS can skip the last layer entirely;
- Dual zero-dependency WebAssembly IDA\* kernels (`ida-kernel.wasm` & `presearch-kernel.wasm`, with transparent JS fallback), 24-frame orbit-aware wide / slice last-slot IDA\*, and a 4-move reverse solved-ball direct-to-solved search;
- Unified post-cross Execution DP: jointly optimizes 4-state yaw, LL table variants, and cross-stage boundary cancellations to improve MCC ergonomics without hurting HTM;
- Continuous Extreme mode with pause/resume, including an experimental “non-table ZBLS + shorter ZB suffix” total-move search in Extreme ZB mode;
- Adaptive multi-core parallelism and runtime CPU protection: zero-copy `SharedArrayBuffer` pruning table sharing, IndexedDB table persistence for fast reloads, and event-loop / background-tab throttling (with `?workers=N` override);
- Interactive workspace: HTM / MCC dual objectives, **Pareto scatter plot** (`HTM × MCC × Inspection Ease`), **My Solve Review** (comment-priority stage splitting, flexible no-space move parsing, constructively verified optimization badges, and per-stage branching), **2D / 3D Stage Focus stickering**, **Undo / Redo** for both scramble and solutions, equivalent-execution expansion, inspection ease scoring, practice mode, and export / best history.

> Search is **budgeted heuristic search**, not an exhaustive enumeration of the 3×3 state space. “No solution” means “not found within the current scope/budget”, not “mathematically impossible”. Different parameters produce different results; see [Parameters and result differences](#parameters-and-result-differences-important).

## Quick start

### Option 1: Open online (no install)

Visit the live GitHub Pages deployment directly:

```text
https://sjdjs-max.github.io/Cube-solver/
```

- Automatically deployed via `.github/workflows/pages.yml` and hosted free on GitHub Pages;
- Includes a root-scoped `coi-sw.js` Service Worker that injects `COOP` / `COEP` headers over HTTPS so `SharedArrayBuffer` multi-core search works online too (automatically falling back to non-SAB mode if unsupported);
- The first visit downloads the bundled formula tables and builds pruning tables (slightly slower on cold start), then persists them in IndexedDB so subsequent reloads are fast.

### Option 2: Run locally (offline & fastest cold start)

#### Requirements

- Node.js 18 or newer (the project uses only Node built-ins; **no `npm install` required**).
- Optional: Chrome, only for browser UI tests.
- Runtime formula tables, cubing.js, and three.js are already in `web/public` and `web/vendor`.

#### Run

From the project root, either:

```powershell
npm start
# or
node web/serve.mjs . 8787
```

Then open:

```text
http://127.0.0.1:8787/web/
```

On Windows you can also double-click `启动求解器.bat`.

`web/serve.mjs` serves the project root as the static site and sends `COOP` / `COEP` headers to enable zero-copy `SharedArrayBuffer` pruning table sharing across workers. Solving and Extreme search run in adaptive background workers (with pruning tables cached in IndexedDB after initial build); click “Stop” to cancel, and already-found candidates are retained. You can override the worker count via `?workers=N`.

## UI configuration

### Search scope

- **Cross colors**: white, yellow, red, orange, green, blue; multi-select. Each color has its own ranking and candidate list.
- **Allowed moves**: face / wide / slice. Moves that are not selected will not appear in solutions; pre-solve, free-pair, F2L, last-layer, and formula rewrites all check the set.
- The move set is an allowed range; a solution may use only a subset.

### Search settings

- **Search effort 1–5**: roughly 2 / 5 / 10 / 20 / 40 seconds of hot search, plus node, macro, and last-layer evaluation budgets; first-time formula loading and table warmup are separate.
- **Target**:

| Target | Meaning |
|---|---|
| Cross | Cross only |
| Cross + Free pair | Cross plus one free-pair insertion of at most 4 moves |
| XCross | Cross plus one pair |
| XCross + Free pair | XCross plus one free pair |
| XXCross | Cross plus two pairs |
| XXCross + Free pair | XXCross plus one free pair |
| XXXCross / XXXXCross | Three / four pairs; hot-search resources default to XXCross and can be configured up to 1.25× |
| F2L | First two layers only |
| Full solve | Score the complete solution |

- **Result limit**: up to 50 results per cross color. It limits the displayed list, not the internal search width.
- **Method**:
  - `Auto`: compare ZB / CFOP, preferring ZB;
  - `ZB`: F2L → ZBLS → ZBLL;
  - `CFOP`: F2L → OLL / PLL, with optional extensions.

### Limits and pre-solve

- **Rotation limit**: execution rotations allowed; inspection rotations cost no HTM and do not count against this limit.
- **Pre-solve HTM limit** (F2L / Full solve): HTM from the scramble to the end of the pre-solve, default 12, range 1–18.
- **Total HTM limit** (F2L / Full solve): HTM for the whole solution; 0 means no total length cap, but search budgets still apply.
- **Cross-type targets**: Cross / XCross / XXCross / XXXC / XXXXC and their “+ Free pair” variants show only a **total HTM limit**, default 12, range 0–120. The total cap covers both the root and the free-pair insertion; 0 removes the length limit only, not the compute budget.
- **Pre-solve** (when the target is F2L / Full solve):

| Option | Meaning |
|---|---|
| Cross | Cross only, then F2L |
| Cross + Free pair | Cross plus one free pair |
| XCross | Cross plus one pair |
| XCross + Free pair | XCross plus one free pair |
| XXCross | Cross plus two pairs |
| XXCross + Free pair | XXCross plus one free pair |
| XXXCross / XXXXCross | Three / four pairs |
| Auto compare (Cross / XC / XXC) | Default; compare Cross, XCross, XXCross, and XC / XXC + Free pair |

“Free pair” here means one insertion of **at most 4 moves** that completes a new pair without disturbing completed work. It counts against the pre-solve / total HTM limit.

- **Pre-solve move limit**: under “Pre-solve options”, uncheck “Same as global” to restrict moves used during the pre-solve stage independently of F2L / last layer.

### Result area

- HTM / MCC, solution index, previous / next navigation, and **Undo / Redo** for both scramble and solutions;
- Compact action bar (`Clear`, `Practice`, `Review`, `Copy`, `Export`, `Best`): docks inline beside `2D/3D · Focus · Speed` when empty and lifts into the header aligned above `Cross color` once solutions appear; “Practice” blurs steps for blind recall drills;
- **Pareto scatter plot (`Scatter`)**: interactive SVG chart of `HTM × MCC × Inspection Ease` with automatic outlier cropping (`Focus frontier` / `Show all`) and quick-jump anchor chips (`Shortest` / `★ Balanced` / `Smoothest`);
- **My Solve Review (`Review`)**: paste plain moves or annotated reconstructions with flexible parsing (`X/Y/Z` case-insensitive, `R2 / R'2 / R2'`, smart quotes, `Rw'`, continuous no-space moves); splits stages by `/`, `//`, `\`, `\\` comments first; flags stages as optimizable only when a strictly shorter legal sequence is constructively verified; click the branch icon on any stage to keep your prefix and solve the remainder under current UI constraints;
- **2D / 3D Stage Focus (`Focus`)**: dims stickers outside the active playback stage across all six cross colors;
- **Step-level branching**: click the branch icon on any step to keep its prefix and explore alternative continuations;
- Inspection row tooltip displays an **inspection ease score** (0–100 with easy / medium / hard rating);
- Search progress bar reports active worker count and adaptive guard status (throttled / background power-saving);
- Results grouped by cross color, each group ranked from 1; rows show index / HTM / MCC / method / notes;
- Notes reflect the actual state: `LL skip`, `OLL skip`, `PLL skip`, `F2L skip`, `multi-pair insertion`, `free pair`, `OLS`, `ZBLS`, etc.;
- One physical plan is shown once; up to three equivalent executions can be expanded. Each equivalent is re-validated against the move set, rotation limit, and state;
- 2D / 3D playback, single-step navigation, stage markers, per-row copy, light/dark themes, and context-aware language switcher (`Language ▾ (CHS/ENG)` in Chinese UI, `语言 ▾ (中/英)` in English UI).

## Solver details

### Targets and pre-solve

Search is target-aware: a pre-solve (Cross / XC / XXC / XXXC / XXXXC) is not merely the shortest cross; it is ranked together with the following F2L. The pre-solve stage enumerates/samples within the selected target, move set, rotation limit, and HTM limits, then hands each root to the F2L beam search.

- **Cross-type targets**: stop at the requested pre-solve and do not enter F2L / last layer; “+ Free pair” executes and displays one free-pair insertion.
- **F2L**: continue from the pre-solve with the F2L library, empty-slot / multi-slot formulas, recognized short triggers, and computed macros until four pairs are complete.
- **Full solve**: evaluate the last layer at the method boundary, then run beam filtering; rank by the complete solution.

### F2L

- Verified F2L library;
- Empty-slot / multi-slot insertions;
- On-the-fly computed short triggers (`genMacros`, with pair-distance pruning and a node budget);
- Legal variants: `U` adjustment insertions, alternative `R U' R'` endings, rotation exchange, and wide-move rewrites;
- Beam search orders the whole F2L without predicting last-layer difficulty; for Full solve it keeps nodes that are slightly longer now but make later pairs / the last layer shorter.

F2L and pre-solve obey the move set, rotation limit, and pre-solve / total HTM caps; candidates still pass physical state validation.

### ZB route

Full-solve ZB flow:

1. F2L to three pairs;
2. **ZBLS**: insert the last pair while orienting the four top edges;
3. **ZBLL / LL skip**: finish with one last-layer algorithm, or skip it if the cube is already solved.

ZBLS handling:

- First look up the bundled ZBLS table (slot, AUF, top-edge orientation key, etc.);
- When `compute` is on and the last pair is at most 4 moves away, `genMacros` (iterative-deepening DFS with pair-distance pruning) enumerates short insertions; only insertions that satisfy `f2lDone && eoDone` become ZBLS candidates;
- If neither the table nor short insertions work, `computeZbls` falls back: F2L library / computed insertions + two standard edge-orientation algorithms (`F R U R' U' F'`, `F U R U' R' F'`) + U adjustments, up to two layers, then ZBLL / LL skip.

ZBLS is therefore **not table-only**, but it is also not an unlimited enumeration of arbitrary ZBLS algorithms: it is table-first with a bounded computed fallback.

#### Extreme-mode non-table ZBLS total search

Extreme ZB mode adds a low-priority total-move search (normal mode does not run it):

- Only entered in `Extreme + ZB + Full solve`;
- First compute the table / `computeZbls` result `base`;
- If `base` already has an LL skip, or the ZBLL/AUF suffix after ZBLS is shorter than 6 moves, skip the search;
- Otherwise search non-table ZBLS algorithms with the goal `f2lDone && eoDone`, using pair distance + exact edge-orientation distance as the heuristic;
- Every hit is passed to `finishLL` and scored by the **ZBLS + complete ZB suffix** total; it is accepted only if it beats `base`;
- Budgets: per effort, state count, nodes per state, total nodes per session, and depth (effort 3 defaults: 24 states / 300k nodes per state / 4.8M nodes per session / depth 12);
- One random-scramble probe improved from 36 to 35 moves in this deep search. Ordinary mode has a separate, smaller last-slot search described under “Empty slots, chained Keyhole and pseudo last slots”.

### CFOP route

Full-solve CFOP flow:

1. F2L to four pairs;
2. OLL: last-layer orientation;
3. PLL: last-layer permutation;
4. Optional extensions: COLL, OLLCP, 1LLL, OLS (VLS / WV / SV / CLS).

- **OLL / PLL** use the bundled formulas; `OLL skip`, `PLL skip`, and `LL skip` are noted from the actual state;
- **COLL / OLLCP / 1LLL** join the candidate pool when selected; the 1LLL table does not cover every theoretical last-layer state, so it falls back to OLL / PLL when necessary;
- **OLS**: insert the last pair while completing last-layer orientation.
  - First look up VLS / WV / SV / CLS;
  - When OLS and `compute` are enabled, a bounded IDA* searches for non-table algorithms that reach “last pair inserted + last layer oriented”;
  - Each OLS result is passed to `finishCFOP` for PLL or LL skip, so an OLS can skip the last layer;
  - The search has attempt, per-state node, depth, and cache limits; effort 3 defaults to 24 attempts / 60k nodes, effort 5 to 48 / 100k;
  - This is a budgeted supplement; no result means the current budget did not cover it.

### HTM and MCC

- **HTM**: in this project, face, wide, and slice moves each count 1; rotations count 0; 180° turns count 1. This convention may differ from other tools.
- **MCC**: real MCC from the bundled `algSpeed`; different executions can have different MCC at the same HTM.
- **HTM first / MCC first**: sorting is (HTM, MCC, tie-breakers) or (MCC, HTM). For the same physical plan, the solver prefers `y` followed by RU / LU, `r U(') r'`, and similar ergonomic forms, then recomputes MCC.

### Candidates, equivalence, and deduplication

The solver joins compatible turns across stages. For example, `L' U L | L U2` plays as `L' U L2 | U2`. The step list underlines the surviving `L2`. Turns that cancel completely disappear. Move counts, MCC, playback and copied notation follow the executed sequence. The original stages retain the physical checkpoints, including checkpoints inside a joined turn. Hover over a stage count for its MCC, estimated regrips and wide moves.

Expand the candidate list and select **Group by pre-solve** to compare continuations. **Saved candidates** includes earlier executions outside the display quota. The browser keeps separate HTM and MCC selections for each scramble, color and configuration.

Extreme mode tries alternative grips on front and back insertions in a leading solution. It can move a closing yaw across a U-layer turn in the next stage and then rescore the entire execution. A long stretch without an endgame hit reduces the work allocated to that search.

- One physical plan (same stage-boundary states) is kept once;
- Different inspection rotations, slot notations, independent regrips, and trailing AUF are folded into “equivalent executions” (up to three);
- Expanded equivalents are re-checked against the move set, rotation limit, and physical state;
- Colors are ranked separately; solutions for different colors are not mixed.

### Keyhole in XCross and XXCross pre-solves

Ordinary and Extreme search can build a Cross one D-layer turn from alignment, insert through the open slot, and then realign. Standalone XC / XXC results must finish with the requested real pairs. For a full solve, F2L and the last layer continue from that position. Select **Keyhole pre-solves** in the candidate list to see these executions, including pseudo-pair insertions.

On the default scramble, choose white, XXCross, ordinary strength 2 and allow `r`. One 11 HTM solution starts with the `x' z'` inspection. The last `R` of its setup joins the first `R` of its insertion to form the underlined `R2`. Hover over it to see the logical stages. [Replay and complete solution (Chinese)](docs/pseudo-xcross-0.3.3.md)

### Empty slots, chained Keyhole and pseudo last slots

The solver tracks solved lower corners and middle edges separately. An ordinary search can place a corner without finishing a pair, open a D offset, insert several pseudo pairs and realign the layer once. Both D turns count toward HTM. Version 0.3.1 gives each insertion its own F2L row labeled `keyhole`, with the opening D turn on the first row and the realignment on the last. Each row has its own replay point and copy button.

With a yellow bottom, a Cross pre-solve depth of 2, and up to 4 rotations, the F2L scramble `B2 D2 F2 D F2 B2 D' B2 D R D B D' B2 D2 B' U L2 D2 B'` admits `D (R U' R' y') ×4 D'` in 14 HTM. For a full ZB solve, `U D U2 R2 B' R' B R' D'` admits `D (R U R2 F R F') D'` in 8. Appending `R U R'` to that scramble produces the 11-move corner-first example.

Enable **OLS** under CFOP to include pseudo OLS. The engine physically realigns the layer before checking the four pairs and top orientation and evaluating the LL. Ordinary searches sample generated inserts up to 6 moves. Extreme searches can continue to 8 moves alongside the existing deeper search. The bundled F2L library has 414 empty-slot entries among 2,904 records. Results report the actual borrowed slot in the displayed grip.

The four right-handed insertions can be selected under **Saved candidates**. [View the four F2L rows in the browser](docs/keyhole-chain-0.3.1.png)

Version 0.3.2 checks all three D offsets on eligible Cross results. It indexes the exact corner and edge needed by each short trigger. A chain can realign after one or two insertions if it retains every previously solved real pair and adds at least one. Ordinary F2L, ZBLS or OLS then continues from the real position. Pseudo last-slot candidates are scheduled using their actual last layer and available cached suffixes, then scored on the complete execution. [21 HTM browser example](docs/keyhole-early-close-0.3.2.png)

The 0.3.1 audit found empty-slot and pseudo last-slot solves on a fixed set of random scrambles and isolated a missed 22 HTM solve. The 0.3.2 comparison measures solve quality, top-ten execution retention and elapsed time with the same budget. [Previous full-solve audit](docs/full-solve-slot-audit.md) · [0.3.2 comparison, in Chinese](docs/keyhole-search-0.3.2.md)

### Extreme mode

On supported devices two workers split colors or share a single color's pre-solve jobs for F2L and full solves. The standalone server supports shared distance tables. Embedded pages can exchange messages. Pause waits for every active worker.

Extreme searches also try pseudo-cross and Keyhole routes, joint last-two-slot insertions, one internal regrip for restricted executions, and allowed wide or slice ZBLS / OLS endings. A Keyhole alignment turn counts toward HTM. Standalone Cross targets still finish aligned. Left-hand `L F' L' F` and right-hand insertion alternatives are checked on the actual cube. Search details show joint hits and retired branches.

Extreme mode is continuous search:

- Keeps the pre-solve DFS / continuation cursors, beam state, and LL cache; pause resumes at the retained position;
- Supports normal → Extreme handoff without restarting from scratch;
- A full root queue may retire low-yield branches while keeping their results. Diagnostics report retired branches and flag bounded coverage after a retirement or a record limit;
- Extreme ZB additionally runs the non-table ZBLS total search described above;
- Longer runs may improve further, but global optimality is not guaranteed.

## Parameters and result differences (important)

**The same scramble can give different results with different parameters.** This is expected: the solver is a budgeted heuristic search, not a fixed lookup. Results depend on:

1. **Effort / time budget**: effort 1–5 corresponds to about 2/5/10/20/40 seconds. A scramble that fails at effort 3 may succeed at effort 5; changing the budget can also change which branches are retained, producing another solution with the same or a different HTM.
2. **Machine speed and load**: time budgets use wall-clock time; a slower CPU, background load, or a throttled browser worker can change results for the same settings.
3. **Cold start vs same-session reuse**: the same page/worker may reuse earlier results or caches; refresh the page or use a fresh browser profile for a cold start. Extreme pause/resume also retains progress.
4. **Cross color**: white, yellow, etc. are separate search spaces; failure on white does not imply failure on yellow.
5. **Move set**: unchecking B / L / wide / slice can make some solutions illegal or unobtainable; widening the set adds paths but can also change beam ordering.
6. **Rotation limit**: a lower execution-rotation limit excludes some executions; inspection rotations do not count.
7. **Pre-solve / total HTM limits**: lower limits shrink the search space; 0 removes the length cap, not the compute limit.
8. **Target / pre-solve choice**: Cross, XC, XXC, XXXC, XXXXC, F2L, and Full solve are different targets; “+ Free pair” adds a free-pair insertion and differs from plain Cross / XC.
9. **Method / extensions**: ZB, CFOP, and Auto use different last layers; OLS, COLL, OLLCP, and 1LLL change the candidate pool and cost. More extensions usually add candidates, but not every candidate is shorter.
10. **HTM vs MCC**: the two objectives choose different primary executions; shorter HTM is not necessarily better MCC.
11. **Result limit**: affects display / retention only, not internal search width; increasing it does not make the solver stronger.
12. **Extreme run time**: Extreme can improve over time and can differ between short normal searches and long/paused runs.

Therefore:

- When comparing two results, keep the **scramble, color, move set, rotation limit, pre-solve, target, method, extensions, effort/time, and HTM convention** identical; otherwise the difference may come from parameters rather than the algorithm.
- A `0` limit is not an infinite budget; “no solution” means “not found within the current scope/budget”.
- For reproducible comparisons, use the fixed node / LL budgets in the test scripts or `deterministic` mode; the normal web search uses time budgets and is not guaranteed to be identical on every run.
- The same physical plan may appear with different inspection / rotation / wide-move notation; compare plans and equivalent executions, not only raw strings.

## Verification and tests

No dependencies to install. Run directly:

```powershell
# Core regression
npm test

# Phase 2 features, v0.5.0 upgrades (dual WASM kernels / Execution DP / Multislotting / NISS / UI models), and retained candidates on classic cases
npm run test:next
npm run test:slots
npm run test:presolve-keyhole
npm run test:cpu
npm run test:boundary
npm run test:wide
npm run test:v05
npm run test:retention

# Include eight fixed WCA scrambles under the same time budget, each in a fresh process
npm run test:retention -- --timed

# 36-scramble dual-objective blind holdout benchmark (HTM-first + MCC-first; supports --quick / --compare)
npm run bench:blind -- --quick

# Replay the full-solve sample with Cross and XXCross
npm run audit:full-slots
npm run audit:full-slots -- --xxcross

# Or individually
node tools/test-cfop.mjs
node tools/test-target-search-updates.mjs
node tools/test-ols-search.mjs
node tools/test-continuous-zbls-total.mjs
node tools/test-continuous-search.mjs
node tools/test-known-best.mjs
node tools/test-budget-regressions.mjs
node tools/test-ui-result-model.mjs
node tools/test-solution-equivalence.mjs
node tools/test-target-contract.mjs
node tools/test-compare-branch.mjs
```

`npm test` runs the non-browser core regression; see the scripts under `tools/` for the full list.

Browser UI tests require Chrome and currently look for the default Windows Chrome path:

```powershell
node tools/test-target-search-browser.mjs
node tools/test-continuous-browser.mjs
node tools/test-ui-improvements-browser.mjs
node tools/test-known-best-browser.mjs white-f2l-14
```

These start a local static server and a headless Chrome, then verify layout, pause/resume, language switching, candidate navigation, etc. If Chrome is not at the default path, adjust the script or set the environment variable. Browser tests use Node’s global `WebSocket`, so Node 22+ is recommended; the solver itself runs on Node 18+.

Tests may rewrite regression / verification JSON or screenshots under `docs/`; those are verification artifacts, not runtime dependencies.

## Data and rebuilding

Runtime needs only:

- `web/public/data.json`: compiled F2L / ZBLL / ZBLS / OLL / PLL data;
- `web/public/cfop.json`: CFOP extension formulas;
- `web/public/wca.json`, `web/public/wca-cubing.json`: offline WCA scramble pools;
- `web/vendor/`: cubing.js, three.js, algSpeed.

`data/` stores formula sources / intermediate tables / regression cases:

- `data/*.json`: F2L, ZBLS, ZBLL sources, known-best results, and regression cases;
- `data/tables/`: ZBLL / ZBLS intermediate tables read by audits such as `audit-zbls-samples`;
- `resorce/` contains raw third-party formula material (docx / xlsx / SCDB) and is only needed to rebuild the CFOP table; normal runs use the generated `web/public/cfop.json`.

Rebuild order (requires the corresponding `data/` / `resorce/` originals; WASM kernels rebuild independently with zero dependencies):

```powershell
node tools/build-wasm.mjs          # or npm run build:wasm -> src/wasm/*.wasm
node tools/build-tables.mjs
node tools/build-demo-data.mjs
node tools/build-cfop-tables.mjs
```

Normal runs and tests use the generated `web/public/data.json`, `cfop.json`, and `src/wasm/*.wasm` and do not depend on those raw paths.

## Project layout

```text
.
├─ index.html           GitHub Pages root entry (redirects to ./web/)
├─ coi-sw.js            HTTPS COOP/COEP Service Worker (enables SharedArrayBuffer)
├─ .github/workflows/   GitHub Pages auto-deploy workflow (pages.yml)
├─ web/                 Web entry, workers, 2D/3D viewer, Pareto/Compare/Focus modules, runtime data and vendor
│  ├─ index.html
│  ├─ app.mjs
│  ├─ solver-worker.mjs
│  ├─ public/           data.json / cfop.json / WCA pools
│  └─ vendor/           cubing / three / algSpeed
├─ src/                 Cube model, solver core, Execution DP, NISS, Endgame Service, target & continuous search
│  └─ wasm/             Zero-dependency WebAssembly IDA* kernels (ida-kernel.wasm / presearch-kernel.wasm)
├─ tools/               Tests, WASM/data builds, audit, benchmark, and diagnostic scripts
├─ data/                Formula sources, intermediate tables, regression cases
├─ docs/                Implementation reports, history, and verification notes
├─ README.md
├─ LICENSE
├─ THIRD_PARTY_NOTICES.md
├─ package.json
└─ 启动求解器.bat
```

## Known limitations

- Search has node, candidate, macro, last-layer, and time budgets; restricted move sets, low step limits, or rotation limits can make a solution unfindable. “Not found” does not mean “unsolvable”.
- Extreme mode retains progress and keeps trying, but is still limited by macro range, memory records, and table coverage; it cannot guarantee global optimality.
- ZBLS / OLS computed searches are budgeted supplements; no result means the current budget did not cover it.
- On-the-fly last-slot search supports face turns as well as a built-in 24-frame orbit-aware wide / slice last-slot IDA\* solver and a 4-move reverse solved-ball direct-to-solved search; it remains a budgeted heuristic supplement and does not guarantee exhaustive coverage.
- Human-ergonomics scoring is heuristic; HTM-optimal is not always MCC-optimal.
- The 1LLL table does not cover every theoretical last-layer state and falls back to OLL / PLL.
- ZBLL COLL group numbers follow the local explorer’s case order, not a separately verified universal COLL naming.
- The web UI uses time budgets, so the same settings may produce different results on different machines or cold/warm starts; use the tests’ fixed budgets for reproducible comparisons.

## License and third parties

This project includes third-party components and is **distributed under GPL-3.0** (primarily because `web/vendor/cubing` contains cubing.js and its dependencies). See [LICENSE](LICENSE) for the full text and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for third-party components and data sources.

- `web/vendor/cubing/`: cubing.js (GPL-3.0, including min2phase and other components; see the notices in the vendored files);
- `web/vendor/three/`: three.js (MIT);
- `web/vendor/algSpeed.js`: trangium algSpeed (MIT);
- Formula data comes from `data/` and third-party formula tables / reconstruction data; verify the source terms before public redistribution.

If you want a different license, first confirm compatibility with the vendored cubing.js and retain the corresponding copyright and license notices.
