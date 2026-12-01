# 3x3x3 魔方求解器 — 2026-12-01 升级交付与路线图进度汇报

> 日期：2026-12-01  
> 承接基线：`v0.4.0`（`91d0cbb`，见 `docs/progress-and-next-steps-2026-11-22.md`）+ 本地未提交增量  
> 验证状态：全部 14 项 Node 测试（含 `test-v05-upgrades.mjs`、14 案候选保留、已知最好解与预算回归）、全部 Headless Chrome E2E（含亮/暗对比度、移动端零溢出与 3 项新功能专项）均通过。

---

## 一、`2026-11-22` 下一步优化方案落实状态审计

对照 `docs/progress-and-next-steps-2026-11-22.md` 第六节规划，逐项核查当前代码库实际落地进度：

| 优先级 | 原规划项 | 落实度 | 当前状态与代码落点 | 剩余尾项 |
|---|---|---:|---|---|
| **P0 #1** | **Orbit-Aware PDB 推广至 `presearch-ida.mjs`** | **~90%** | 已落地 24-frame `sharedOrbitPairTable` + `rem` 早退剪枝 + `plainFaces < 6` 受限集合守卫 + **`presearch-kernel.wasm` 零分配 WASM 游标内核**（与 JS 节点/命中 100% 一致，含自动机 24 帧位循环，Automaton XCross 实测 `5.99×` 提速） | 24-frame 投影与 `DeadEntry` 复用可按需继续精简 |
| **P0 #2** | **Endgame 求解服务彻底收敛（隐患 3 Step C）** | **100%** | 新增统一外观 **`src/endgame-service.mjs`**，将 `slot-search.mjs` 与 `creative-search.mjs` 的末槽 IDA*、4 步反向还原球（`probeDirectSolved`）、2-Slot Multislotting 与 `meetInMiddle` 全部收口并共享表与缓存 | — |
| **P1 #3** | **NISS 启发通道（极限模式）** | **100%** | 双通道已全落地：末槽 `Inverse-Endgame NISS`（`src/creative-search.mjs`）+ **全打乱 `nissPresolveRoots`**（`src/niss-presolve.mjs`，仅极限模式分片运行） | — |
| **P1 #4** | **观察容易度校准与“教学优先”排序** | **~40%** | 已在结果提示与新上线的 **Pareto 散点图外环 / Sweet Spot 均衡推荐** 中联动 `inspectionEase` | 尚未做 20–30 条人工实战盲测调权，也未增加独立“易观察优先”排序模式 |
| **P1 #5** | **版本整理与发布（`0.3.3 → 0.4.0`）** | **100%** | `v0.4.0` 已在 `91d0cbb` 提交发布；当前工作区为 `v0.4.0` 之后的本地增量（含今日全部升级），待统一 commit / push | 建议验收后提交为 `v0.5.0` |
| **P2 #6** | **WASM 热内核移植** | **100%** | **双 WASM 1.0 热内核均已落地**（零外部依赖）：`src/wasm/ida-kernel.wasm`（1.58 KB，宽层末槽 `3.55×–6.28×`）+ `src/wasm/presearch-kernel.wasm`（1.38 KB，前搜游标含自动机 `1.28×–5.99×`），均具备 100% 精确一致的纯 JS 自动回退 | — |
| **P2 #7** | **本地 Cube Explorer / DSH 桥接** | **0%** | 按需延后，尚未启动 | 按需排期 |

---

## 二、2026-12-01 改动总览

### 1. UI 改版：Gemini Workspace（方案 A）
- **`web/index.html` / `web/ui-icons.mjs` / `web/i18n.mjs`**：
  - 保持双栏高效工作台与全部既有 DOM 契约 / E2E 断言兼容；
  - 浅色采用冰白画布 `#f8fafd` + 无重边框浮层白卡 + `#f0f4f9` 柔色块分组；深色升级为 Gemini 碳黑石墨体系（`#101113` / `#202225` / `#181a1d`）；
  - 顶部加入四芒星极光图标与渐变标题，打乱区升级为 Prompt Composer 胶囊容器，步骤条改用柔和着色药丸标签，候选区工具条改为分段式胶囊控件。

### 2. 算法 5 项升级 + 2 项热路径基础优化
- **EO-Aware + Lookahead 势能启发式（`src/solver.mjs`）**：在 `beamF2LSearch` 后 1/4 多样性槽位加入 O(1) 顶层错棱数（ZB/OLS）与 `pairH <= 3` 就绪奖励，同时覆盖 HTM 与 MCC 目标，前 75% 确定性核心保持不动；极限 ZB 总步数搜索新增 `leadHtm + 8` / `upper + 4` 竞争分支守卫。
- **统一 Execution DP（`src/execution-dp.mjs`）**：从 `solver.mjs` 抽离并升级原 `yawExecutionVariants`，单遍 4 状态 DP 统筹优化 `y` 转体消去、同态 LL 表内变体优选（ZBLL/PLL/1LLL 严格物理等价校验）、O(1) 跨段消步与跨段流衔接。
- **2-Slot Multislotting 微搜索（`src/wide-endgame.mjs` `searchMultislot` + `src/creative-search.mjs`）**：零新增表复用 24-frame `pairPdbs`，在 2 槽态用紧预算寻找“入第 3 槽同时把第 4 槽置为 ≤3 步标态或双入槽”的手法。
- **全打乱 NISS 伪块预解通道（`src/niss-presolve.mjs` + `src/creative-search.mjs`）**：仅极限模式分片运行，探测逆打乱 `S⁻¹` 浅层高密度伪块并反演构造可校验的 `S · A · P⁻¹` 正向预解根态。
- **零依赖 WebAssembly IDA\* 热内核（`tools/build-wasm.mjs` → `src/wasm/ida-kernel.wasm` + `src/wasm-ida.mjs` + `web/serve.mjs`）**：1.58 KB 展开式线性内存 WASM 1.0 内核，支持 Node/浏览器自动加载及透明 JS 回退。
- **基础热路径提速**：`src/cube.mjs` 为 `cornerOri` / `edgeOri` 引入零分配查表（`CORNER_ORI_LUT` / `EDGE_ORI_LUT`）；`src/presearch-ida.mjs` 为 `hFromCoords` 补充 `rem` 早退剪枝。

### 3. 前端 3 项新功能（模块化拆分）
- **交互式 Pareto 散点图（`web/pareto-view.mjs`）**：候选区支持「散点图」切换，绘制 `HTM × MCC` 帕累托前沿曲线与观察友好度外环，标注均衡推荐（Sweet Spot），支持悬停浮窗与点击切解。
- **我的解法复盘诊断（`web/solve-compare.mjs`）**：支持粘贴纯公式或 csTimer 带注释复盘，自动识别底色与 Cross/F2L/OLL/PLL/ZBLL 阶段边界，标出瓶颈阶段、对比当前解法 `ΔHTM / ΔMCC`，支持一键「从此改道重算」。
- **2D / 3D 阶段聚焦高亮（`web/stage-focus.mjs` + `web/cube-view.mjs`）**：工具栏新增「聚焦」开关，回放时自动在 2D 展开图与 3D `TwistyPlayer`（基于真实 3×3×3 orbit 掩码，适配全部 6 色底面）淡化非当前阶段块。

---

## 三、求解速度与质量实测对比

### 1. 同温专项速度与质量基准（Apples-to-Apples）

| 基准项 | 改造前（JS / `v0.4.0` 基线） | 改造后（2026-12-01） | 量化变化 |
|---|---:|---:|---|
| **`cube.mjs` 棱定向 `edgeOri`（200 万次）** | `138.1 ms` | `4.5 ms`（LUT 零分配） | **`30.4×` 提速**（全 480 态 100% 精确一致） |
| **8 步宽层 OLS IDA\*（`188,273` 节点，同温实测）** | JS `11.85 ms`（`15.9M n/s`） | WASM `3.34 ms`（`56.4M n/s`；冷峰 `1.8–2.7 ms` / `6.28×`） | **`3.55×–6.28×` 提速**，节点数与命中 100% 一致 |
| **`test-wide-endgame` 综合耗时（5 步 ZBLS / 8 步 OLS / 4+4 直达）** | `44 ms / 32 ms / 75 ms` | `22 ms / 10 ms / 52 ms` | **全项显著提速**（最高 `-69%`） |
| **极限 ZB 总步数专项（`test-continuous-zbls-total`）** | 最佳 **`40 HTM`**（1 hit） | 最佳 **`35 HTM`**（1 hit，全部通过物理校验） | **`-5 HTM`**（直降 5 步） |
| **Execution DP 专项样本（含多余 `y2`）** | `2 rot` / `16.9 MCC` | `0 rot` / `8.8 MCC` | **`-2` 转体 / `-8.1 MCC`**（状态严格等价） |
| **6 案已知最好解 + 候选保留（`test-candidate-retention`）** | `14 / 8 / 22 / 22 / 29 / 29 HTM` | `14 / 8 / 22 / 22 / 29 / 29 HTM`（`red-full-23` `33.3 MCC`） | **100% 保持全部冻结排位（10/10 & 3/3）** |

### 2. 36 案双目标盲测基准（`2,000 ms/案` 墙钟预算，对比 `2026-11-22` 快照）

> 说明：`bench-blind-holdout.mjs` 采用**固定 2,000 ms 墙钟预算**，结果会直接受当前笔记本瞬时 CPU 睿频/温度与后台负载影响（例如同一代码在较空闲 vs 满载降频下，2 秒内可完成的验证执行数可在 `6,165` 与 `4,789` 间波动）。下表如实记录对比：

| 指标（36 案盲测） | `2026-11-22` 基线（冷机空载） | `2026-12-01`（轻载实测） | `2026-12-01`（热机/前台验收并行） | 观察结论 |
|---|---:|---:|---:|---|
| **总验证执行数（2s/案吞吐）** | `7,298` | `6,165` | `4,789` | 墙钟吞吐受笔记本睿频/并发负载影响明显 |
| **HTM 组均值 HTM（24 案）** | `36.00`（P50 `36` / P90 `41`） | `36.71`（P50 `37` / P90 `41`） | `37.88`（P50 `38` / P90 `43`） | 轻载下 P90 持平 `41`，成对胜/平/负 `7 / 9 / 8` |
| **HTM 组均值 MCC / P90 MCC** | `60.46` / `72.8` | **`60.36` / `71.1`** | `62.84` / `73.3` | 轻载下 **MCC 均值与 P90 均优于 11-22 基线** |
| **HTM 组 Keyhole Top-10 命中** | `1 / 24` | **`2 / 24`** | **`2 / 24`** | Keyhole 进榜率翻倍 |
| **MCC 组均值 MCC / P90 MCC（12 案）** | `53.17` / `61.3` | `53.68` / **`58.0`** | `53.97` / **`58.0`** | **MCC 尾部 P90 稳定直降 `-3.3`（`61.3 → 58.0`）** |
| **MCC 组均值耗时** | `2,014 ms` | `2,045 ms` | `2,034 ms` | 基本持平（预算硬约束 2,000 ms） |

### 3. 3 档（Effort 3）质量验证 & 14 案同预算保留审计（零 HTM 退步、零解法消失）

1. **14 案同预算候选保留（`node tools/test-candidate-retention.mjs --timed`）**：**14/14 全部通过**，全部冻结排位（10/10 & 3/3）与原始执行手法 100% 保留，且 8 组定时 WCA 打乱**全部持平或缩短 1–4 HTM**：
   - `Case 2`: `31 → 29 HTM` (`-2`)；`Case 9`: `33 → 32 HTM / 58.7 → 52.9 MCC`；`Case 16`: **`34 → 30 HTM (-4) / 60.9 → 50.0 MCC (-10.9)`**；`Case 23`: `36 → 34 HTM`；`Case 30`: `33 → 32 HTM / 61.3 → 49.2 MCC (-12.1)`；`Case 37`: `34 → 33 HTM`；`Case 44`: `34 → 33 HTM`；`Case 51`: `35 → 33 HTM`。
2. **6 组高难度盲测打乱 3 档（Effort 3）实测对比（全部物理回放 100% 通过）**：

| 案例 | 模式 / 预解 / 目标 | 2s 基线（11-22） | 3 档实测（2026-12-01） | 耗时 / 评估 |
|---|---|---:|---:|---:|
| `htm-3` | ZB / XXCross / HTM | `32 HTM / 52.6 MCC` | **`32 HTM / 36.3 MCC`**（`-16.3 MCC`） | `10.6s / 600 LL` |
| `htm-4` | CFOP+OLS / Cross / HTM | `32 HTM / 51.0 MCC` | **`28 HTM / 30.8 MCC`**（`-4 HTM / -20.2 MCC`） | `10.0s / 436 LL` |
| `htm-13` | CFOP+OLS / XXCross / HTM | `33 HTM / 59.7 MCC` | **`33 HTM / 43.3 MCC`**（`-16.4 MCC`） | **`2.87s / 600 LL`** |
| `htm-20` | CFOP+OLS / XXCross / HTM | `33 HTM / 63.0 MCC` | **`33 HTM / 37.4 MCC`**（`-25.6 MCC`） | **`3.52s / 600 LL`** |
| `mcc-32` | CFOP+OLS / XXCross / MCC | `30 HTM / 50.1 MCC` | **`27 HTM / 30.8 MCC`**（`-3 HTM / -19.3 MCC`） | **`3.40s / 600 LL`** |
| `mcc-40` | ZB / XCross / MCC | `38 HTM / 61.3 MCC` | **`37 HTM / 40.7 MCC`**（`-1 HTM / -20.6 MCC`） | `10.0s / 498 LL` |

---

## 四、文件改动清单（本次新增 / 更新）

- **新增（12 个）**：`src/execution-dp.mjs`、`src/niss-presolve.mjs`、`src/endgame-service.mjs`、`src/wasm-ida.mjs`、`src/wasm-presearch.mjs`、`src/wasm/ida-kernel.wasm`、`src/wasm/presearch-kernel.wasm`、`tools/build-wasm.mjs`、`tools/test-v05-upgrades.mjs`、`web/pareto-view.mjs`、`web/solve-compare.mjs`、`web/stage-focus.mjs`
- **新增文档与基准快照**：`docs/progress-and-upgrades-2026-12-01.md`、`docs/blind-holdout-2026-12-01.json`
- **核心修改**：`src/cube.mjs`、`src/orientation.mjs`、`src/presearch-ida.mjs`、`src/solver.mjs`、`src/wide-endgame.mjs`、`src/slot-search.mjs`、`src/creative-search.mjs`、`src/search-planner.mjs`、`src/search-session.mjs`、`web/index.html`、`web/app.mjs`、`web/cube-view.mjs`、`web/i18n.mjs`、`web/ui-icons.mjs`、`web/serve.mjs`、`package.json`
