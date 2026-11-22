# Cube Solver (ZB / CFOP) — 阶段成果总结、架构交接与下一代演进蓝图

> **文档定位**：本文档面向后续接手本项目的 AI Agent 或开发者，完整汇总了 **Phase 1 已落地的算法与 UI 改造细节**、**前期架构探讨结论（Web vs 重写 vs 插件 vs Cube Explorer）**、**不可违反的回归测试护栏**，以及 **Phase 2 / Phase 3 的大胆技术提案与分步执行清单**。
> **重要约束**：除非用户明确要求，所有修改仅在本地工作区（`d:\dsh_workspace\cube`）进行，**不要执行 `git commit` / `git push` 或远程同步**。

---

## 一、 Phase 1 已完成工作与当前基线（Baseline）

在 Phase 1 中，我们在**不改变任何确定性契约、不退步任何随机测试、通过全部 15 项 Node 测试与 6 项无头 Chrome 浏览器测试**的前提下，完成了核心算法零分配化改造与 Web UI 全面升级。

### 1.1 已落地的核心代码改造

| 模块文件 | 核心改造内容 | 关键函数 / 数据结构 |
| :--- | :--- | :--- |
| `src/cube.mjs` | 将高频 `stateKey(st)` 从 `JSON.stringify([...40 ints])` 替换为定长 40 字符 ASCII 编码（`String.fromCharCode(48 + ...)`） | `stateKey(st)` |
| `src/centers.mjs` | 预计算 24 个中心朝向帧（`CENTER_FRAMES`）与 O(1) 整数转移表（`FRAME_MOVE`）；新增 `centerFrameAfter(alg)`，O(1) 判断中心归位与修正转体 | `centerFrameAfter`, `centersSolved`, `correctCenterOrientation`, `centersAfter` |
| `src/orientation.mjs` | 用 `centerFrameAfter` + 预计算映射表替代 `JSON.stringify(centersAfter(...))` | `orientationIndex`, `whiteDown` |
| `src/presearch-ida.mjs` | 将 `searchPreSolveCombo` 与可恢复游标 `createPreSolveCursor` 彻底改为**零对象分配的扁平 `Uint8Array` 块坐标栈**（仅追踪 4 个 D 层棱块 + 最多 4 组 F2L 槽位角棱坐标）；仅在 `h === 0` 命中目标时惰性重建完整 `CubieState` | `buildCoordPlan`, `hFromCoords`, `rawMovesFor`, `searchPreSolveCombo`, `createPreSolveCursor` |
| `src/solver.mjs` | 1. **冷启动提速 22×**：`CROSS_DIST` 改为扁平 `Uint8Array(24^4)`（331 KB），新增 `pairCoordTable(slot)`（`Uint8Array(576)`）；`prepareTables` 引入 `LazyAlgMap` / `LazyDeferredMap` 惰性解析公式表（`zbll`/`zbls`/`cfop.*`）与惰性 getter（`zbllIndex`/`zbllClasses`）。<br>2. **宏与预解游标零分配化**：重写 `genMacros`、`createComputedMacroCursor`、`enumerateCrosses`、`enumerateXCrosses`、`createFacePreSolveCursor` 为原地坐标栈。<br>3. **OLS / ZBLS 全场搜索加速**：`olsPatterns` 改为整数 `coDist[2187]` 与 `eoDist[2048]` 转移表，DFS 零分配。<br>4. **末层加速与缓存**：`finish()` 增加 HTM 下界剪枝；`aufFormFor()` 在 `rot === 0` 时早退并将缓存扩容至 256；新增基于末层状态的 **LL 后缀缓存（`llCache._suffix`）**，在 `beamF2LSearch` 与 `continueFromPreSolveCursor` 中复用已评估的末层解。<br>5. **Beam 搜索创造性**：在 `beamF2LSearch` 的 1/4 多样性切片中引入 `nd.htm + 0.5 * lookahead(...)` 前瞻打分。 | `LazyAlgMap`, `LazyDeferredMap`, `pairCoordTable`, `llSuffixKey`, `lookupLlSuffix`, `storeLlSuffix`, `beamF2LSearch`, `continueFromPreSolveCursor` |
| `src/search-session.mjs` | 1. 跨预解根共享 `sharedBestHtm` 支配剪枝。<br>2. 修正多候选（`resultCount > 1`）下的 `bestControl.bestHtm` 截断阈值为第 `resultCount` 名的 HTM（未满 `resultCount` 前为 `Infinity`）。<br>3. 修复 `liveBeamCapacity` 阻塞饥饿（动态保留活动余量）及 `contexts.size >= capacity` 根池满死锁（新增 `reclaimColdRoot()` 淘汰冷分支）。 | `createSingleColorSession`, `reclaimColdRoot`, `retireGroup` |
| `web/index.html`<br>`web/app.mjs`<br>`web/i18n.mjs` | 1. 深/浅色主题 WCAG 对比度调优，移除跨主题切换会产生竞态的 `background` CSS 过渡。<br>2. 公式等宽字体栈升级（`Cascadia Mono` / `JetBrains Mono`），宽层芯片斜体区分 `l` 与 `1`。<br>3. 补齐全部阶段左边框主题色（`Cross`/`F2L`/`ZBLS`/`ZBLL`/`OLL`/`PLL`/`COLL`/`OLLCP`/`OLS`/`VLS`/`1LLL`）。<br>4. 新增转动集合右侧“全选”复选框（`#facesAll`，默认选中 `U R F D L B r`，取消全选回退默认）、2D/3D 倍速切换（`0.5×` / `1×` / `2×`）、点击单步 `.move-token` 直接跳步、键盘快捷键（`←`/`→`/`Space`/`Ctrl+Enter`）、极限模式实时节点速率（`k/s`）与 LL 缓存命中显示，并补齐中英双语词条。 | `renderMoveTokens`, `syncFaceSelection`, `DEFAULT_FACES`, `speedToggle` |

### 1.2 Phase 1 实测性能基线

- **冷启动建表 (`prepareTables`)**：`1,918 ms` → **`87 ms`**（**22× 提速**）
- **Joint IDA* 预解搜索吞吐**：`~5.2M 节点/秒` → **`26M–36M 节点/秒`**（**5×–6.7× 提速**）
- **8 组盲测 WCA 打乱（2.5s 预算）**：平均步数从 `32.25 HTM` 降至 **`30.25 HTM`**（**平均缩短 2.00 HTM**，6 组提升、2 组持平、0 退步；同预算预解节点数从 `6.78M` 增至 `26.25M`）
- **3s 极限模式冷启动（`white/full/auto/k2`）**：最佳解从 `32 HTM (MCC 58.3)` 提升至 **`28 HTM (MCC 49.7)`**；预解节点 `29,299 → 1,672,860`（**57×**），LL 评估 `9 → 872`（**97×**，外加 `349` 次 LL 后缀缓存命中，命中率 29%）。

---

## 二、 铁律护栏：接手 Agent 必须遵守的测试与不变量

本仓库拥有极其严格的自动化回归测试集。**任何代码修改后，必须确保以下 21 个测试全部通过**。

### 2.1 算法与契约不变量（Node 测试）

1. **游标恢复等价性（Exact Cursor Resumption Parity）**：
   - `tools/test-search-resumption.mjs` 与 `tools/test-continuous-search.mjs` 会严格校验：将 `createPreSolveCursor`、`createFacePreSolveCursor`、`createComputedMacroCursor` 分成小步 `step(quantum)` 多次调用，其访问的**总节点数（`nodes`）**与产出的**候选序列**必须与一次性跑完 **100% 逐字一致**。
   - **警告**：修改这几个游标的剪枝或遍历顺序时，必须同步保持单次运行与分段游标完全同构。
2. **ZBLL 优先语义（Zero-Rotation ZBLL Preference）**：
   - 在 `src/solver.mjs` 的 `finish()` 中，当处于 ZB 模式且存在 `rot === 0` 的 ZBLL 解时，即使 `tables.zbls` 中某条长公式意外跳过末层且少 1 步，也优先保留正规 ZBLL 解（`tools/test-known-best.mjs` 中会校验 `white-full-22` 等基准解的阶段结构）。
3. **跨根支配剪枝与缓存的退回安全**：
   - 在 `continueFromPreSolveCursor` 中，若命中 `llCache._suffix` 或触发 `sharedBestHtm` 剪枝，**必须正确弹出 DFS 栈帧（`stack.pop(); path.pop();`）**，否则会导致游标死循环。

### 2.2 Web UI 几何与样式不变量（无头 Chrome 测试）

浏览器测试通过 CDP 直接断言计算样式与 DOM 坐标，修改 `web/index.html`、`web/app.mjs`、`web/i18n.mjs` 时**绝对不可破坏**以下断言：
1. **对比度与无动画竞态**（`tools/test-ui-polish-browser.mjs`）：
   - `body` 与 `button` **不要加 `transition: background ...`**（无头 Chrome 软件渲染在切换深浅主题 300ms 后截色时，若背景色仍在过渡会导致 WCAG 对比度 `< 4.5` 断言失败）。
   - 深色模式下 `contrast(panel, bg) >= 1.3`、`contrast(border, panel) >= 1.8`；深/浅模式下 `#solve` 主按钮文字与背景对比度 `>= 4.5`，`.field label` 与 `.card` 对比度 `>= 4.5`。
2. **字号与尺寸硬性要求**：
   - `.stat .k, .step .tag small, .mini, .playback-controls button, #bestHistory` 的 `font-size` 必须 **`>= 12px`**。
   - `.step .tag small` 的 `font-size` 必须**严格小于** `.step .tag` 的 `font-size`（当前为 `12px < 13px`）。
   - `#sTotal` 与 `#sMcc` 的 `font-size` 必须**严格等于 `20px`**（`tools/test-ui-improvements-browser.mjs`）。
   - `body` 的 `font-family` 首项必须为 `"Microsoft YaHei"`；`.cube-viewport` 高度必须为 `280px`；`main > .card` 宽度 `< 360px`（`tools/test-history-return-browser.mjs` / `tools/test-target-search-browser.mjs`）。
3. **DOM 结构与布局对齐**：
   - 左侧设置面板保持 `3` 个 `.settings-section`；`main h2` 保持 `['打乱', '解法']`；`.stats .stat` 保持 `2` 个（HTM 与 MCC）。
   - `#random`, `#solve`, `#deep`, `#pauseSearch` 四个按钮在桌面端和 `390px` 移动端都必须在**同一水平行**（`top` 差值 `< 1px`），且 `390px` 视口下 `document.documentElement.scrollWidth <= innerWidth` 零横向溢出。
   - `#faces .chip` 必须保持 8 列网格（第一行 8 个，第二行 7 个）。
   - `.playback-controls button` 必须只有 4 个按钮（`['前一步', '后一步', '播放', '暂停']`），**新增控制项请放在 `.cube-bar` 而不要塞进 `.playback-controls`**。
   - 切换为英文（`en`）时，页面所有可见文本节点**不得残留任何中文字符**（`/[\u4e00-\u9fff]/` 检测必须为空数组 `[]`）。

### 2.3 一键回归测试命令（Windows PowerShell 5.1）

> **注意**：当前环境默认 Shell 为 Windows PowerShell 5.1，不支持 `&&` 连接符，请使用 `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }` 或如下循环脚本：

```powershell
$allTests = @(
  'src/test-cube.mjs',
  'tools/test-presearch-ida.mjs',
  'tools/test-cfop.mjs',
  'tools/test-target-search-updates.mjs',
  'tools/test-ols-search.mjs',
  'tools/test-continuous-zbls-total.mjs',
  'tools/test-continuous-search.mjs',
  'tools/test-search-resumption.mjs',
  'tools/test-solution-equivalence.mjs',
  'tools/test-target-contract.mjs',
  'tools/test-budget-regressions.mjs',
  'tools/test-known-best.mjs',
  'tools/test-ui-result-model.mjs',
  'tools/test-solution-text.mjs',
  'tools/test-worker.mjs',
  'tools/test-ui-polish-browser.mjs',
  'tools/test-ui-improvements-browser.mjs',
  'tools/test-target-search-browser.mjs',
  'tools/test-ui-playback.mjs',
  'tools/test-history-return-browser.mjs',
  'tools/test-continuous-browser.mjs'
)
foreach ($t in $allTests) {
  Write-Host "=== RUN $t ==="
  node $t
  if ($LASTEXITCODE -ne 0) { throw "Test failed: $t" }
}
```

---

## 三、 前期架构探讨总结：网页版 vs 重写语言 vs 插件化 vs 接入 Cube Explorer

围绕“当前程序应该保留网页版、重写语言、做成插件还是接入 Cube Explorer”，我们的调研与技术评估结论如下：

### 3.1 为什么本项目的核心价值不可被 Cube Explorer 直接替代？
- **Cube Explorer (Kociemba Two-Phase)** 的本质是陪集空间（$H = \langle U, D, R^2, L^2, F^2, B^2 \rangle$）的最短步数机器求解器。它能在毫秒级给出 18~20 HTM 的全局近似最优解，但它的解**没有人类复原阶段结构**（没有 Cross / XCross、没有 F2L 槽位插入、没有 OLL/PLL/ZBLS/ZBLL 阶段划分，也不考虑手指顺手度 MCC 与换手惩罚）。
- **本项目 (Cube Solver ZB/CFOP)** 的护城河是**“人类可理解、可复现的阶段化创造性解法搜索”**：Joint IDA* 预解（XCross~XXXXCross + 自由标态对） + 人类 F2L 宏与现场推导触发器 + 完整 ZBLS/ZBLL/CFOP 扩展库 + MCC 手法评分。

### 3.2 四种架构形态的效果与速度预测对比

| 方案形态 | 适用场景 | 预计速度提升（相对优化前 JS） | 开发投入与维护成本 | 结论与推荐度 |
| :--- | :--- | :---: | :---: | :--- |
| **1. 纯 Web 版深度优化（Phase 1 已完成）** | 零安装即开即用、3D/2D 交互回放、跨设备分享 | **5× ~ 57×**（已实测达成） | 低，与现有 UI/测试 100% 兼容 | **核心基座，必须保留** |
| **2. 核心计算层 Rust → WebAssembly (SIMD128) + 保留现有 Web UI** | 在浏览器内追求极致吞吐，同时不重写 UI | **25× ~ 60×**（单核 IDA* 达 1.5~2.5 亿节点/秒，相对 Phase 1 再快 5×~8×） | 中（仅需用 Rust 重写 ~800 行坐标搜索内核，导出 TypedArray 接口） | **最推荐的语言级演进方向**（不要推翻 Web 前端重写桌面 GUI） |
| **3. 多 Worker 并行 + `SharedArrayBuffer`** | 极限模式（Continuous Search）与多底色同时搜索 | 在单核优化基础上再乘 **4× ~ 6×**（多核满载） | 中低（改造 Worker 调度池） | **Phase 2 性价比最高的速度突破点** |
| **4. 接入 Cube Explorer / 本地 Kociemba 引擎（混合双引擎）** | 1. 双向对照（人类解 vs 机器理论下界）<br>2. 尾段残局最优拼接<br>3. 把机器解“翻译”为人类阶段 | 残局（最后 2 槽 + LL）求解速度提升 **100×+** 且步数达到数学最优 | 中（通过本地 HTTP Bridge 或内置轻量 Kociemba WASM 模块通信） | **极具价值的“外挂增强包”** |

---

## 四、 下一步大胆建议与技术蓝图（Phase 2 & Phase 3）

为了让这个求解器从“优秀的 ZB/CFOP 搜索器”进化为**“具备顶级 FMC 创造力与准实时极限搜索能力的魔方分析工作台”**，建议接手 Agent 按以下四个维度推进：

---

### 提案一：【算法创造性与破局步数】打破刚性阶段边界（预计平均再减 1.5 ~ 3.0 HTM）

目前的搜索器仍然受限于“先对齐 D 层 Cross → 再逐槽 F2L → 最后查表 LL”的刚性边界。人类顶尖高手（以及高水平复盘）最惊艳的解法往往来自**跨阶段借步与消步**：

#### 1.1 Pseudo-Cross / Keyhole（错位底十字预解，极具创造性！）
- **痛点**：很多打乱在 `D` 层偏转 `D`、`D'` 或 `D2` 的状态下，只需 4~5 步就能同时拼好 Cross + 1~2 组 F2L 槽位（即 Pseudo-XCross / Keyhole），但如果强行在预解结束时对齐 D 层，反而会打碎已经成型的角棱对！
- **方案**：
  - 在 `src/presearch-ida.mjs` 与 `src/solver.mjs` 中引入 **`pseudoD` 偏移状态（$d \in \{0, 1, 2, 3\}$，代表 D 层相对中心未对齐的 $0^\circ, 90^\circ, 180^\circ, 270^\circ$）**。
  - 预解允许在 $d \neq 0$ 时判定“伪十字 + $k$ 个伪槽位”达成；在后续 F2L 宏展开中，对于未完成的槽位允许使用 Keyhole 自由进出，直到 F2L 最后一个槽插入前或插入后补上一记 `D / D' / D2` 归位。
  - **预期效果**：在 XCross / XXCross 目标下将涌现大量人类惊叹的“借位巧解”，平均步数可显著突破现有刚性 XCross 下界。

#### 1.2 跨段动作相消感知（Cancellation-Aware LL Scoring，零成本减步！）
- **痛点**：目前 `finish()` 在评估数百条 ZBLS / ZBLL / OLL / PLL 公式时，只看公式本身的 `htm`（加上前导/尾随 `U` AUF），等到最后输出 `cleanSteps()` 时才去合并相邻阶段的同轴动作。这意味着：**一条本可以与 F2L 末尾动作 `R'` 发生 2 步相消（如 `R' + R U R' ...` → `U R' ...`，净省 2 步！）的略长 ZBLL 公式，在 `finish()` 阶段就被当成次优解丢弃了！**
- **方案**：
  - 在 `LazyAlgMap` 解析每条末层公式（及前导 `U` 变体）时，预提取其**首动作轴与幂次（`firstFace, firstPow`）**和**第一段同轴交换掩码**。
  - 在 `src/solver.mjs` 的 `finish()` 与 `cfopFinish()` 中，传入当前 F2L 路径的**末尾动作（`lastMove`）**。
  - 计算有效步数时直接加上相消修正：`effectiveHtm = rawHtm - cancelSaving(lastMove, entry.firstMove)`（同面反向相消 `-2 HTM`，同面合并 `-1 HTM`）。
  - **注意**：对 `llCache._suffix` 的 key 只需附带末尾动作的轴号（0..6，仅 7 种状态），既不破坏缓存命中率，又能精确选出能与 F2L 尾动作无缝消步的 LL 公式！
  - **预期效果**：实现难度极低（约 40 行代码），100% 不增加搜索树节点，却能直接让大量解凭空缩短 **1 ~ 2 HTM**！

#### 1.3 最后两槽（L2S: Last 2 Slots + EO）双向 Meet-in-the-Middle (MITM)
- **痛点**：当前 F2L 到最后 1~2 个槽时，依靠单槽宏库（`f2l` / `zbls`）或正向深度受限的 `zblsTotalSearch`（深度 8~9）。当最后两槽互相纠缠时，逐槽拆解需要 13~16 步，而联合解（Multi-slotting）往往只需 7~9 步。
- **方案**：
  - 从“F2L 全解 + 顶层 EO 已解（即 ZBLL 入口状态）”出发，逆向生成深度 4（或 5）的 **L2S 逆向特征哈希表**（仅编码最后两个指定槽位的 2 角 2 棱位置朝向 + 其余顶层棱块 EO，状态可通过紧凑 `Uint32Array` 哈希存储，内存 `< 8 MB`）。
  - 当 F2L 剩最后 2 槽时，正向只需搜索 4~5 步即可与逆向表碰撞，直接拼出 **8~10 步的 L2S + EO 一步到位解（Multi-slotting ZBLS）**！

---

### 提案二：【极限模式与多核并发】Web Worker 线程池 + `SharedArrayBuffer`

目前 `web/solver-worker.mjs` 在极限模式（Continuous Search）下只是**单线程时间片轮转**（单核跑 6 个底色或单底色的几百个预解根）。

#### 2.1 多 Worker 分片并行架构
- **方案**：
  - 新增 `src/parallel-search-coordinator.mjs`（或在主 Worker 内派生 `min(6, navigator.hardwareConcurrency)` 个子 Worker）：
    - **多底色模式**：每个底色（如 `U, D, F, B, R, L`）独占一个独立 Worker 并行推进 `ContinuousSearchSession`，耗时直接除以底色数！
    - **单底色极限模式**：将 `jobs`（按 `k`、槽位组合 `slots` 和观察朝向 `frame`）按哈希分片给 $N$ 个 Worker，或者 1 个 Worker 专职高速生产预解 `roots`，其余 $N-1$ 个 Worker 专职消费 `continueFromPreSolveCursor` 与 `zblsTotalSearch`。
  - **跨线程共享状态**：
    - 若环境支持 `SharedArrayBuffer`，将 `CROSS_DIST`（331 KB）、`PAIR_COORD_DIST`、`sharedBestHtm` 放在共享内存中，各 Worker 零拷贝读取启发式表并实时同步全局最优步数上界。
    - 若环境未开启 COOP/COEP headers，自动退化为每 60ms `postMessage` 广播一次 `{ bestHtm, topKeys }`，零兼容风险。

#### 2.2 UCB1 / Bandit 自适应预解根调度
- **痛点**：目前 `src/search-session.mjs` 中 `activate()` 的优先级公式为静态的 `g.root.estimate + 2 * Math.log2(1 + g.turns)`。有些 `estimate` 看似低的预解根陷入局部死胡同，而有些稍长 1 步的预解根能快速产出多组 F2L 连带解。
- **方案**：为每个 `group` 记录 `bestProgressScore`（已到达的最大 `popcount(mask)` 与最小剩余启发值 `h`），采用 **UCB1 探索-利用平衡公式**动态调整调度权重，让有希望的分支更快拿到算力。

---

### 提案三：【混合双引擎与插件生态】接入 Cube Explorer & WASM 加速

针对用户之前尝试过的“做成插件”或“接入 Cube Explorer”，建议采用**“松耦合本地桥接 + 内置 WASM 核心”**的双轨策略：

#### 3.1 本地 Cube Explorer HTTP / CLI 桥接器（`tools/ce-bridge.mjs`）
Cube Explorer 自带内置 Web Server（默认端口 `8081` 或可通过命令行/剪贴板交互）。我们可以提供一个极简本地桥接脚本 `node tools/ce-bridge.mjs`：
1. **理论下界标尺（Optimal Lower-Bound Badge）**：
   - 在 Web UI 求解任意打乱时，后台异步向本地 Cube Explorer 请求该打乱的 18~20 步机器最优解，在 UI 顶部显示 `理论最优: 19 HTM | 当前人类解: 25 HTM (差值 +6)`，让玩家一眼看清当前打乱还有多少压步空间！
2. **机器解“人类化拆解器”（Humanizer / Skeleton Analyzer）**：
   - 把 Cube Explorer 找到的短解输入本项目的状态分析器（复用 `inspectPreSolve` + 阶段识别器），自动标注它在第几步隐式完成了哪个底色的 Cross/XCross、是否有 Commutator 插入空间。
3. **残局委托求解（Endgame Offloading）**：
   - 当 F2L 完成 2~3 组后，把剩余状态作为子问题发给二阶段求解器求 10~12 步最短收尾，并筛选其中符合 `faces` 限制的解并入候选排行。

#### 3.2 核心 IDA* 与宏搜索的 Rust → WASM 模块（可选高阶加速）
- 不需要重写整个项目，只需将 `src/presearch-ida.mjs` 中的 `buildCoordPlan` + 扁平坐标 IDA* 改写为 ~400 行独立 Rust 模块，利用 WebAssembly `simd128` 的 `i8x16_swizzle` 指令（**一条 CPU 指令同时完成 16 个魔方块的位置+朝向置换**）。
- 导出 `step_presearch_cursor(...)` 供 JS 游标透明调用，不支持 WASM SIMD 时无缝回退到 Phase 1 已优化的 TypedArray JS 版本。

---

### 提案四：【UI / UX 进阶】从“求解器”升级为“解法研究工作台”

在遵循第 2.2 节所有浏览器测试几何约束的前提下，可以继续增强以下体验：
1. **跨段消步高亮（Cancellation Badges）**：
   - 当 `Cross → F2L` 或 `F2L → ZBLS/ZBLL` 边界发生动作合并/抵消时，在 `.step` 之间或 `.move-token` 上用特殊微章标出 `(-1 消步)` / `(-2 消步)`，直观展示为什么这条解总步数更短。
2. **预解分支对比树（Root → Continuation Tree）**：
   - 在候选列表旁提供“按预解根分组”视图切换：展示同一个 6 步 XCross 下，走 `ZB`、走 `CFOP (COLL)`、走 `VLS` 分别得到多少步，方便对比不同末层路线的优劣。
3. **手法动作分解提示（MCC Fingertrick Breakdown）**：
   - 鼠标悬停在某个阶段的 `MCC` 或步数上时，显示该段公式的预估换手次数（Regrips）、双层拨指与非顺手动作扣分明细。

---

## 五、 给接手 Agent 的分步执行清单（Actionable Checklist）

如果用户让你直接开始下一阶段开发，建议按以下优先级循序渐进（**每完成一小步即运行一次回归测试**）：

- [ ] **Step 1（P0 · 高收益低风险）：实现跨阶段消步感知末层评估（Cancellation-Aware `finish()` / `cfopFinish()`）**
  - **修改位置**：`src/solver.mjs` 中的 `LazyAlgMap`、`finish()`、`cfopFinish()`、`llSuffixKey()`。
  - **要点**：解析末层公式时预存首动作 `(face, pow)`；`finish()` 接收前序最后一步 `lastMove` 计算 `cancelSaving`（0/1/2 步）；`llSuffixKey` 加入 `lastMoveFace`（0..6）。
  - **验证**：运行 `node tools/test-known-best.mjs`、`node tools/test-cfop.mjs`、`node tools/test-budget-regressions.mjs`，并对比 8 组盲测打乱平均 HTM。

- [ ] **Step 2（P0 · 创造性突破）：实现 Pseudo-Cross / Keyhole 错位预解与归位**
  - **修改位置**：`src/presearch-ida.mjs`（允许 D 层带 `D/D'/D2` 预偏置的块坐标目标）、`src/solver.mjs`（在 F2L 尾段自动插入 `D/D'/D2` 归位并计入步数）。
  - **要点**：作为可选或极限模式增强分支加入，不破坏原有精确 `target: 'cross'` 的契约（`tools/test-target-contract.mjs` 要求 `target: 'cross'` 结束时 D 层必须已对齐）。

- [ ] **Step 3（P1 · 极限模式吞吐翻倍）：多底色 / 极限模式多 Worker 并行池**
  - **修改位置**：`web/solver-worker.mjs`、`web/app.mjs`、`src/search-session.mjs`。
  - **要点**：当勾选多个底色（如全选 6 底色）进行普通求解或极限搜索时，使用 Worker Pool 并行跑不同底色并实时汇总 `diagnostics` 与 `results`；保持 `searchSnapshot()` 结构与现有 6 项浏览器测试完全兼容。

- [ ] **Step 4（P1 · 尾段爆发力）：L2S (Last 2 Slots + EO) 逆向深度 4 哈希表与双向碰撞**
  - **修改位置**：`src/solver.mjs`（新增惰性初始化的 L2S 逆向哈希表，在 `zblsTotalSearch` 或 `beamF2LSearch` 剩 2 槽时触发查询）。

- [ ] **Step 5（P2 · 外部生态联动）：编写本地 Cube Explorer 桥接与理论最优对比工具**
  - **新增文件**：`tools/ce-bridge.mjs`（完全独立，不影响现有回归测试），支持将本地 Cube Explorer 或二阶段求解器接入 Web 端显示理论最优下界与残局补全。

---

## 六、 最初 Neon 模型方案 vs 当前落地状态逐项核对表（供其他 Agent 交叉审计）

方便接手 Agent 逐项核对最初提案中的每一项是否已落地，或留在 Phase 2 / Phase 3：

| 原始方案模块 | 具体子项 | 当前状态 | 落地位置 / 备注 |
| :--- | :--- | :---: | :--- |
| **一、UI 美化 1** | 等宽字体栈升级（区分 `l` 与 `1`）+ 宽层斜体 | **已完成** | `web/index.html` (`--font-alg`, `#faces .chip[data-kind="wide"]`) |
| **一、UI 美化 1** | 转动集合右侧快捷按钮 | **已完成（按用户最新指令定制）** | 先实现了 `面转/+r/全部`，后按用户要求改为与求解底色一致的单个 **`全选` (`#facesAll`)**，默认选中 `U R F D L B r` |
| **一、UI 美化 1** | 英文下拉框 `Full solve` 截断修复 | **已完成** | `web/index.html` (`#goalOptions` 列宽比例 `1.32fr .74fr .94fr`) |
| **一、UI 美化 2** | 思考强度数字旁预计秒数提示 | **已按用户要求移除** | 先实现了 `约 xx 秒`，后按用户要求移除，仅保留简洁数字 `1..5` |
| **一、UI 美化 3** | `#sTotal / #sMcc` 浅色发灰修复 + 补齐 CFOP/扩展阶段颜色 | **已完成** | `web/index.html`（高对比度纯色 `20px` + `OLL/PLL/COLL/OLLCP/OLS/VLS/1LLL` 专属色条） |
| **一、UI 美化 3** | 点击单步 `.move-token` 直接跳转到该步 | **已完成** | `web/app.mjs` (`renderMoveTokens` 绑定 `seekPlaybackMove(moveIdx)`) |
| **一、UI 美化 3** | 2D/3D 播放倍速（`0.5× / 1× / 2×`）与键盘快捷键（`←/→/Space/Ctrl+Enter`） | **已完成** | `web/index.html` (`#speedToggle`) + `web/app.mjs` (`play2d` & `twisty.tempoScale`) |
| **一、UI 美化 4** | 极限模式实时速率（`k/s`）与末层缓存命中统计 + 搜索脉冲指示 | **已完成** | `web/app.mjs` (`#searchProgress`) + `web/index.html` (`#status[data-state="searching"]`) |
| **二、算法速度 1** | 零分配增量坐标 `presearch-ida.mjs` + `CROSS_DIST` 改 `Uint8Array(24^4)` | **已完成** | `src/presearch-ida.mjs` (26M–36M nodes/s) + `src/solver.mjs` (`CROSS_DIST`, `pairCoordTable`) |
| **二、算法速度 2** | 修复末层缓存：改为基于末层状态的 **LL 后缀缓存 (`llCache._suffix`)** | **已完成** | `src/solver.mjs` (`llSuffixKey`, `lookupLlSuffix`, `storeLlSuffix`) |
| **二、算法速度 3** | 优化 `finish()` (ZB) HTM 下界剪枝与 `aufFormFor()` (`rot===0` 早退 + 256 容量) | **已完成** | `src/solver.mjs` (`finish`, `aufFormFor`) |
| **二、算法速度 4** | `prepareTables()` 按需惰性初始化（1,918ms → 87ms） | **已完成** | `src/solver.mjs` (`LazyAlgMap`, `LazyDeferredMap`, 惰性 `zbllIndex/zbllClasses`) |
| **二、算法速度 5** | 消除热路径 `JSON.stringify(centersAfter)` 与 `stateKey` 分配 | **已完成** | `src/cube.mjs`, `src/centers.mjs` (`centerFrameAfter`), `src/orientation.mjs` |
| **二、创造性 1** | `genMacros` / `createComputedMacroCursor` 零分配坐标化 + `beamF2LSearch` 1/4 多样性席位加入 `lookahead` | **已完成** | `src/solver.mjs` (`genMacros`, `createComputedMacroCursor`, `beamF2LSearch`) |
| **二、创造性 1b** | 进一步扩展更多空槽/Sledgehammer/宽层触发器语法 | **待做 (Phase 2)** | 需配合确定性游标与盲测集独立开关评估 |
| **二、创造性 2** | 预解内部有限执行转体（0~1 次 `x/y/z`） | **待做 (Phase 2)** | 对应 `docs/target-aware-next-steps.md` 的 D 项 |
| **二、创造性 3** | 表外 ZBLS / OLS 整数坐标增量表（`coDist[2187]` / `eoDist[2048]`） | **已完成（面转零分配）** | `src/solver.mjs` (`olsPatterns`, `findOlsAlgorithms`, `zblsTotalSearch`)；Phase 2 可进一步放开宽层/中层 ZBLS |
| **二、极限模式 1** | 解除 `contexts.size >= capacity` 根池满容死锁 | **已完成** | `src/search-session.mjs` (`reclaimColdRoot`, `retireGroup`) |
| **二、极限模式 2** | 解除 `liveBeamCapacity` 阻塞 | **已完成** | `src/search-session.mjs`（动态保留活动余量 `liveBeams.size + min(8, activeCapacity)`） |
| **二、极限模式 3** | 跨根共享物理状态去重与支配剪枝 (`sharedBestHtm`) + `htmCutoff` TOP-K 安全截断 | **已完成** | `src/search-session.mjs` + `src/solver.mjs` (`continueFromPreSolveCursor`) |
| **二、极限模式 4** | 极限模式 60s+ 的 2-slot (L2S) 联合搜索 & 多波次策略切换 | **待做 (Phase 2)** | 见本文第四节提案一 1.3 |
| **三、Phase 2/3** | 多 Web Worker 并行池 / Rust→WASM / 本地常驻进程 / Cube Explorer 桥接 | **待做 (Phase 2/3)** | 见本文第四节提案二、提案三 |

---

## 七、 附录：最初 Neon 模型给出的完整调研与方案原文（完整归档）

> 以下为项目初期只读调研阶段由 Neon 模型输出的完整原始报告全文（共 14,708 字符，一字未删），供后续接手 Agent 对照参考：

我已经对项目源码、回归测试、历史日志、界面截图和插件目录做了完整调研，并在本机跑了一轮只读微基准与端到端剖析（**未修改任何文件**）。下面按你的三个需求给出一份基于实测数据的诊断与改造方案。

---

## 一、UI 美化与交互优化建议

结合 [web/index.html](file:///d:/dsh_workspace/cube/web/index.html)、[web/app.mjs](file:///d:/dsh_workspace/cube/web/app.mjs) 以及现有深浅色截图（如 [target-ui-compact-chinese-desktop-2026-11-06.png](file:///d:/dsh_workspace/cube/docs/target-ui-compact-chinese-desktop-2026-11-06.png)、[ui-solution-layout-dark-desktop-2026-11-06.png](file:///d:/dsh_workspace/cube/docs/ui-solution-layout-dark-desktop-2026-11-06.png)），当前界面的功能完整性、响应式适配和深浅色对比度已经不错，但仍有几处**视觉质感与高频操作痛点**可以明显提升：

1. **修复高辨识度字体与截断瑕疵（立竿见影）**
   - **转动集合中 `l` 与 `1` 混淆**：当前 `--font-alg` 在 Windows 上回退到 Consolas/微软雅黑，且 `faces` 按钮里的小写宽层 `l` 极像数字 `1`。建议给宽层/中层加轻微视觉区分（例如 `r l u d f b` 改用斜体或不同底色标签、或换带弯钩 `l` 的等宽字体栈如 `"JetBrains Mono", "Cascadia Mono", Consolas`，同时在 `faces` 网格里用分隔线把 `面转 | 宽层 | 中层` 分成 3 组，外加一键预设按钮：`纯面转 / 常用(+r) / 全动作`）。
   - **英文下拉框截断**：深色英文截图中 Target 列的 `Full solve` 被截成 `Full solv`，可将 `.grid3` 列宽改为按内容分配（如 `1.35fr 0.75fr 0.9fr`）或缩减内边距。
2. **左侧配置栏减压与层次重构**
   - 左侧单列目前堆叠了约 15 个控件，初次打开略显“表单密集”。建议把**高频项**（打乱、操作按钮、底色、目标、思考强度）与**进阶约束**（转体上限、预解段上限、总 HTM 上限、CFOP 扩展、检查指定预解）用轻卡片底色或可记忆的折叠区做视觉权重分层；思考强度滑块下方增加刻度文字（如 `1 极速(2s) · 3 标准(10s) · 5 深度(40s)`），让用户直观知道拖动滑块意味着什么。
3. **右侧解法区与魔方视口质感升级**
   - **卡片与留白节奏**：结果未展开候选列表时，右侧下方大片空白，而步骤列表和候选列表边框线条偏“平”。可以增加微妙的层次感（顶部概览条整合 `HTM / MCC / 转体 / 阶段数 / 方法徽章`，取消 `sTotal/sMcc` 的竖向渐变文字——在浅色模式下渐变发灰，改用高对比度纯色 + 小字单位）。
   - **步骤条交互强化**：当前点击步骤条只能跳到该阶段末尾；可以在每个 `.move-token` 上直接支持**点击任意单个动作跳转到该步**，并在阶段右侧展示该段的 MCC 小计或来源微标（`库` / `计算` / `空槽` / `多组` / `表外`），同时给 `OLL / PLL / COLL / OLS / 1LLL` 补上与 `Cross/F2L/ZBLS/ZBLL` 同样完整的阶段色条（目前 [web/index.html](file:///d:/dsh_workspace/cube/web/index.html#L84-L90) 只定义了 ZB 路线的阶段颜色，CFOP 的 OLL/PLL/OLS 退回了默认蓝色）。
   - **2D/3D 播放控制**：补充**播放速度档位**（0.5× / 1× / 2×，目前 2D 写死 600ms，3D 用默认速度）和**键盘快捷键**（`←/→` 单步、`Space` 播放/暂停、`Enter` 求解），并在 3D 视口加一个一键回正视角按钮。
4. **搜索中 / 极限模式的实时可视化反馈**
   - 目前极限模式运行状态只用一行纯文本 `#searchProgress` 和折叠的纯文本 `#preDiagnostics` 展示。建议增加一个轻量**实时仪表条**（当前最佳 HTM/MCC 刷新高亮动画、已搜节点/每秒速率、活跃分支与内存占用进度条），暂停/停止/新突破时有明确视觉反馈，不用每次点开“搜索详情”读日志。

---

## 二、算法优化诊断与方案（速度 · 创造性/范围 · 极限模式）

### 0. 先看本机实测的性能真相（最关键的发现）

在白底默认打乱（强度 3、10 秒预算、`white-full-22`）上做只读剖面分析，得到如下实测数据：

| 环节 | 本机实测耗时 / 吞吐 | 瓶颈根因（源码定位） |
|---|---:|---|
| `prepareTables()` 冷启动 | **1,697 ms** | [solver.mjs:372-389](file:///d:/dsh_workspace/cube/src/solver.mjs#L372-L389) 启动时一次性把 `vlsBase` 展开 4×4=16 倍并跑 `correctCenterOrientation` + `applyAlg` + `mccOf`；同时全量解析 10.4 万条 ZBLL 和 7 万条 1LLL，即使当前没开 CFOP/1LLL/OLS。 |
| 10 秒全解中 `evaluationsMs` | **6,918 ms（占 69%！）** | 预解 775 万节点只花 3.1 秒；真正吃掉近 7 成时间的是 F2L 宏展开（271 节点花 2.35 秒）和末层评估（285 次花 4.56 秒）！ |
| 单次 ZB 末层 `finish()` | **6.17 ms（前槽）/ 11.06 ms（后槽）** | 对比 `finishCFOP()` 仅 **0.24 ms**（快 25~46 倍）。[solver.mjs:983-1052](file:///d:/dsh_workspace/cube/src/solver.mjs#L983-L1052) 里 4×AUF 内反复调用 `genMacros`、`insertionAlternatives × rotationExchangeVariants × ergonomicVariants`、整条解重算 `algSpeed`，且 [aufFormFor](file:///d:/dsh_workspace/cube/src/solver.mjs#L1515) 缓存上限仅 **16** 条导致疯狂清空重建！后槽还要分别 `y` 到 FR 和 FL 各算一遍。 |
| 单次 `genMacros()` | **13.15 ms / 次** | [solver.mjs:603-645](file:///d:/dsh_workspace/cube/src/solver.mjs#L603-L645) 用 18 面全量 `cloneState + applyMove` 跑 IDA*，到叶子才用 `humanInsertion` 过滤，大量节点都在搜非法串。 |
| 预解游标吞吐（面转 vs 宽层） | **面转 2.14M/s** / **宽层 5.27M/s** | 离谱的倒挂：面转反而比宽层慢 2.5 倍！原因是 [createFacePreSolveCursor](file:///d:/dsh_workspace/cube/src/solver.mjs#L815-L864) 查 `CROSS_DIST` 用的是 **JS `Map`**（[solver.mjs:76-104](file:///d:/dsh_workspace/cube/src/solver.mjs#L76-L104)），且每个节点都 `C.cloneState()` 分配 4 个 `Int8Array` + 1 个栈对象，并更新全部 20 个块（实际预解只关心 4~8 个块）。 |
| 极限模式 98 秒日志剖析 | **61 秒在 `llMs`，`tasksCompleted = 0`** | 详见 [continuous-full-strength5.json:3850-3925](file:///d:/dsh_workspace/cube/docs/continuous-full-strength5.json#L3850-L3925)：14,867 次 LL 评估只命中 **88 次缓存（0.6%）**；1536 个根上下文瞬间占满导致 `advanceRoot` 完全饿死；`liveBeamCursors` 114/114 导致新根无法启动 beam；`computedNodes` 跑了 220 万步只产出 212 个新状态。 |

> **核心结论**：当前瓶颈并不是“JS 算不动 IDA*”，而是 **① 数据结构与缓存设计造成的 10~30× 冗余计算，② 极限模式调度死锁**。先修算法与数据结构，不换语言就能获得数量级提速。

---

### 1. 增加速度（预计端到端热搜索提速 **4× ~ 10×**，冷启动提速 **5× ~ 8×**）

1. **零分配增量坐标 presearch（纯 JS 可将预解从 2~5M/s 提到 25~50M/s）**
   - [presearch-ida.mjs](file:///d:/dsh_workspace/cube/src/presearch-ida.mjs) 已经建好了单块 24 状态坐标转移表 `pieceNormMoves` 和 `Uint8Array(24^4)` 距离表，但 DFS 中仍每步 `cloneState` 更新 20 块再重新 `packNorm`。
   - 改为**只维护目标 4~8 个块的整数坐标 + 固定深度复用数组栈**（递归或手写栈零对象分配），命中 `h === 0` 时才回放 `path` 重建完整 `cube` 状态。
   - 把 [solver.mjs:76](file:///d:/dsh_workspace/cube/src/solver.mjs#L76) 的 `CROSS_DIST` 从 `Map` 换成紧凑 `Uint8Array(24^4)`（仅 331 KB，与 `jointTable` 一致），立刻消除面转比宽层慢 2.5 倍的倒挂。
2. **修复 `llMemoKey`：从“整条前缀缓存”改为“后缀最优缓存”（LL 评估提速 5× ~ 20×）**
   - 现在 [solver.mjs:1792](file:///d:/dsh_workspace/cube/src/solver.mjs#L1792) 把完整 `node.steps` 放进缓存键，导致相同 3-pair/4-pair 残局只要前面走法不同就 100% cache miss。
   - 改为以 `(mode, slot, stateKey, facesSig, remainingRot, extSig)` 为键，缓存**最佳后缀步骤集合（如 top-2 后缀）**；命中后只拼接当前前缀并做轻量 `assess`（在 HTM 模式下甚至可直接用 `prefixHtm + suffixHtm` 秒筛，仅优于当前阈值或需要 MCC 时才算整串 `algSpeed`）。
3. **优化 `finish()` (ZB) 与 `aufFormFor()`**
   - 把 ZBLL/1LLL 的 AUF 无转体形式在表加载或首次命中时缓存到足够容量（或直接在构建表阶段预存，而非容量 16 的 `_aufCache` 频繁清空）。
   - `finish()` 内按 HTM 先做快速下界剪枝：当前已有 `best`，若 `prefixHtm + z.htm > best.htm`（HTM 模式下）直接跳过后续 4×AUF 和 13 条 ZBLL 遍历。
   - 避免在 `finish()` 循环里反复对整串（Cross+F2L+ZBLS+ZBLL）调用 `algSpeed`：在 HTM 优先模式下，只有当 `htm <= best.htm` 时才调用 `algSpeed` 算 MCC！
4. **冷启动按需惰性准备（1.7 秒 → ~0.2 秒）**
   - [prepareTables](file:///d:/dsh_workspace/cube/src/solver.mjs#L334-L395) 拆分按模式惰性初始化：ZB 模式根本不展开 `cfop.vlsBase` 和 `1LLL`；`1LLL / COLL / OLLCP / VLS` 在用户真正勾选对应扩展时才建索引，且 `vlsBase` 可按 `caseId` 惰性展开或直接把展开后的精简索引（仅存 `alg` + `caseId`，不存冗余元数据）离线构建。
5. **消除热路径中的 `JSON.stringify(centersAfter(...))` 和 `C.stateKey()` 字符串分配**
   - [centers.mjs:7](file:///d:/dsh_workspace/cube/src/centers.mjs#L7) 和 [cube.mjs:248](file:///d:/dsh_workspace/cube/src/cube.mjs#L248) 在热循环中被高频调用。24 种中心朝向本质只是一个 `0..23` 的整型索引（查 `nextFrame[frame * NM + m]` 是 O(1)），完全没必要每次重新跑矩阵乘法再 `JSON.stringify`！`stateKey` 也可用 `BigInt` 或直接 `String.fromCharCode` 打包 20 字节定长串，比 `JSON.stringify([...40 ints])` 快 5~8 倍且大幅降低 GC 压力。

---

### 2. 增加创造性和搜索范围（找得到人手能用、但目前搜不到的“神仙解”）

1. **用“增量状态 + 启发式剪枝”替代当前的暴力 `createComputedMacroCursor` 和低效 `genMacros`**
   - 当前 [createComputedMacroCursor](file:///d:/dsh_workspace/cube/src/solver.mjs#L650-L692) 枚举 `setup + trigger1 + middle + trigger2 + tail` 时，没有前缀复用也没有 `pairH` 剪枝；而 `genMacros` 又只在面转上跑。
   - 改为**前缀树（Trie）式共享状态推进**：先算完 `setup + trigger1` 后的状态，再用 `pairH(st, slot) <= 4` 过滤掉不可能靠第二组 trigger 入槽的分支，计算量立减 95% 以上！省出来的预算可以把**创造性语法**安全扩展到：
     - **更多人类常用短触发与伪槽/空槽模式**：如 Sledgehammer/Hedgeslammer 变体（`R' F R F'`、`F R' F' R`）、宽层触发（`r U R' U' r'`、`r' U' R U M'`）、常见 5~6 步拆/配对手法、以及 `M/S` 控棱入槽（当勾选 `M/S` 时）。
     - **显式 Multi-slotting（顺带影响下一组）加分与保留**：目前 `beamF2LSearch` 在非 `ergo` 模式（即默认 HTM/MCC 优先模式！）下 [solver.mjs:1944](file:///d:/dsh_workspace/cube/src/solver.mjs#L1944) **直接跳过了 `lookahead` 和 `markBonus`**：`if (o.objective !== 'ergo') return nd.v;`！这意味着 HTM 模式下，beam 选点只看“当前已经走了几步”，**完全不看剩下未完成 pair 是否已经变成 3 步标态**！
     - 改进建议：在 `beam` 筛选里保留原有主排序通道不动，但把 beam 的“多样性保留席位”（[solver.mjs:1962-1982](file:///d:/dsh_workspace/cube/src/solver.mjs#L1962-L1982) 目前占 1/4）升级为按 **`htm + 剩余 pair 最小估计（含标态奖励）`** 选出高潜力“以退为进”节点，专门捕捉“这组多走 1~2 步，下一组直接 3 步入槽或跳过一组”的创意解。
2. **补齐预解内部有限执行转体（0~1 次 `x/y/z`）**
   - 这也是 [docs/target-aware-next-steps.md](file:///d:/dsh_workspace/cube/docs/target-aware-next-steps.md#L84-L98) 早已规划但尚未实施的“D 项”：在 `executionAutomaton` 状态中增加 1 bit（已用 0 次或 1 次执行转体），受限动作集（例如只勾 `U/D/R/L/r`）时能解锁大量当前物理上合法但搜不到的换手预解。
3. **末层创造性：表外 ZBLS / OLS 提速与更广覆盖**
   - [zblsTotalSearch](file:///d:/dsh_workspace/cube/src/solver.mjs#L876-L917) 和 [findOlsAlgorithms](file:///d:/dsh_workspace/cube/src/solver.mjs#L1653-L1698) 当前同样是每节点 `cloneState` + 字符串 `olsEdgeKey`/`olsCornerKey` + `Map` 查询，每秒只能跑几十万节点，且**只支持面转**。
   - 换成整数坐标增量表（EO 仅 $2^{11}=2048$ 状态、CO 仅 $3^7=2187$ 状态，用 `Uint8Array` 直接数组寻址，**无需任何字符串和 Map**！），吞吐立刻提升 15~30×，且可以自然支持 `r/l/f/M` 等宽层/中层 ZBLS/OLS 手法（很多极短的人类 ZBLS/OLS 如 `r U R' U' M` 恰恰依赖宽层或中层）。
4. **Cross / XCross / XXCross 的联合表增强（可选）**
   - 当前 XXXC / XXXXC 使用的是 4 块表（`cross` + 各个 `pair-pair`）取 `max`。对 `k >= 2`，可以按需增加更紧的启发（例如 `cross(4) + 1 corner + 1 edge` 若内存受控或采用对称性压缩），但优先放在零分配坐标引擎之后再评估，避免增加冷启动建表时间。

---

### 3. 极限模式（Continuous / Extreme Mode）专项优化

根据 [docs/continuous-full-strength5.json](file:///d:/dsh_workspace/cube/docs/continuous-full-strength5.json#L3850-L3925) 和 [src/search-session.mjs](file:///d:/dsh_workspace/cube/src/search-session.mjs) 的源码核查，当前极限模式跑久了效果停滞，有 **4 个明确的架构性硬伤**：

1. **解除“根上下文满容 → 预解彻底停摆”的死锁**
   - 现状：普通模式移交的 `intake`（如 5000 个根）一进极限模式，瞬间填满 `contexts.size === 1536`，此后 `advanceRoot()` 直接 `return false`；而 `active` 里的根由于 broad 阶段无限加深、`tasksCompleted` 始终为 `0`，旧根永远不释放，导致**后面几分钟一丁点新预解根都进不来**！
   - 修复：引入**有界优先级淘汰 / 休眠机制（Beam-style Root Pool + Aging）**：
     - 区分“正在推进的活跃根池”和“低优先休眠根”，允许 `advanceRoot` 按固定时间片（如 25%）持续产出更深或不同槽组合的新物理根，按 UCB / 潜力得分动态替换长期无改进且 `bestHtm` 远落后于全局 `bestControl.bestHtm` 的冷根（淘汰前保留已产出的最佳解，不破坏“已发现最优不丢失”）。
2. **解除 `liveBeamCapacity` 阻塞**
   - 现状：普通模式移交了 114 个未完 beam 游标，直接把 `liveBeamCapacity` 顶满（114/114），导致之后所有新进来的根根本无法启动 beam 阶段！
   - 修复：将普通模式遗留的 beam 游标设为**软配额优先收尾/限流**，为新根预留独立 beam 槽位（例如 50% 槽位给历史遗留续搜，50% 槽位给新发现的高潜力根），并尽快收尾已经无望超越当前 `bestHtm` 的旧 beam 游标（一旦 `node.htm + lowerBound >= bestControl.bestHtm` 直接剪枝释放内存）。
3. **重构 `continueFromPreSolveCursor`（broad 阶段）的内存与调度**
   - 现状：98 秒进程 RSS 飙到 775 MiB，主要因为同时挂着 855 个 DFS 栈和 114 个持有完整 `Map` 状态的 beam 生成器，且 `createComputedMacroCursor` 盲搜 220 万节点只出 212 个新状态。
   - 修复：
     - 用**迭代加深 + 按层广度/最佳优先（Best-First / A\*）**管理跨根的 F2L 节点，而不是每个根各自维护庞大的 generator 闭包和独立 `labels` Map；跨根共享同一个归一化物理状态去重表（按 `(stateKey, mask, remainingRot)` 记最小 `htm`），直接避免不同根在 F2L 第 2、3 组汇合后重复做功！
     - 用剪枝后的前缀树宏枚举替代暴力笛卡尔积，把 `computedNodes` 的有效命中率提升一个数量级。
4. **极限模式的多波次“深度策略切换”**
   - 让极限模式真正随时间展现“越来越有创造力”的阶梯：
     - **0~15s**：快速吃透普通模式遗留前沿 + 深度 8~12 的多槽/多底色根；
     - **15~60s**：引入更长预解（允许穿过已完成预解的 `extended-face`）+ 更宽的 F2L 触发/空槽/伪槽组合 + 全量解锁 `zblsTotalSearch`（配合上面提速 20× 的整数坐标 EO/CO 表，以前预算只够搜 24 个状态，优化后同样时间能搜 **500+ 个状态**且支持宽层/中层！）；
     - **60s+**：开启局部 2-slot 联合搜索（最后两组 F2L 联合 8~10 步短解搜索，寻找人类极难直觉发现的“连做两组 + 好末层”），仍严格过物理校验与人类可读分段校验。

---

### 4. 如何严格保证“回归验证不破、随机测试不退步”

你们现有的验证体系非常扎实，改造时必须遵守三条铁律：
1. **第一批只做“等价加速”（Semantics-Preserving Optimization）**
   - 坐标化 presearch、数组替代 `CROSS_DIST` Map、整数 frame 替代 `centersAfter` 字符串、惰性表加载、LL 后缀缓存、HTM 剪枝——这些改动**在固定节点/固定 LL 预算下与原搜索遍历顺序完全一致或严格覆盖原空间**。
   - 验证门禁：必须 100% 通过 `npm test`、`npm run test:known`（白 F2L 14 / 白 XXC 8 / 白全解 22 含 LL skip / 红标态全解 23）、`npm run test:budget`（池 21 & 25 ≤ 29 HTM），以及 12 条冻结随机对照（`search-refactor-*-random-1..12`）**零 HTM 退步、墙钟显著下降**。
2. **第二批再做“策略与搜索范围扩展”，且采用“双轨对照 + 特性开关”**
   - 新增创造性宏、lookahead 多样性、预解内部转体、极限模式调度解耦等，每一项用独立参数开关控制，避免混改无法归因。
   - 每次改动同时跑两套基准：
     - **确定性工作预算对照**（固定节点/LL 次数）：确保策略本身质量不退步；
     - **同墙钟时间对照**（如 10s / 40s / 120s）：体现“速度变快 → 同时间内覆盖显著扩大 → 实际随机题平均 HTM/MCC 更优”；
     - 使用 [docs/target-aware-next-steps.md](file:///d:/dsh_workspace/cube/docs/target-aware-next-steps.md#L30) 预留的**未污染盲测池**（如离线池剩余未使用样本，或新生成 30~50 条 WCA 随机打乱）做前后配对统计（改善数 / 持平数 / 退步数 / P50 / P90 / 平均 HTM & MCC）。
3. **不破坏现有回归契约**
   - 普通模式（`solveTargetAware`）保留经过回归保护的快速采样秩序；极限模式的激进拓展完全隔离在 `search-session.mjs` 与新扩展通道中；所有新路径统一过 `validateResult()` 物理与约束硬校验。

---

## 三、技术形态选型：保留网页版 vs 重写语言 vs 插件化 vs 接入 Cube Explorer

你提到了四种方向，下面逐一做量化速度估算与工程利弊对比：

| 方案 | 预计速度提升（相对现状） | 效果与能力 | 维护与改造成本 | 综合建议 |
|---|---:|---|---|---|
| **1. 保留网页版 + 纯 JS 算法/数据结构优化 + 多 Web Worker 并行** | **单核 5× ~ 12×**<br>（4 核 Worker 并行可达 **15× ~ 35×**） | UI、3D (`cubing.js/three.js`)、`algSpeed`、全部回归脚本 100% 原样复用；浏览器零安装即开即用 | **低（性价比最高）** | **强烈推荐作为第一阶段** |
| **2. 保留网页版前端 + 核心搜索引擎 Rust/C++ → WASM（+多线程）** | **单核 20× ~ 60×**<br>（4~8 核 SharedArrayBuffer 可达 **80× ~ 200×**） | 预解 IDA* 可达 100M~250M nodes/s（对标甚至超越 OR18 网页版），表外 ZBLS/OLS/2-slot 联合搜深度可直接 +2~3 步；UI 仍保持网页跨平台 | **中**（需维护 JS↔WASM 边界与一份 Rust/C++ 求解核；若要开 WASM 多线程需加 COOP/COEP 响应头） | **推荐作为第二阶段终极形态**（当纯 JS 吃完 10× 红利后） |
| **3. 整套重写为原生语言（Rust/C++ 桌面程序）** | 比 WASM 再快 **1.2× ~ 1.5×**（原生 SIMD/大内存无 4GB 限制） | 极限模式可轻松用几 GB 内存与完整磁盘持久化前沿；但需要重写 3D 魔方渲染、UI 交互、双语、回放、和 `algSpeed` 移植 | **极高**（丢弃现有极成熟的 Web UI 与 3D 生态，工程量是方案 2 的 3~5 倍） | **不推荐整套重写**；若真要原生能力，更适合“**本地原生 Solver 服务 (HTTP/WS) + 保留现有 Web 前端**” |
| **4. 插件化（基于你现有的 `plugins/dsh-cube-solver`）** | **0×**（纯套壳，速度与网页一致） | 集成进 DSH 侧边栏免启 8787 很方便，但你文档已指出痛点：**切走标签页会销毁 iframe，极限模式进度全丢** | **低** | 可保留作为入口，但要解决丢进度问题需把求解挪到 **DSH 宿主 Node 侧 / 本地常驻后台进程**（SSE/WebSocket 推送给前端），这样切换面板甚至关掉再开都能无缝续接！ |
| **5. 接入 Cube Explorer** | 见下方细分分析 | 见下方细分分析 | 低~中 | **仅适合做“局部可选增强”，不适合替代主引擎** |

### 关于“接入你的 Cube Explorer”的专门分析

这里有两种常见所指，分别给你客观评估：

1. **如果你指的是 Herbert Kociemba 的 Windows 版 Cube Explorer（内置 HTTP Web Server 端口 8081）**
   - **它擅长什么**：极速求 3×3 全状态最优/近最优解（18~20 步以内，亚秒级），或给任意指定残局（例如“最后一组 F2L + 顶层”）求绝对最短步数解（含不限人类语法的 1LLL / ZBLS / OLS）。
   - **它不擅长什么（致命不匹配点）**：
     - 它原生只支持 **6 面转（URFDLB）**，不原生支持你的宽层 `r/u/l/f/b/d`、中层 `M/E/S`、24 朝向执行转体与 MCC 手法优化；
     - 它输出的是**机器两阶段解**，不遵循你的“Cross/XXCross → 人类 F2L 宏 → ZBLS/ZBLL 或 CFOP”的分段结构约束；
     - 通过 HTTP 8081 通信每次请求有 **10~50 ms 进程/网络往返开销**，完全无法放进你每秒成百上千次的 F2L/LL 内层评估循环里（放进去反而比现在还慢！）。
   - **它唯一有价值的接入方式**：作为极限模式或“自由最少步辅助”里的**低频外部顾问**——例如对排名前 5~10 的极优 3-pair 状态，异步发给本地 Cube Explorer 查一下“数学最短 Last Slot + LL 需要几步”，用来发现表外神级 1LLL/OLS/ZBLS 跳步灵感，或者在界面加一个“一键发送到 Cube Explorer / 查看最少步参考”按钮。
2. **如果你指的是你自己基于 Cube Explorer / ZBLL Explorer 维护的本地公式工具（见 [tools/zbll-extract.mjs](file:///d:/dsh_workspace/cube/tools/zbll-extract.mjs#L6)）**
   - 那它与本项目的最佳关系是**数据层与界面层打通**（共享更全、更精选的 ZBLL/ZBLS/OLS/F2L 公式库与 case 识别体系），**前端保留网页架构**反而最容易集成，但对搜索本身速度没有额外增益。

---

## 四、推荐的渐进式实施路线图（供你拍板）

为了**稳步提速、零回归风险、收益最大化**，我建议分三步走，而不是一上来推倒重写：

- **Phase 1（高性价比止血 + 体验跃升，保留纯网页版 JS）**
  1. **算法等义加速**：LL 后缀缓存重构 + `CROSS_DIST` 数组化 + 零分配坐标 presearch + `centersAfter`/`stateKey` 整数化 + 表按需惰性加载 + HTM 快速剪枝。预计端到端热搜索直接提速 **5× ~ 10×**，冷启动降到 **0.3s 内**，同时所有回归 100% 绿灯。
  2. **极限模式解死锁**：修复根池满容阻塞、`liveBeamCapacity` 阻塞、共享去重与剪枝后的宏前缀树，让极限模式跑 30s/60s/120s 真正持续产出新物理思路。
  3. **UI 视觉与交互打磨**：字体与转动集合分组、CFOP 阶段配色补全、单步 token 点击跳转、播放变速/快捷键、极限模式实时仪表条。
- **Phase 2（创造性扩展 + 多核并行）**
  1. 引入 **Web Worker 池**（多底色并行、或单底色按槽组合/深度分片并行），把多核 CPU 吃满，再获 **3× ~ 4×** 速度放大。
  2. 打开创造性特性：HTM 模式下的多槽/标态 lookahead 多样性席位、预解内部 0~1 次执行转体、整数坐标表外 ZBLS/OLS（支持宽层/中层）、以及极限模式的 2-slot 联合短解探针。每项单独过确定性 + 盲测随机集对比。
- **Phase 3（按需决定是否下沉原生 / WASM / 后台常驻）**
  - 如果 Phase 1+2 之后你还想要 **100M+ nodes/s 的极深 XXXC/XXXXC 和表外全解能力**，或者想彻底解决 **DSH 插件切换页面丢进度**的问题：
    - **纯离线网页分发优先** → 把 `presearch-ida` + `zbls/ols IDA*` 两个热点模块抽成 **Rust → WASM**（前端和业务层零重写）；
    - **本机自用 / 插件常驻优先** → 把求解引擎跑在 **本地常驻后台进程（Node 或 Rust Daemon）**，网页版和 DSH 插件都只是轻量 UI 客户端，既能吃满原生多线程与大内存，切走页面也不会丢极限搜索进度。

---

你可以告诉我：
1. 你说的“我的 cube explorer”具体是指 **Kociemba 的 Windows 版 Cube Explorer**，还是你本地另一套自建项目？
2. 上面三步路线里，你是希望先从 **Phase 1（纯 JS 等价提速 + 极限模式修复 + UI 美化）** 开始，还是有某一项（比如某块 UI 风格、或直接做 WASM/后台进程）想优先推进？确认后我再动手改代码。
