# 3x3x3 魔方求解器 — 2026-11-22 修改汇总与下一步方案

> 日期：2026-11-22（夜间收尾）  
> 基线版本：`0.3.3`（承接 `docs/agent-handoff-2026-11-22.md`）  
> 验证状态：全部 22 项 Node 测试、14/14 候选保留基线（`--timed`）、36 案独立盲测基准（7,298 条解 100% 物理回放通过）、6/6 Headless Chrome 端到端测试均已通过。

---

## 一、今日改动总览

今日围绕 `docs/agent-handoff-2026-11-22.md` 中识别的 5 个遗留隐患、P0/P1 性能与搜索短板，以及从个人 C++20 项目（`cube explorer`）提炼的宽层轨道感知 IDA* 思想，完成了 **7 大模块** 的落地与验证：

| # | 模块 | 解决的问题 / 核心目标 | 关键量化收益 |
|---|---|---|---|
| 1 | **Keyhole 预搜索二次深度延续** | 修复 Keyhole 根态因浅续搜/缺少 `vls` 导致 Case 98 退化至 48 HTM、Case 77 无全解 | 9 案全解率 `8/9 → 9/9`；**Case 98 `48 → 39 HTM / 56.6 MCC (Rank #3)`**；Case 77 `null → 46 HTM`；平均耗时仅 `+10 ms` |
| 2 | **2-Pair 联合 PDB + 19 槽位 SAB 共享** | 提升多槽前搜（XXCross / 深度 Cross / 极限模式）剪枝下界，避免 Worker 重复建表 | 6 张 4-piece PDB（共 ~1.94 MB）接入 ~4.75 MB `SharedArrayBuffer`；Face XXCross d=8 仅 `5,584` 节点 |
| 3 | **自适应多核 CPU 检测与保护机制** | 防止多核/低配/移动端/后台标签页拉满 CPU 卡顿或过热，自动按 SAB/核数/内存分档 | 支持 1–6 多色并发 / 1–4 极限分片；自动保留 ≥2 核；事件循环漂移 watchdog + `visibilitychange` 降频保护 |
| 4 | **O(1) 边界消步签名 + 热路径提速 + CFOP+OLS 饥饿修复** | 降低 ZB/CFOP 收尾拼接开销，消除 V8 热点，并修复盲测暴露的 CFOP+OLS 零解 Bug | 3,000 随机对 100% 可采纳零误剪；消除 ~600 ms 热路径开销；`htm-8` 从 `0 解 → 10 解 (38 HTM)`；新增 LL-Skip Hunter |
| 5 | **独立 36-Scramble 双目标盲测基准** | 建立防过拟合的永久离线基线，同时评估 HTM 优先与 MCC 优先两套目标 | 36/36 全解，7,298 条解 100% 验证；HTM 均值 `36.00`，MCC 均值 `53.17`，基线落盘便于后续回归对比 |
| 6 | **Orbit-Aware 宽层/中层末槽 IDA\* + 4 步还原球 + 隐患 3 两步合并** | 移植 C++20 `pattern.cpp` 轨道感知 PDB 与死胡同缓存；消除重复 `D` 偏移扫描并收敛宽层/直达求解路径 | 5 步 `r/M` ZBLS `23 ms`；8 步 `r` 宽层 OLS `15 ms`（~8M nodes/s）；8 步 4+4 直达还原 `46 ms` |
| 7 | **IndexedDB 剪枝表持久化 + 观察容易度 + 盲练模式** | 减少冷启动等待，补强速拧学习与复盘体验 | 4.75 MB SAB 自动落盘/水合；新增 `inspectionEase` 观察评分与 `#blindPractice` 遮罩盲练模式 |

---

## 二、核心改动明细

### 1. Keyhole 预搜索二次深度延续（彻底攻克 Case 98 / Case 77）
- **`src/keyhole-presolve.mjs`**：
  - 新增 `refineTopRoots(accept, opts)`：常规搜索完成后，对去重后的 Top 2–3 个对齐 Keyhole 根态使用全宽度 `continueFromPreSolveBeamCursor`（`beam: 12, macroPerState: 4, compute: true`）与完整 `extensions` 做深度续搜；同时修复了惰性表未加载时 `vls` 被静默丢弃的问题。
  - 新增 `setShard(index, total)`：将 `D / D' / D2` 偏移分片至多 Worker 并行扫描；极限模式下拓宽 `continueRoot`（`beam: 6, macroPerState: 4, compute: true`）。
- **`src/search-planner.mjs`**：
  - 在合并 `preResults` 之前调用 `keyholePre.refineTopRoots`。
  - 新增 `keyholeTailReserve()`：仅当总预算 `budgetMs >= 4000` 时预留 `min(110 ms, 2.2%)`，避免挤压 2.5 s 短预算的原有保留表现，并将 `stopAt` 透传至 `drain()` / `evaluate()`。
- **`src/search-session.mjs`**：
  - 移除 `keyholePre` 仅限 `shard === 0` 的限制，接入 `setShard(index, total)`。

### 2. 2-Pair 4-Piece 联合 PDB + 19 槽位 `SharedArrayBuffer` 零拷贝共享
- **`src/solver.mjs`**：
  - 新增 `pairPairTable(slotA, slotB)` 与 `buildFourPieceTable`（共 6 张 324 KiB 表，覆盖任意两对 F2L 槽位的 4 块联合下界）。
  - 导出 `SHARED_DISTANCE_BYTES`（~4.75 MB），通过 19 个无锁 `Atomics` 状态槽在主线程与所有 Worker 间零拷贝共享 `CROSS_DIST`、4 张 `PAIR`、8 张 `JOINT` 与 6 张 `PAIR_PAIR`。
- **采样节拍保护策略**：
  - 仅在 `target === 'cross'`、`k >= 3`（XXCross/XXXCross）及 `extreme` 模式启用 `pairPairBounds`，保持 `k <= 2` 确定性前搜采样节拍不变，从而确保 14 案历史保留基线 100% 稳定。

### 3. 自适应多核 CPU 检测与运行时保护（`src/cpu-governor.mjs`）
- **`detectCpuProfile(env)`**：
  - 综合 `hardwareConcurrency`、`deviceMemory`、`crossOriginIsolated`（是否支持 SAB）、移动端/省流量标记及 URL 参数 `?workers=N` 自动规划并发档位：
    - 8 核及以上默认保留 ≥2 核给系统/浏览器渲染；
    - 无 SAB 时自动限制并发上限为 2，防止内存翻倍；
    - 有 SAB 时支持最多 6 路多色并发与 4 路极限分片，并按分片数守恒拆分内存配额。
- **`createRuntimeGuard(opts)`**：
  - 400 ms 事件循环漂移看门狗（带迟滞回差防抖）+ `visibilitychange` 后台感知：
    - `normal`：30 ms 切片 / 0 ms 休眠（全速）；
    - `throttled`：16 ms 切片 / 18 ms 休眠（~47% 占空比，负载保护）；
    - `background`：14 ms 切片 / 42 ms 休眠（~25% 占空比，后台节能）。
- **前端联动**（`web/search-pool.mjs`、`web/solver-worker.mjs`、`web/app.mjs`、`web/i18n.mjs`）：
  - 通过 `cpu-guard` 指令实时向各 Worker 广播切片与休眠参数，并在 `#searchProgress` 中英文展示当前线程数与保护状态（如 `· 4 线程（负载保护）`）。

### 4. O(1) 边界消步签名 + 热路径优化 + CFOP+OLS 饥饿修复
- **`src/stage-boundaries.mjs`**：
  - 新增零分配 `charCodeAt` 扫描函数 `boundarySigFirst(alg)`、`boundarySigLast(alg)`、`maxBoundarySave(left, right)`，定义 `EMPTY_SIG` 与 `ROT_SIG`（当边界含 `x/y/z` 转体时保守返回 `2`，确保与 `cleanSteps` 转体抵消逻辑 100% 一致、绝不误剪）。
- **`src/solver.mjs`**：
  - 在 `finish()`、`finishCFOP()` 与 `recordEnding()` 中接入 O(1) 边界剪枝，并以 `effHtm > best.htm` 为精确剪枝上界（同时保住 `best` 与 `joined` 双轨最优解）。
  - `assess()` 新增 `htmCutoff` 快路径：明显差于当前最优 HTM 时跳过昂贵的 `algSpeed` 评分。
  - 根据 V8 `--cpu-prof` 热点分析重写 `cleanSteps`（单遍数组归约替代 3 次 split/join）、`isRot`（`charCodeAt`）、`scoreExecution`（移除 `/\s+/` 正则）与 `completeFormOrOriginal`（`rot === 0` 零分配返回），单轮释放 ~600 ms CPU 开销。
  - **修复 `CFOP + OLS (vls)` 零解饥饿 Bug**：`beamF2LSearch` 中此前 3-pair `finishVLS` 探测未设上限，耗尽了 `llInitialSlice = 8` 导致 4-pair OLL+PLL 无法运行（盲测 `htm-8` 返回 0 解）。现按估值 `v` 排序并在获得首个 `best` 前限制最多 2 次 VLS 探测，修复后 `htm-8` 恢复为 `10 解 / 38 HTM`。
  - **新增 LL-Skip Hunter**：`findOlsAlgorithms` 若快速命中普通 OLS 且未触发 PLL Skip、且耗时 `< 45%` 预算时，自动追加 `+1` 深度专搜 0 步 PLL-Skip 的 OLS 解法。

### 5. 独立 36-Scramble 双目标盲测基准
- **`tools/bench-blind-holdout.mjs` + `docs/blind-holdout-baseline-2026-11-22.json`**：
  - 从 `wca-cubing.json` 中选取与所有既有回归集严格不重叠的 36 条打乱（24 条 HTM 优先 + 12 条 MCC 优先，覆盖 6 色底面、Cross/XCross/XXCross、ZB 与 CFOP+OLS 路线）。
  - 支持 `--quick`、`--budget=<ms>`、`--save=<file>`、`--compare <before> <after>`，用于后续所有算法改动的前后 A/B 盲测验收。

### 6. 移植自 C++20 `cube explorer` 的 Orbit-Aware 宽层/中层末槽 IDA* 与隐患 3 两步合并
- 参考 C++20 魔方引擎（`cube explorer` `src/core/pattern.cpp`）的 `project_moves`、`OrientationBound`、`goal_orbit_mask` 与 `DeadEntry` 设计，在 JS 中落地零分配窄域高速求解器 **`src/wide-endgame.mjs`**：
  - **24-Frame 轨道感知反向 BFS PDB**：`eoDist`（48 KB）+ `coDist`（51 KB）+ 6 张槽位 `pairPdbs`（每张 13.5 KB），总计仅 ~180 KB，彻底避免引入宽层/中层（`r/l/u/d/f/b/M/E/S`）后因参考系漂移导致的启发函数下界坍缩。
  - **零分配热循环 + 死胡同缓存**：扁平 TypedArray 递归栈 + 65,536 槽位开放寻址死胡同表；`requireWide: true` 时宽层动作优先排序；支持 LL-Skip 标记。
  - **4 步反向还原球（`searchDirectSolved`）**：预建约 `46,741` 态（上限 `52,000`）的 4 步反向还原表，配合 3–4 步正向 MITM 实现 7–8 HTM 直达还原碰撞。
- **隐患 3 两步合并**：
  - **Step A**（`src/creative-search.mjs`、`src/search-session.mjs`）：当 `keyholePre` 启用时，取消 `k=1,2` 下重复的 `D / D' / D2` 偏移 Cross 扫描，消除算力重复。
  - **Step B**（`src/creative-search.mjs`）：将 3-pair 宽层/中层 ZBLS/OLS 探测与直达还原探测统一收口到 `src/wide-endgame.mjs`。

### 7. IndexedDB 剪枝表持久化 + 观察容易度 + 盲练模式
- **`web/pdb-store.mjs` + `web/search-pool.mjs`**：自动将 4.75 MB `SharedArrayBuffer` 剪枝表持久化到 IndexedDB（`cube-solver-pdb`，无痕模式自动优雅降级），二次打开秒级水合，无需重复建表。
- **`web/result-view.mjs`**：导出 `inspectionEase(result)`（0–100 观察分 + `易观察` / `中等` / `偏难` 标签，展示于观察信息悬停提示中）。
- **`web/index.html`、`web/app.mjs`、`web/i18n.mjs`**：结果操作栏新增 `#blindPractice`（“盲练” / “Practice”）开关，开启后将分步公式遮罩模糊、点击单步再揭示，方便复盘记忆训练。

---

## 三、文件改动清单

### 新增文件（8 个）
- `src/cpu-governor.mjs`：多核自动分档检测与事件循环/前后台运行时保护
- `src/wide-endgame.mjs`：24-frame Orbit-Aware 宽层/中层末槽 IDA* 与 4 步反向还原球 MITM
- `web/pdb-store.mjs`：4.75 MB SAB 剪枝表 IndexedDB 持久化与启动水合
- `tools/test-cpu-governor.mjs`（`npm run test:cpu`）：CPU 分档与保护降频单测
- `tools/test-boundary-sig.mjs`（`npm run test:boundary`）：3,000 组边界消步可采纳性与 CFOP 等价性测试
- `tools/test-wide-endgame.mjs`（`npm run test:wide`）：宽层 ZBLS/OLS 与 4+4 直达还原性能与正确性测试
- `tools/bench-blind-holdout.mjs`（`npm run bench:blind`）：36 案双目标盲测框架
- `docs/blind-holdout-baseline-2026-11-22.json`：36 案盲测基线快照

### 修改文件（15 个）
- 核心引擎：`src/solver.mjs`、`src/keyhole-presolve.mjs`、`src/search-planner.mjs`、`src/search-session.mjs`、`src/stage-boundaries.mjs`、`src/creative-search.mjs`
- Web 前端与 Worker：`web/search-pool.mjs`、`web/solver-worker.mjs`、`web/app.mjs`、`web/result-view.mjs`、`web/index.html`、`web/i18n.mjs`
- 配置与浏览器测试稳定性：`package.json`、`tools/test-history-return-browser.mjs`、`tools/test-ui-polish-browser.mjs`

---

## 四、实测与验证汇总

1. **9 案 Keyhole 预搜索专项审计（对比 `0.3.3`）**：
   - 全解命中率：`8/9 → 9/9`（100%）；进入 Top-10：`3/9 → 4/9`；
   - **Case 98**：`48 HTM / 69.9 MCC（未入榜）→ 39 HTM / 56.6 MCC（Rank #3，OLL 34 + AUF，PLL Skip）`，追平固定前缀最优；
   - **Case 77**：`null → 46 HTM`（常规最优 31 HTM 完整保留）；
   - 平均全解耗时：`4,384 ms → 4,394 ms`（仅 +10 ms）。
2. **2-Pair 联合 PDB 剪枝能力**：
   - Face XXCross 深度 8：`5,584` 节点；Face XCross 深度 7：`349` 节点。
3. **14 案候选保留基线（`node tools/test-candidate-retention.mjs --timed`）**：
   - **14/14 全部通过**，126 条冻结解与 108 条 `0.2.0` 发布排位 100% 保持；其中 **Case 51** 从 `33 HTM` 优化至 `32 HTM / 48.3 MCC`。
4. **36 案双目标盲测基准（2,000 ms/案，`docs/blind-holdout-baseline-2026-11-22.json`）**：
   - HTM 组（24/24）：均值 `36.00 HTM`（P50 `36` / P90 `41`），均值 MCC `60.46`，均值耗时 `2,067 ms`，Keyhole 命中 `4/24`；
   - MCC 组（12/12）：均值 `53.17 MCC`（P50 `52.8` / P90 `61.3`），均值 `36.33 HTM`，均值耗时 `2,014 ms`，Keyhole 命中 `2/12`；
   - 合计 **7,298 条候选解 100% 物理回放验证通过**。
5. **Orbit-Aware 宽层/中层末槽求解器（`npm run test:wide`）**：
   - 5 步 `r/M` ZBLS（`r U R' U' M`）：`8,774` 节点，`23 ms`（含冷建表）；
   - 8 步 `r` 宽层 OLS（`r U R' U' r' F R F'`）：`120,832` 节点，`15 ms`（~8M nodes/s）；
   - 8 步 4+4 直达还原（`R U R' U' R' F R F'`）：`50,539` 节点，`46 ms`。
6. **回归与浏览器全套验证**：
   - 22 项 Node 测试全绿（含 `known-best` 14/8/22 LL-skip/22、`budget-regressions` 29/29、`boundary-sig` 3,000 对 0 误差、`cpu-governor`、`wide-endgame`、`next-phase`、`ols-search`、`slot-techniques`、`keyhole-presolve` 等）；
   - 6/6 Headless Chrome E2E 测试全绿（`ui-polish`、`ui-improvements`、`target-search`、`ui-playback`、`history-return`、`continuous`）。

---

## 五、关键工程经验沉淀（供后续迭代避坑）

1. **确定性前搜采样节拍**：`k <= 2` 的常规前搜在 `maxEvaluations = 192` 下对根态遍历顺序敏感，强化 PDB 下界时务必限定在 `target === 'cross'`、`k >= 3` 或 `extreme`，避免破坏历史保留基线。
2. **V8 热循环零对象变异**：不要在热循环中给多态宏对象动态挂属性（如 `z.firstSig = ...`），会触发隐藏类退化导致冷启动慢 ~10%；纯 `charCodeAt` 扫描 + 扁平 TypedArray 更快更稳。
3. **双轨（`best` / `joined`）剪枝上界**：收尾剪枝条件必须是 `effHtm > best.htm` 而非 `min(best.htm, joined.htm)`，否则会漏掉未合并时更短但合并后反超的候选。
4. **COOP/COEP 下的 CDP 上下文切换**：启用 `SharedArrayBuffer` 所需的响应头会在 Chrome 首次导航时短暂触发 `Cannot find default execution context`，浏览器测试的 `evaluate` 重试正则需保留该项。

---

## 六、下一步优化方案与路线图

建议遵循 **“先盲测驱动、再架构收敛、最后按需引入原生/WASM”** 的节奏推进，所有算法改动均以 `npm run bench:blind -- --compare docs/blind-holdout-baseline-2026-11-22.json <after.json>` 与 `npm run test:retention` 双验收为准。

### P0（高性价比、直接拉升搜索能力）
1. **将 Orbit-Aware PDB 推广至 `src/presearch-ida.mjs`（宽层/中层 XCross/XXCross 前搜）**：
   - 现状：`wide-endgame.mjs` 已验证 24-frame 轨道感知 PDB 在 JS 中仅需 ~180 KB 即可跑出 ~8M nodes/s；而 `presearch-ida.mjs` 在用户指定受限宽层集合（如 `URFDLBr`、`URFDLBMr`）时仍存在因参考系投影造成的下界偏松。
   - 方案：将 `wide-endgame.mjs` 中的 24-frame 坐标投影与 `eoDist`/`pairPdb` 抽成公共模块，在 `presearch-ida.mjs` 启用宽层/中层动作集时接入轨道感知下界与 `DeadEntry` 死胡同缓存。
   - 预期收益：宽层 XCross/XXCross 搜索深度可再推进 1–2 步，并显著减少无效展开。
2. **Endgame 求解服务彻底收敛（隐患 3 Step C）**：
   - 现状：`slot-search.mjs`、`endgame-search.mjs` 与 `wide-endgame.mjs` 仍各自维护部分查表/缓存入口。
   - 方案：整合为统一的 Endgame Service，共用一份 4 步反向还原球、24-frame 轨道表与 `llCache`，避免极速模式和常规模式重复计算。

### P1（上限突破与体验打磨）
3. **NISS（Normal-Inverse Scramble Switch）启发通道（仅极限模式 / 可选开关）**：
   - 在极限模式下，对逆打乱（Inverse Scramble）执行轻量伪块/Keyhole/XCross 根态探测，将高价值逆向伪块转换为正向收尾参考，用于发现常规正向难以碰到的超短步数思路（适合 FMC / 进阶学习场景）。
   - 控制约束：独立预算配额（≤8%），不污染常规 2.5 s 采样路径。
4. **观察容易度（`inspectionEase`）人工盲测校准与“教学优先”排序**：
   - 收集 20–30 条常见打乱的实战对比（纯短步 vs 易观察），微调 `inspectionEase` 权重（换手次数、首两步视野、D 层盲转、槽位连贯性），并评估是否增加“教学/易观察”排序标签。
5. **版本整理与发布（`0.3.3 → 0.4.0`）**：
   - 同步更新 `README.md`、`README.en.md`、`docs/History.md` 与 `package.json` 版本号，补充今日新增的自适应多核保护、盲练模式、观察评分、Orbit-Aware 宽层末槽与 36 案盲测说明。

### P2 / Phase 3（按需解锁外部/原生能力）
6. **Rust → WebAssembly（SIMD128）热内核移植**：
   - 当 JS 端 `presearch-ida` + `wide-endgame` 遇到单核吞吐天花板时，将零分配 IDA* 内核（已采用扁平 TypedArray，天然契合 WASM 线性内存）编译为可选 WASM 模块，预计再获得 3–5× 节点吞吐提升，同时保留纯 JS 自动回退。
7. **本地 Cube Explorer / DSH 桥接（可选插件）**：
   - 若用户需要深度 10+ 极短宽层/中层全表外公式，可通过本地 HTTP Bridge 接入本地 C++20 多线程 Cube Explorer 引擎作为可选增强后端。
