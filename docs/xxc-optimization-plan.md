# XC / XXC 求解优化 · 分析与推进方案

> 日期：2026-11-03
> 状态：P0/P1 已实施；实测结果与已知限制见 `docs/xxc-optimization-report.md`。
> **勘误（2026-11-03）**：原型早期把 color-frame 算法转成物理 token 后计算 MCC，得到“8 步 MCC 10.0”；该写法没有输出 `inspection x2`，实际把白十字解到了顶层。正确显示为 `inspection`（白底 x2）+ color-frame 算法：面转 8 步 MCC 14.7，宽层 8 步 MCC 11.2；11 步示例 MCC 13.9。后续以 `docs/xxc-optimization-report.md` 为准。
> 范围：`src/presearch.mjs` / `web/exhaustive-worker.mjs` / `web/app.mjs` / `src/solver.mjs`
> 结论：现有 exhaustive 预解搜索的瓶颈不是“节点上限”，而是 **45 步动作集 × 24 个观察朝向 × 无状态去重 × 无同面剪枝** 导致的路径爆炸；`r` 没有被过滤，而是被淹没。
> 本方案给出可落地的替代架构（精确 4 片距离表 + IDA* + 单帧 + 规范化动作）。在用户示例上：旧实现单帧跑完 d8（全部 6 种 pair 组合）需 **7.3M 节点 / 2.0s**，24 帧全量需 **175M 节点 / 61s**；新原型单帧、FL+BR 单一组合找首解只需 **305k 节点 / 49ms**，完整枚举该组合的 640 条 8 步解只需 **3.19M 节点 / 0.64s**。原型同时证明 8 步为最优。

---

## 0. 三个问题的直接回答

### Q1：求解是否没有严格按转动集合？为什么宽转动 `r` 很难？

**没有发现“输出越界”的证据，但存在三类约束缺口；`r` 难是搜索规模问题，不是过滤问题。**

已核实：

- `src/presearch.mjs` 的 DFS 用 `allowed` 过滤动作；`web/exhaustive-worker.mjs` 会按底色把动作集合转换到颜色坐标系，输出时再转回。
- `tools/test-presearch.mjs` 对全部 45 个面/宽/中层 token 做了单步回搜，且对 `r F r'`、`M U M'`、`r2 F2` 做了受限集合校验；当前测试全部通过。
- 实际缺口：
  1. `runPreSolve()` 没有把 UI 的 **转体上限** `maxrot` 和 **HTM 上限** `maxhtm` 传给 worker；exhaustive 模式内部把 `maxRot` 设为 `Infinity`。
  2. 预解距离表统一用全 45 步构建，受限集合下只是“可采纳但偏弱”的下界，不会越界，但会削弱剪枝。
  3. 搜索起点/终点的转体是“免费”的，UI 没有明确说明；`faces` 只限制动作字母，不限制这些免费转体。

`r` 困难的真正原因（实测，白底、目标 XXCross、用户示例打乱）：

| 配置 | 深度 8 节点数 | 用时 | 解数 |
|---|---:|---:|---:|
| 18 面转 / 1 帧 | 188,910 | 0.21s | 1 |
| 18 面转 / 24 帧 | 4,533,840 | 1.36s | 24（同一解的 24 个观察朝向） |
| 45 动作 / 1 帧 | 7,305,579 | 1.97s | 640 |
| 45 动作 / 24 帧 | 175,333,896 | 61.2s | 15,360（= 640 个物理解 × 24 个观察朝向） |

45 动作把分支从 18 提到 45；24 帧再乘 24；exhaustive 模式又关闭了同面剪枝、且不做状态去重。三者相乘就是“12 步只能跑到 8-9 步”的直接原因。

### Q2：是不是有节点限制，没遍历完就停了？

**存在两套不同的搜索，预算语义被混在一起了。**

- `web/app.mjs` 的 `runPreSolve()` 走 `enumerateWidePreSolve({ exhaustive: true })`：
  - `nodeLimit = Infinity`、`maxResults = Infinity`、`maxRot = Infinity`；
  - 没有节点/候选截断；它会在 `maxDepth`（UI 的“预解 HTM 步数上限”，默认 12）或用户点“停止”时结束；
  - UI 显示的“已完整搜索至 8 步”是 `completedDepth`，表示 **≤8 步已穷尽**，不是“只算到 8 步”，更不是节点上限。
- `src/solver.mjs` 的完整复原/极限路径走 `enumerateXCrosses()` / 非 exhaustive 的 `enumerateWidePreSolve()`：
  - k=2 时 `nodeLimit = 1,500,000`，完整复原还叠加 `preSearchNodes = 20,000,000`、`maxResults`、`directLimit = 6`；
  - 诊断里会显示“达到节点预算”“达到候选上限”，`completedDepth` 常见为 6-7。
- 两条路径的诊断文本都能出现在 UI 上，所以用户会同时看到“8-9 步”和“节点预算”，误以为是同一件事。

结论：exhaustive 路径没有节点上限；它是在第 9 步开始爆炸，根本跑不完。旧路径有节点上限，但它靠“找到候选就停”工作，本来就不保证穷举。

### Q3：完整复原都支持了，为什么 12 步 XXC 反而只能算到 8-9 步？

**完整复原是启发式流水线，不是 12 步内的穷举搜索；两者不是同一个问题。**

- 完整复原：`solveFromState()` → `xcrossRoots()`（有限候选）→ `beamF2L()`（beam 20-44）→ ZBLS/ZBLL 查表。它能在几十毫秒内给出 40 步左右的全解，但不证明任何 12 步子结构的完备性。
- 对用户示例，完整复原的 XXCross 前缀其实是 **8 步**：`R F D F2 R2 D' B D'`（物理：`R B U B2 R2 U' F U'`，MCC 10.0），而且这正是 18 面转空间里**唯一**的 8 步解（独立对拍见附录 A.2）。所以完整复原并不是“只能做 8-9 步”，它只是用有限候选找到了这个 8 步根；真正慢的是 exhaustive 预解对“12 步内所有解”的枚举。
- 12 步 XXC 的穷举是另一个量级：45^12 ≈ 6.9×10^19 条原始动作序列；即使状态去重，OR18 的参数表预期在深度 8 已有约 4,750 万节点，深度 11-12 的扩展版需要约 **700MB 内存、数十秒初始化**，而且它也只找单解，不做全解枚举。
- 因此：完整复原“支持”的是**构造一条解**，不是“证明 12 步内所有 XXC 解”。把两者混为一谈，就会产生“完整复原都能做，XXC 却做不动”的错觉。

---

## 1. 现状与可复现基线

### 1.1 代码路径

| 文件 | 作用 | 关键点 |
|---|---|---|
| `src/presearch.mjs` | 直接 XC/XXC 搜索 | piece coords、pattern DB、`enumerateWidePreSolve()` |
| `web/exhaustive-worker.mjs` | 浏览器 Worker | 颜色转换、top-N、MCC |
| `web/app.mjs` | UI | `runPreSolve()` 只传 `scramble/color/k/maxDepth/faces/resultCount/objective` |
| `src/solver.mjs` | 完整复原 | `enumerateXCrosses()`、beam F2L、ZBLS/ZBLL；预解根预算 1.5M/20M |
| `web/index.html` | 参数 | `preMaxDepth`、`objective`、`faces`、`maxrot`、`maxhtm` |

### 1.2 关键代码事实

- `src/presearch.mjs:151-153`：`nodeLimit = exhaustive ? Infinity : ...`；`maxResults = exhaustive ? Infinity : ...`；`maxRot = exhaustive ? Infinity : 4`。
- `src/presearch.mjs:164`：`frameStarts = opts.frameIndexes ? ... : opts.allFrames === false ? [''] : ORI`；worker 不传 `frameIndexes`，所以默认 24 帧。
- `src/presearch.mjs:234`：`if (!exhaustive && token[0] === previous) continue;`；exhaustive 模式连“同面连续”都不剪。
- `src/presearch.mjs:186-188`：exhaustive 直接 `counts.solutions++`、`onCandidate`，不做状态去重；`htm = paths.length`。
- `src/presearch.mjs:194-211`：只有非 exhaustive 才用 `mask|stateKey` 去重。
- `web/exhaustive-worker.mjs:26,37-40`：`score = objective === 'mcc' ? mcc : htm`；`top.sort((a,b)=>score(a)-score(b))`，没有第二指标；`>=` 会丢弃同分候选。
- `src/solver.mjs:754-764`：`cleanAlg()` 只合并相邻同面，不处理同轴交换，也不处理转体；`htm` 可能不是最小 HTM。
- `src/solver.mjs:919`：非 exhaustive 的 `nodeLimit: o.preSearchNodes || 150000`；k=2 的 `enumerateXCrosses` 默认 1,500,000。

### 1.3 复现命令

```powershell
# 现有 exhaustive 随深度/动作集/帧数的规模
node tools/diag-probe-xxc.mjs
node tools/diag-scale.mjs

# 24 帧的重复性（同一解 24 个观察朝向）
node tools/diag-frames.mjs

# 45 动作 × 24 帧、深度 8 的完整代价
node tools/diag-45x24.mjs

# 新原型：精确 4 片表 + IDA*（45 动作 / 18 面转）
node tools/proto-xxc-ida.mjs 45 1 3 9 50000000 collect 5000
node tools/proto-xxc-ida.mjs 18 1 3 12 50000000 collect 5000

# MCC 前缀单调性（下界可用性）
node tools/diag-mcc-bound.mjs

# 用户 11 步示例实际解出的槽位
node tools/diag-example-pairs.mjs
```

> `tools/proto-xxc-ida.mjs` 是可行性原型，不是最终实现；它已经包含精确表、单帧、规范化动作、按目标状态去重所需的全部要素。
>
> **度量口径**：节点数必须和语义一起比较。旧实现的 7.3M 节点是“动作序列”搜索（含重复/填充，且不做状态去重）；新实现的 3.19M 节点是“规范化、精确深度、640 条解全枚举”（单组合）。更公平的对比是“首解时间”（旧实现要跑到 d8 的 7.3M/2.0s 才能保证拿到 8 步解；新实现单组合 305k/49ms）和“24 帧去除”（175M/61s → 单帧）。

---

## 2. 根因分析（按影响排序）

### R1. 枚举的是“动作序列”，不是“约化解”

exhaustive 模式为了“不遗漏”，关闭了同面连续剪枝，并把 `U U'`、`U2 U2` 也算作解。`tools/test-exhaustive-presearch.mjs` 甚至断言 `U U'`、`U2 U2` 必须出现。

后果：

- 分支因子从 45 降到约 42 都做不到；
- 每个真实解会被大量“空转对”包裹，深度越深越多；
- `htm = paths.length` 把 `R R'` 记成 2 步，步数排序失真；
- top-N 被“同解不同长度/不同写法”的候选占满。

### R2. 24 个观察朝向是纯冗余

在全动作集下，24 个起始朝向产生的是同一批物理解的 24 个共轭写法。实测 18/1 深度 8 有 1 条解，18/24 深度 8 有 24 条解，节点数正好 ×24。

后果：

- 工作量 ×24；
- top-N 前 24 名可能是同一条解的 24 个 `inspection`；
- 用户看到的“多条结果”其实没有信息量。

### R3. 启发式太弱：只看 2 条十字棱 + 1 组 pair

当前 `estimate()` 取：

- 6 个“两条十字棱”的 pattern；
- 4 个单 pair pattern；
- 8 个“2 条十字棱 + 1 组 pair”的 joint pattern；
- 全部取 max。

它从未同时看到“4 条十字棱”，也从未同时看到“两组 pair”。对 XXC 来说，这个下界偏弱，导致深度 9/10 的证明节点数爆炸。

### R4. 排序没有第二指标，MCC 没有清洗

- Worker 只按 `htm` 或 `mcc` 排序，没有 `(htm, mcc)` / `(mcc, htm)` 的字典序。
- MCC 直接在未清洗的 `alg` 上计算；`R R'`、同轴交换、末尾转体都会抬高 MCC。
- top 列表满时用 `>=` 丢弃同分候选，排序不稳定。

### R5. 预算/进度语义混用

- exhaustive：无节点上限，但 UI 显示的 `completedDepth` 容易被读成“只做到 8 步”；
- 旧路径：有 1.5M/20M 节点上限，`stopped: 'nodes'`；
- 两套诊断文本混在同一个 `preDiagnostics` 里。

### R6. 约束没有全部落地

- `maxRot`、`maxHtm` 没有传入预解 worker；
- 预解距离表用全 45 步构建，受限集合下剪枝变弱；
- `faces` 的转换按字母（`r`/`R`）进行，UI 的 chip 也是按字母，语义一致，但输出没有逐 token 校验。

### R7. 把“完整复原”和“预解穷举”混为一谈

完整复原的 XXCross 根来自 `enumerateXCrosses()` 的有限候选，不是 `enumerateWidePreSolve()` 的穷举；它的 40 步全解不能证明 12 步 XXC 的完备性。

---

## 3. 目标、定义与可行性边界

### 3.1 定义

- **动作集**：面转 18 + 宽层 18 + 中层 9 = 45；转体 `x/y/z` 不计 HTM，作为“免费转体”处理。
- **HTM**：面/宽/中层每次 1；180° 记 1；转体记 0（项目既有口径）。用户所说的“12hm”按本项目 HTM 口径理解。
- **MCC**：`algSpeed` 在**物理动作序列**上的值；不含观察转体和结尾转体。计算前必须 `cleanAlg()` 归约。
- **目标状态**：底色坐标系下，4 条十字棱 + 指定 k 组 pair 的位置与朝向；其余块不受约束。
- **等价**：两个解若到达同一目标状态，则在预解语义下等价；保留 `(HTM, MCC)` 的 Pareto 前沿。
- **最优**：在给定动作集、转体上限、步数上限下，HTM 最小；只有穷尽所有更浅深度后才能声明。

### 3.2 可行性与不可行性

| 目标 | 可行性 | 说明 |
|---|---|---|
| k=0 Cross 最优 + 全解 | 容易 | 状态小，可穷举到 12 |
| k=1 XC 最优 + 全解 | 可做 | 6 片，精确表 + IDA* |
| k=2 XXC 最优（单解） | 可做 | 原型 8 步 305k 节点 / 49ms |
| k=2 XXC 指定深度全解（d≤9） | 可做（有预算） | 45 动作 d8 640 条 / 3.19M 节点 / 0.64s |
| k=2 XXC d=12 全解 | **不可行** | 45^12 量级；OR18 状态去重也需 ~700MB/11-12 层 |
| k=2 MCC 全局最优（≤12） | **不可证** | MCC 非可加、非状态量；只能给“最优找到值 + 下界 + 是否证完” |
| k=3/4 最优 | 很难 | 6-8 片联合表过大；保留现有 fallback |

**结论**：把需求拆成两个可验收的目标：

1. **HTM 侧可证明**：证明 d* 最优，并枚举 d* 的全部解（预算内）。
2. **MCC 侧有下界**：给出“已找到的最优 MCC + 未探索空间的下界 + 是否证完”，绝不谎称全局最优。

---

## 4. 新架构

### 4.1 精确 4 片距离表

对 k≤2 使用两组精确表（都按 **帧归一化**，用当前帧的 45 个规范化动作构建，每个动作计 1 HTM）：

| 表 | 片 | 状态数 | 可达 | maxD（45 动作） | 构建 |
|---|---|---:|---:|---:|---:|
| `crossDist` | 4 条十字棱 | 24^4 = 331,776 | 190,080 | 7 | ~19ms |
| `pairPairDist` | 2 角 + 2 棱（两组 pair） | 24^4 = 331,776 | 266,112 | 8 | ~23ms |

- 索引：每个片的 `(pos, rot)` 映射到 0..23；4 片按 24 进制打包。
- 构建：从 solved 出发 BFS，动作是 `NORM_MOVES`（45 个帧归一化动作，每个是 1-3 个 token，但只算 1 步）。
- 下界：`h = max(crossDist, pairPairDist)`。
  - 两者都是目标片集合的**精确距离**（松弛了其他片），所以可采纳。
  - 不是相加：一个动作可以同时改善两组，相加会高估。
- k=1：`h = max(crossDist, pairDist)`；`pairDist` 是 2 片表（576 态）。
- k=0：`h = crossDist`。
- k≥3：保留现有 pattern 表，或做 4 片 max 的 fallback；不要强上 24^6。

**“任意两组 pair”的处理**：UI 的 XXCross 不限定具体槽位，因此对 6 个 pair 组合分别跑（每个组合一张 `pairPairDist`，约 23ms/张），取各自的最优/前 N，再按目标状态和 `(HTM,MCC)` 合并。也可以用一个 `h = min_combo h_combo` 的单搜索，但分别跑更便于显示 pair 名称、做 Pareto 去重和并行化。

**为什么比现在强**：现在只看 2 条十字棱 + 1 组 pair；新表看全 4 条十字棱和 2 组 pair。实测同一题 `h0 = 6`，但节点数从 7.3M（d8）降到 3.19M（d8），且能证明 d7 无解。

### 4.2 单帧 + 规范化动作的 IDA*

```
for d = h0 .. maxDepth:
  if dfs(root, frame=0, g=0, limit=d, prev=-1): break
```

DFS：

```
h = max(crossDist(state), pairPairDist(state))
if g + h > limit: return
if h == 0:
  if g == limit: emit()
  return
for each allowed move m:
  if m.letter == prev.letter: continue          # 同面合并，安全
  if both plain faces on same axis and order bad: continue  # R/L 可交换，保留一种顺序
  dfs(apply(m), g+1)
```

- **单帧**：根已经 `reframe` 到颜色坐标系，`frame=0`；全动作集下 24 帧是冗余，删掉。
- **同面剪枝**：同面连续一定可以合并成一步，最优解不会出现，安全。
- **同轴面转顺序**：`R L` 与 `L R` 可交换；对 HTM 只保留一种顺序，安全。
  - **MCC 模式关闭这条**，因为两种顺序的指法可能不同，MCC 可能更优。
- **宽/中层**：只做同字母剪枝；`r`/`l`、`M`/`R` 等交换关系不强行剪，除非单独证明。
- **转体**：只在起点/终点；搜索内部不插入 `x/y/z`，输出时用 `convert()` 转到物理坐标。

**完备性**：

- 同面连续：两次同面转动可按 mod 4 合并成一次（或抵消），长度减 1；最短解不可能含它。
- 同轴对面（R/L、U/D、F/B）：两者可交换；若解中出现 `L R`，交换成 `R L` 不改变状态、不改变长度。固定顺序只是去掉重排，不会去掉最短解。
- 因此，每个最短解都有规范代表；IDA* 在预算内完成某深度时，该深度的“最优性”可信。
- **MCC 模式关闭同轴顺序剪枝**：两种顺序的指法可能不同，不能为了 HTM 去重而丢掉低 MCC 的写法。

### 4.3 Top-N 枚举 + Pareto 去重

找到 d* 后：

1. 在 d* 上做**精确深度**枚举（`g == limit`，且首次到达目标，避免“到目标后又绕路”的伪解）。
2. 对每条解：
   - 转到物理坐标（`convert`），`cleanAlg`；
   - 计算 HTM、MCC；
   - 计算目标状态 key（4 条棱 + k 组 pair + 已解 pair mask）；
   - 与同 key 的 Pareto 前沿比较：若被支配则丢弃；否则加入并删掉被支配项。
3. 按目标排序：步数模式 `(htm, mcc)`；MCC 模式 `(mcc, htm)`。
4. 若 d* 的解数不足 N，继续 d*+1、d*+2…，直到 N 或上限。

**去重效果**：

- 24 个观察朝向 → 同一目标状态 → 只留一条；
- 同一状态的不同写法 → 只留 Pareto 最优；
- 同一解的空转对 → `cleanAlg` + 精确深度枚举消除。

### 4.4 MCC 优先：分支定界 + beam

MCC 不是状态量，也不是可加量；不能像 HTM 那样做精确 IDA*。方案：

1. **先用 HTM 侧拿 incumbent**：d* 枚举得到的最好 MCC（示例为 10.0）。
2. **前缀下界**：
   - 已实测 2,394 个随机前缀，`mcc(prefix) ≤ mcc(full)` 无违反；每步最小增量约 0.5。
   - 保守起步用 `lb(prefix) = mcc(prefix) + 0.0 * h`；fuzz 通过后再收紧到 `0.5 * h`。
   - 若 `lb >= incumbent`，剪枝。
3. **搜索顺序**：按 `lb` 从小到大（best-first），或按深度分层 beam。
4. **beam**：每层保留 `W` 个前缀（默认 20k-100k），按 `(state, lastMove)` 去重；每个状态保留 top-K（K=2）以保留指法差异。
5. **叶子**：`h == 0` 时计算精确 MCC，更新 incumbent/top-N。
6. **完备性**：
   - 若所有 `lb < incumbent` 的前缀都展开完，且**没有因为 beam 宽度丢前缀**、所有深度到上限都覆盖 → `mccProved = true`；
   - 只要用了有限 beam 宽度，或预算耗尽 → `mccProved = false`，并报告 `mccLowerBound`（未探索空间的最小下界）。
7. **UI 文案**：
   - 证完：`MCC 10.0（已证明 ≤12 步内无更优）`
   - 未证完：`MCC 10.0（下界 8.5；未证明无更优，已搜索 X 节点）`

**注意**：`mcc(prefix)` 的精确计算较贵；实现时在每 2-3 步计算一次，中间用保守的可加估计（每步 ≥0.0，验证后才用 0.5）代替；只在叶子和候选上算精确 MCC。

**与用户提出的“每层按 MCC 筛掉一半”的对应**：

- 用 beam width `W` 替代固定 50%；`W` 可由“思考强度”控制（如 5k / 20k / 100k）。
- 用 `lb(prefix)` 排序，而不是裸 `mcc(prefix)`；否则所有短前缀都排在长前缀前面，永远到不了 12 步。
- 用 incumbent + 下界保留“长步数、低 MCC”的可能：只要 `lb < incumbent`，更长的前缀仍会被展开；一旦 `lb >= incumbent` 才剪掉。

这比“固定筛掉 50%”更可控：`W` 决定内存/时间，`lb` 决定是否还有可能优于当前最优。

### 4.5 转动集合、宽转动与转体

- **动作集合**：DFS 只使用 UI 选中的 token；输出逐 token `convert` 回物理坐标，并做最终校验：
  ```js
  apply(scramble + alg) → correctCenterOrientation → reframe(color)
  assert crossSolved && solvedPairs >= k
  assert every token in physicalFaces (rotations excluded)
  ```
- **宽转动 `r`**：`r` 在颜色坐标系下的映射已实测（白底 `x2` 下 `r→r`、`u→d`、`f→b` 等）；输出会正确转回。难的是搜索规模，不是映射。
- **转体上限**：把 `maxRot` 传入；统计 `inspection + ending` 的转体 token；超过则丢弃。
- **HTM 上限**：把 `maxHtm` 传入；对 `cleanAlg` 后的 HTM 校验。
- **距离表**：
  - 全动作集：用 45 个 `NORM_MOVES`；
  - 受限集合：用“允许动作的旋转闭包”构建，仍是可采纳下界，且比全 45 更紧；
  - 表按动作集 hash 缓存，避免每次重建。

### 4.6 目标状态与等价

```
targetKey(state, mask) =
  cross4 positions/orientations
  + pair corners/edges positions/orientations
  + mask (which pairs are solved)
```

- 同一 key 的不同解：保留 `(htm, mcc)` Pareto 前沿。
- 24 帧产生的同一 key：自动合并。
- 不同 mask（例如 FL+BR vs FR+FL）：不同目标，分别保留；UI 显示 pair 名称。

### 4.7 模块与接口

新增 `src/presearch-ida.mjs`：

```js
export function preparePreSolveTables({ moves, k, cache }) // cross + pair tables
export function findOptimalPreSolve(root, {
  k, slots, moves, maxDepth, maxRot, maxHtm, budgetMs, collect, maxResults
}) // → { htm, solutions, provedDepth, provedOptimal, nodes, ms, stopped }
export function enumeratePreSolve(root, {
  objective: 'htm' | 'mcc', ... 
}) // → { results, diagnostics: { provedDepth, optimalHtm, mccProved, mccLowerBound, ... } }
```

- 保留 `src/presearch.mjs` 的旧 API 给回归测试；新 UI 走新模块。
- `src/solver.mjs` 的 `xcrossRoots(k≤2)` 改用新模块；k≥3 保留旧路径。
- `web/exhaustive-worker.mjs` 改为调用 `enumeratePreSolve`，post `provedOptimal/mccProved/mccLowerBound`。
- `web/app.mjs` 的 `runPreSolve()` 传入 `maxRot/maxHtm/budgetMs/objective`；`preDiagnostics` 显示“已证明 ≤d 无解 / 正在搜索 d+1 / MCC 下界”。

### 4.8 改动清单

| 文件 | 改动 | 风险 |
|---|---|---|
| `src/presearch-ida.mjs` | 新增：精确表、IDA*、枚举、MCC 分支定界 | 低（新文件） |
| `src/presearch.mjs` | 加 `deadlineMs/nodeLimit/stopped`；保留旧语义 | 低 |
| `web/exhaustive-worker.mjs` | 调新引擎；top-N 排序/去重；post 诊断 | 中 |
| `web/app.mjs` | 传 `maxRot/maxHtm/budget`；展示 `proved/未证` | 低 |
| `src/solver.mjs` | `xcrossRoots(k≤2)` 接新引擎；k≥3 回退 | 中 |
| `web/index.html` | “步数优先（HTM→MCC）/ MCC 优先（MCC→HTM）”文案 | 低 |
| `README.md` | 区分“可证明最优 / MCC 下界 / 全解边界” | 低 |
| `tools/test-presearch-ida.mjs` | 新增单元/对拍/性能测试 | 低 |
| `tools/test-exhaustive-presearch.mjs` | 加 `rawSequences` 兼容开关 | 低 |

---

## 5. 分阶段实施

### M0（0.5 天）· 观测与预算语义

- 给 `enumerateWidePreSolve` 加 `deadlineMs`、`nodeLimit`（exhaustive 也可限）、`stopped` 细分（`depth`/`budget`/`candidates`/`cancelled`）。
- `completedDepth` 只在深度真正穷尽时更新；UI 文案改为“已证明 ≤N 步无解”。
- 把 `maxRot`/`maxHtm` 从 UI 传到 worker。
- 产出：`docs/presearch-diagnostics.md`（字段说明）。

**验收**：现有测试通过；UI 不再出现“完整搜索至 8 步”这种歧义文案。

### M1（1.5 天）· 精确表 + IDA*

- 新建 `src/presearch-ida.mjs`：`makePiece`、`buildTable`、`hOf`、`dfs`。
- 单帧、同面剪枝、同轴面转顺序；45/18 两套动作集。
- 对 k=0、1、2 接入；k≥3 回退。
- 表缓存（按动作集 + k + slots）。
- 测试：表可达数/maxD；`h` 对随机状态 ≤ BFS 距离；与旧 exhaustive 在浅深度（≤4）对拍状态集合。
- 示例验收：用户示例 8 步 XXC，`provedOptimal=true`，<1s。

### M2（1.5 天）· Top-N、去重、排序

- 精确深度枚举（`g==limit` 且首次到目标）。
- 物理转换 + `cleanAlg` + MCC + 目标状态 key + Pareto 去重。
- 排序：`(htm,mcc)` / `(mcc,htm)`；稳定 tie-break。
- Worker/UI 显示：HTM、MCC、pair 名称、`最优/未证`。
- 测试：24 帧重复消失；同状态不同写法只留 Pareto；top-N 排序正确。

### M3（2 天）· MCC 模式

- incumbent + 前缀下界 + 剪枝；best-first 或分深度 beam。
- `mccProved` / `mccLowerBound` 计算与展示。
- 关闭 MCC 模式下的同轴面转顺序剪枝（保留两种指法）。
- 测试：前缀单调性 fuzz；已知示例 MCC 10.0；不出现“未证却标最优”。
- 性能目标：示例 <5s；5 个 WCA 案例 <30s。

### M4（1 天）· 完整复原集成 + 回归

- `xcrossRoots(k≤2)` 用新引擎产出根；保留多样性（每个 pair mask 至少 1 条）。
- 跑 `docs/direct-full-benchmark.json` 的 5 个案例 + 5 个高手案例，比较 HTM/MCC。
- 更新 README 的“预解”段落：说明“可证明最优 / MCC 下界 / 全解边界”。

### M5（可选，3 天）· WASM / 5 片表

- 若 d=12 的证明仍是瓶颈：
  - 将 4 片表/IDA* 移到 WASM（C++/Emscripten），或
  - 5 片表（24^5 = 8M，8MB）作为更强的 h；
  - 只在 worker 中加载，主线程不阻塞。
- 不建议在浏览器做 24^6（191MB）表。

---

## 6. 测试与验收矩阵

### 6.1 正确性

| 测试 | 方法 | 通过标准 |
|---|---|---|
| 表可达性 | BFS 统计 | cross 190,080；pair 266,112；maxD 7/8 |
| h 可采纳 | 随机状态 + 小深度 BFS 真值 | `h <= trueDist` 全部成立 |
| 最优性 | 与旧 exhaustive 浅深度（≤4）对拍 | 同一状态集合/最短长度一致 |
| 目标校验 | 物理转换后 `inspectPreSolve` | cross + k pairs 全真 |
| 动作集合 | `faces={R,U,F}` / `{r}` / `{M,U}` | 输出 token 全在集合内（转体除外） |
| 去重 | 24 帧 / 同状态 | 无重复 targetKey；Pareto 正确 |
| 排序 | 构造同 HTM 不同 MCC | `(htm,mcc)` / `(mcc,htm)` 严格 |
| MCC 下界 | 2,394 前缀 fuzz | `mcc(prefix) <= mcc(full)`；无违反 |

### 6.2 回归

```powershell
node src/test-cube.mjs
node tools/test-move-count.mjs
node tools/test-reframe.mjs
node tools/test-six-colors.mjs
node tools/test-solve-xcross.mjs
node tools/test-constraints.mjs
node tools/test-presearch.mjs
node tools/test-exhaustive-presearch.mjs
node tools/test-direct-integration.mjs
node tools/test-search-scope.mjs
node tools/regress.mjs
node tools/bench-wca.mjs 10
node tools/test-browser.mjs
```

- `test-exhaustive-presearch.mjs` 断言 `U U'` 等“动作序列”必须出现；如果新引擎改变语义，给它加 `rawSequences: true` 选项，保留该测试，不要直接删断言。
- `test-presearch.mjs` 的 45 token 单步回搜、宽/中层受限集合测试必须继续通过。

### 6.3 性能

| 场景 | 目标 |
|---|---|
| 表构建（k=2，45 动作） | < 100ms |
| 示例最优 8 步 | < 1s |
| 示例 d8 全枚举 640 条 | < 2s |
| 5 个 WCA 案例，≤12 步找解 | ≥4/5 在 10s 内 |
| MCC 示例 | < 5s 找到 10.0 |
| 浏览器内存 | < 50MB |

### 6.4 验收标准（对外）

1. 用户示例：步数模式返回 **8 HTM**，标记“最优”；MCC 模式返回 **MCC 10.0**（若证完则标记“已证明”，否则“下界”）。
2. 结果列表按 `(HTM,MCC)` 或 `(MCC,HTM)` 排序；无 24 帧重复；每条显示 pair 名称。
3. `faces={R,U,F}` 时输出只含 R/U/F；`faces={r}` 时只含 r；转体不计 HTM。
4. 诊断显示：`已证明 ≤d 无解`、`正在搜索 d+1`、`节点`、`用时`、`MCC 下界`；预算耗尽时明确写“未完成”。
5. 完整复原的 XXCross 根来自新引擎；5 个 WCA 案例的全解 HTM/MCC 不低于基线。
6. 所有既有测试通过（或按文档更新语义）。

---

## 7. 风险与备选

| 风险 | 影响 | 缓解 |
|---|---|---|
| d=12 证明仍超预算 | 无法标“最优” | 预算 + `proved=false`；WASM/5 片表；只对 d≤9 承诺全解 |
| MCC 下界 0.5 被反例打破 | 误标“已证明” | fuzz 测试；发现反例降到 0.0；只把它当下界 |
| 精确枚举 d* 解数过大 | 内存/时间 | `maxResults`、Pareto 去重、优先队列；按需继续 |
| 受限动作集表变弱 | 搜索变慢 | 用动作集旋转闭包建表；按集合缓存 |
| k≥3 表过大 | 不能精确 | 保留旧 fallback；明确“非穷举” |
| 浏览器 Worker 终止 | 结果不完整 | `cancelled` 标志；保留已找到候选；UI 标“已停止，未完成” |
| 语义变化导致回归失败 | 交付风险 | 新旧 API 并存；`rawSequences` 兼容开关 |

**备选方案**：

- **A. 只做 HTM 侧**：先交付“8-12 步最优 + 全解枚举”，MCC 暂用现有 `algSpeed` 排序；风险最低。
- **B. 引入 WASM**：把 OR18 风格的 4 片表 + IDA* 移到 C++/WASM，JS 只做 UI；性能最好，工程量最大。
- **C. 预计算数据库**：像 OR18 一样离线构建 11-12 层数据库；浏览器内存/加载时间不可接受，不建议。

---

## 8. 结论与建议

1. **先做 M1+M2**：旧实现单帧跑完 d8（6 种组合）7.3M/2.0s、24 帧 175M/61s；新实现单组合首解 305k/49ms、单组合全枚举 3.19M/0.64s（6 组合约 19M，仍远低于 24 帧的 175M）。收益最大，风险最低。
2. **MCC 模式按“下界 + 未证”交付**：不要承诺“12 步内所有解 MCC 最优”；承诺“找到的最优 + 可证明的下界 + 是否证完”。
3. **完整复原与预解分开表述**：完整复原是启发式构造；预解是带证明的搜索。UI/README 必须区分。
4. **保留旧路径做回归**：新旧 API 并存，`rawSequences` 兼容 `test-exhaustive-presearch` 的语义断言。
5. **12 步全解不现实**：OR18 的 11-12 层数据库需要 ~700MB/数十秒；浏览器内应把目标定为“最优解 + 预算内全解 + 明确边界”。

---

## 9. 附：“无限制（择优选取）”预解模式分析

### 9.1 复现

用用户示例、白底、`wMcc=1`（MCC 优先）、`resultCount=1`：

| 预解模式 | HTM | MCC | 人味惩罚 | 总评分 |
|---|---:|---:|---:|---:|
| Cross | 34 | 37.4 | 2.10 | 39.50 |
| XXC | 28 | 33.0 | 8.10 | 41.10 |
| 无限制 | 34 | 37.4 | 2.10 | 39.50 |

`wMcc=0`（步数优先）时：Cross 32/55.8/33.9，XXC 28/41.3/31.0，无限制 28/41.3/31.0。

这不是说无限制总是更差：在 wca3 案例、`wMcc=1` 时，无限制 34/44.4（评分 45.75）反而优于 XXC 42/46.2（评分 47.25）。它是按总评分择优，结果依赖具体打乱；用户看到的“变差”通常发生在“更长但手感更好”的解赢了“更短但 ZBLS 更差”的解时。

### 9.2 根因：不是“偷懒”，是目标函数与 UI 指标不一致

`solveFromState` 的最终评分是：

```
score = (1 - wMcc) * htm + wMcc * mcc + humanPenalty - planningBonus
```

- `humanPenalty` 不是小权重：XXC 解的 ZBLS 是 `U2 R U' S' R' U R S R'`，含两个 `S` 中层动作；`humanPenalty` 对每个 `M/E/S` 记 +3（共 +6），再加 B/D 的 0.35，总计 **8.1**。Cross 解的 ZBLS 是纯 RUL（`L' U L U L' U2 L`），惩罚只有 **2.1**。
- 所以 MCC 优先时：
  - XXC：33.0 + 8.1 = **41.1**
  - Cross：37.4 + 2.1 = **39.5** → 无限制选 Cross。
- 从 UI 看，Cross 的 MCC 37.4 比 XXC 的 33.0 更差；但内部总评分更好。用户看到的是“MCC 优先却没选 MCC 更低的”，于是判断“无限制在偷懒”。
- 显式选 XXC 时，根集合里没有 Cross 选项，所以只能返回 28/33 的 XXC 解；这不是无限制更差，而是两个模式的候选集合不同。

`wMcc=0` 时，`humanPenalty` 仍可能翻转 HTM 排序；同一个 `objective` 下拉在预解路径（worker 里纯 `htm`/`mcc`）和完整复原路径（加权 + penalty）语义不同，这是 UI 误导的根源。

### 9.3 次要问题

1. **运行时间**：无限制会跑 k=1..4；k=3/4 的 `enumerateXCrosses` 预算是 30M 节点/组合，实测 50-95s，而 XXC 单模式 4-8s。用户很难等到它选完。
2. **变体预算饥饿**：`rootVariantCount` 是全局 6 个 `rotationExchangeVariants`，按根顺序先到先得。无限制把 Cross 根排在前面，XC/XXC 根往往拿不到变体；显式选 XC/XXC 时它们是第一批，能拿到变体——这会让同一 XC 根在两种模式下结果不同。
3. **名字不准确**：“无限制”并不是“搜索所有预解深度并保证不劣于任一固定选择”，它是“把 Cross + XC + XXC + XXXC + XXXXC 的有限根拼在一起，按总评分取最优”。有限根 + 变体饥饿 + 时间预算，使它无法严格保证“至少和 Cross/XC 一样好”。

### 9.4 建议：修改，不要直接删

**推荐方案 A（改动适中，语义正确）**

1. 把“无限制”改名为 **“自动比较（Cross / XC / XXC）”**，默认不跑 XXXC/XXXXC；保留显式 XXXC/XXXXC 选项给高级用户。
2. 目标函数按 UI 标签严格排序：
   - 步数优先：`(htm, mcc, humanPenalty)`；
   - MCC 优先：`(mcc, htm, humanPenalty)`；
   - 新增“手感优先”：当前 `(1-w)*htm + w*mcc + humanPenalty`。
3. 把 `humanPenalty` 限制为**有界 tie-breaker**（例如 ±1.5），或至少在结果列表显示“人味惩罚/总评分”，让用户看到为什么选了更长的解。
4. 修复 `rootVariantCount`：按预解种类预留（例如每类 2 个），不要先到先得。
5. 给自动模式加总时间预算（例如 10s）和每类进度；按 `(htm,mcc,penalty)` 输出每类最优，再合并。

**方案 B（最小改动，快速止损）**

- 把“无限制”替换为 **“自动（Cross/XC/XXC）”**：只跑 k=0/1/2，用与显式模式相同的根预算和变体预算，按当前 `objective` 的纯指标排序；不做 k=3/4，不加 penalty 翻转。
- 这样“自动”在定义上就不会比三个固定选项差；运行时间从 50-95s 降到 ~10s。

**方案 C（不推荐，但如果不想维护）**

- 删掉“无限制”，只保留显式 Cross/XC/XXC/XXXC/XXXXC。功能上没损失太多，但失去了“让求解器自己决定预解深度”的能力；用户的原始需求里这是有价值的。

### 9.5 结论

- “无限制”不是搜索偷懒；它在优化一个 UI 没有展示的**总评分（含 8 分量级的人味惩罚）**，所以看起来“选了更差的 MCC/HTM”。
- 直接删掉会丢掉一个有用能力；建议**改名 + 限定 Cross/XC/XXC + 严格按 objective 排序 + 展示 penalty**。
- 如果只能做一件事：把 `humanPenalty` 从“可翻转 6 步/4 MCC 的加项”改成“有界 tie-breaker”，并显示总评分。这样“无限制”和固定模式的结果就会符合用户直觉。

---

## 附录 A：实测日志摘要

### A.1 现有 exhaustive

```
18/1 d9 : nodes=3,094,458  completed=9  solutions=27   ms=831
18/1 d10: nodes=51,829,626 completed=10 solutions=667  ms=22,277
45/1 d7 : nodes=175,458    completed=7  solutions=0    ms=48
45/1 d8 : nodes=7,305,579  completed=8  solutions=640  ms=1,969
18/24 d8: nodes=4,533,840  solutions=24 (1 物理解 × 24 帧) ms=1,355
45/24 d7: nodes=4,210,992  solutions=0                 ms=1,226
45/24 d8: nodes=175,333,896 solutions=15,360           ms=61,211
```

### A.2 新原型（精确 4 片表 + IDA*）

```
# 18 面转，FL+BR，用户示例
table cross: 190,080/331,776 states, maxD=8, 15ms
table pairs: 266,112/331,776 states, maxD=8, 17ms
h0=6
depth 6: none  nodes=67
depth 7: none  nodes=637
depth 8: FOUND nodes=1,927 ms=3      # R F D F2 R2 D' B D' (物理: R B U B2 R2 U' F U', MCC 10.0)
d8 全枚举: 1 条, 7,799 nodes, 5ms
d9: 0 条
d10: 12 条, 1,150,632 nodes, 222ms, 最好 MCC 12.8
d11: 152 条, 13,819,569 nodes, 2.6s, 最好 12.4
d12: 433+ 条(截断), 50M nodes, 9.6s, 最好 13.5

# 45 动作，FL+BR，用户示例
depth 8: FOUND nodes=305,244 ms=49
d8 全枚举: 640 条, 3,188,242 nodes, 636ms, 最好 MCC 10.0（就是上面那条面转解）
d9: ≥5000 条(截断), 20.9M nodes, 4.6s, 最好 11.0
```

**独立对拍**（旧 exhaustive，18 面转，FL+BR）：

```
d7: 0 条, 11,244 nodes
d8: 1 条, 188,910 nodes   # R F D F2 R2 D' B D'
```

新引擎 d8 全枚举 7,799 nodes（约 24× 更少），解与旧实现完全一致；d7 无解也一致。这说明“8 步最优”不是原型自说自话，而是两套独立实现的交叉验证。

### A.3 用户 11 步示例

```
inspectPreSolve(scramble, "x' z'", "U' r' R2 U' R2 D' R2 U R' U' D'", 'U')
→ cross=true, pairs=[FL, BR], htm=11, wide=[r']
MCC(algSpeed) = 13.9
```

新原型在 FL+BR 上证明 **8 步最优**，并给出 MCC 10.0 的 8 步解；说明示例不是最优，且“更长步数 = 更低 MCC”在本例不成立（8 步同时赢 HTM 和 MCC）。

### A.4 完整复原对照

```
solveManyWithColor(用户示例, xcross=2)
XXCross: R F D F2 R2 D' B D'   # 颜色坐标系
物理:     R B U B2 R2 U' F U'  # 8 HTM, MCC 10.0
全解: 28 HTM, MCC 41.3
```

说明完整复原的 8 步 XXCross 来自 `enumerateXCrosses()` 的有限候选，不是 12 步穷举。

---

## 附录 B：OR18 可借鉴点

工作区：`spike/or18-demo/src/xxcrossTrainer/solver_dev.cpp`

| OR18 做法 | 本项目可借鉴 | 注意 |
|---|---|---|
| 18 面转、`max_length = 14` | 动作集用 45，但表/IDA* 结构相同 | 宽/中层会改变中心，必须做帧归一化 |
| `prune_table1`（4 十字棱精确距离） | `crossDist` | 我们用 45 个 `NORM_MOVES` |
| `prune_table23`（2 棱 + 2 角精确距离） | `pairPairDist` | 同上 |
| `max(prune1, prune23)` | `h = max(cross, pairPair)` | 不可相加 |
| `ma` 同面/同轴剪枝 | `allowedAfter()` | MCC 模式关闭同轴顺序剪枝 |
| IDA* 找到第一条就返回 | 步数模式先找 d*，再枚举 | 枚举要限制预算 |
| 11-12 层数据库 ~700MB | 不作为浏览器方案 | 只作为“不可行性”证据 |

---

## 附录 C：关键公式与伪代码

### C.1 精确表 BFS

```
dist[0] = 0
for each state index in queue:
  for each normalized move m (45):
    next = pack(move_piece(piece, m) for piece in pieces)
    if dist[next] == 255: dist[next] = dist[idx] + 1; push
```

### C.2 IDA*

```
function dfs(state, frame, g, limit, prev):
  h = max(crossDist(state, frame), pairPairDist(state, frame))
  if g + h > limit: return false
  if h == 0: return g == limit ? emit() : false
  for m in allowed:
    if letter(m) == letter(prev): continue
    if plainFace(m) && plainFace(prev) && sameAxis && badOrder: continue
    if dfs(apply(state, m), nextFrame, g+1, limit, m): return true
  return false
```

### C.3 MCC 下界

```
保守：lb(prefix) = mcc(prefix) + 0.0 * h
收紧：lb(prefix) = mcc(prefix) + 0.5 * h   # 需 fuzz 验证 0.5 的合法性
if lb >= incumbent: prune
```

- `0.5` 来自 2,394 个随机前缀的最小增量观测；若 fuzz 发现违反，降到 0.0。
- `mcc(prefix)` 是前缀的 `algSpeed`；只在里程碑/叶子计算，中间用保守估计。

### C.4 目标状态 key

```
key = [
  cross[0..3].pos, cross[0..3].rot,
  pairA.corner.pos, pairA.corner.rot, pairA.edge.pos, pairA.edge.rot,
  pairB.corner.pos, pairB.corner.rot, pairB.edge.pos, pairB.edge.rot,
  mask
].join(',')
```

---

## 附录 D：诊断脚本清单

| 脚本 | 用途 |
|---|---|
| `tools/diag-probe-xxc.mjs` | 现有 exhaustive 的逐步节点/时间 |
| `tools/diag-scale.mjs` | 动作集/帧数对节点数的影响 |
| `tools/diag-frames.mjs` | 24 帧重复性 |
| `tools/diag-45x24.mjs` | 45 动作 × 24 帧、深度 8 的总代价 |
| `tools/proto-xxc-ida.mjs` | 新引擎原型（精确表 + IDA* + 枚举） |
| `tools/diag-mcc-bound.mjs` | MCC 前缀单调性 |
| `tools/diag-example-pairs.mjs` | 用户 11 步示例的槽位/校验 |
| `tools/diag-convert.mjs` | 45 token 在六色底下的转换表 |
| `tools/diag-full-vs-proto.mjs` | 完整复原的 XXCross 前缀对照 |
| `tools/verify-plan-claims.mjs` | 一键复核 8 步/11 步的 HTM/MCC 与旧实现 d7/d8 计数 |
| `tools/diag-any-mode.mjs` | 无限制 vs Cross/XC/XXC 的 HTM/MCC/评分对比（wMcc=0.5） |
| `tools/diag-any-objective.mjs` | 同上，分别用 wMcc=0（步数优先）和 wMcc=1（MCC 优先） |
| `tools/diag-penalty.mjs` | 打印 Cross/XXC 结果的 `humanPenalty` 与总评分拆解 |

> 诊断脚本不是生产代码；M1 开始把它们的能力迁入 `src/presearch-ida.mjs`，保留少量回归用脚本即可。
