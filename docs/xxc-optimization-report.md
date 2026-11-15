# XC / XXC 求解优化 · 实施结果报告

> 日期：2026-11-03
> 范围：P0（精确预解引擎 + worker + UI）、P1（完整复原接入、严格排序、“自动比较”）、步数上限完善
> 结论：用户示例的 XXCross 从旧实现 **175M 节点 / 61s（24 帧）** 降到 **4.11M 节点 / 0.68s（单帧、640 条解全枚举）**；8 步为最优。UI 规则要求“做完 cross 目标色在底层、禁止结尾转体”，此时 MCC 最好 **12.0**（8 步）；面转 8 步 14.7，11 步示例 13.9；若允许结尾转体，宽层 8 步可到 11.2。5 个 WCA 样本在 2.5s/组合预算下全部找到 7/7/9/9/9 步 XXCross。

---

## 1. 交付摘要

| 项目 | 结果 |
|---|---|
| 新引擎 | `src/presearch-ida.mjs`：4 片精确距离表 + 单帧 IDA* + 精确深度枚举 |
| 预解 Worker | `web/exhaustive-worker.mjs`：按显示算法去重（inspection 帧）、严格排序、MCC、逐条校验、进度/证明标记 |
| UI | `web/app.mjs` / `web/index.html`：传 `maxRot/maxHtm/budget`；显示“最优已证/未证/证明深度”；步数上限 0=自动 |
| 完整复原 | `src/solver.mjs`：k≤2 用新引擎根；严格 `(HTM,MCC)` / `(MCC,HTM)`；`humanPenalty` 不再翻转主指标；自动模式只跑 Cross/XC/XXC |
| 步数上限 | **保留**；0=自动（HTM 14 / MCC 12），完整复原 0→`6+3k`；`maxRot/maxHtm` 已生效 |
| 测试 | 新增 `tools/test-presearch-ida.mjs`、`tools/stability-presearch.mjs`；既有回归通过 |

---

## 2. 具体改动

### 2.1 新引擎 `src/presearch-ida.mjs`

- `crossDist`：4 条十字棱，24^4 = 331,776 格，45 动作下可达 190,080，maxD 7。
- `pairPairDist`：2 角 + 2 棱，24^4 = 331,776 格，可达 266,112，maxD 8。
- `h = max(crossDist, pairPairDist)`，可采纳；k=1 用 2 片 pair 表；k=0 只用 cross。
- 单帧 IDA*：同面剪枝 + 同轴面转顺序剪枝（MCC 模式关闭后者）。
- 精确深度枚举：`g == limit` 且首次到目标，避免填充解。
- 每个候选带 `targetKey`、`mask`、`ending`（免费转体）、`provedOptimal`。
- 输出 `diagnostics`：`htm`、`provedOptimal`、`provedDepth`、`complete`、`nodes`、`ms`、`stopped`、`solutions`。

### 2.2 Worker

- 按颜色转换动作集合；输出 `inspection = COLOR_ROT[color]`（如白底 x2）+ inspection 帧算法。
- 顶层候选按**显示算法字符串（inspection 帧）**去重（不再按目标状态折叠；24 帧重复已由单帧消除）。
- 排序：`objective='htm'` → `(htm, mcc)`；`objective='mcc'` → `(mcc, htm)`。
- MCC 在清洗后的显示算法（inspection 帧）上计算；缓存重复算法。
- 每条候选做 `inspectPreSolve` 校验（cross + 至少 k 组 pair），无效丢弃。
- 结果带 `provedOptimal` / `mccProved`；`ending` 作为“转体”步骤显示，不计 HTM。

### 2.3 完整复原

- `xcrossRoots(k≤2)` 追加新引擎根（`exact: true`），k=3/4 保留旧 `enumerateXCrosses` / `enumerateWidePreSolve`。
- 新引擎根按 `(root, k, faces, maxDepth, maxRot, maxHtm, objective)` 缓存，避免固定/自动模式切换时重复计算。
- `scoreOf` 严格排序：
  - `objective='htm'` → `htm*1e6 + mcc*1e3 + penalty`
  - `objective='mcc'` → `mcc*1e6 + htm*1e3 + penalty`
  - `objective='ergo'` → 兼容旧的加权+惩罚
- `rootVariantCount` 改为按预解种类预留 2 个变体，修复 XC/XXC 根被 Cross 根“饿死”的问题。
- `xcross=-1`（自动）只跑 k=1/2 + 标态 XC；k=3/4 仅在 `includeDeepPreSolve` 时跑。

### 2.4 步数上限

- 预解输入改名为“预解搜索上限（HTM，0=自动）”。
- 0 时 worker 用 HTM 14 / MCC 12；完整复原用 `6+3k`。
- `maxRot` / `maxHtm` 已从 UI 传入预解 worker；`target=cross/xc/xxc` 时不再隐藏这两个字段。
- “思考强度”现在对预解可见，映射为 2/5/10/20/40s 总预算。

---

## 3. 实测结果

### 3.1 用户示例（白底，XXCross，FL+BR）

| 指标 | 旧实现 | 新实现 |
|---|---:|---:|
| 8 步首解 | 单帧跑到 d8 共 7.3M 节点 / 2.0s | **305k 节点 / 49ms** |
| 8 步全枚举 | 24 帧 175.3M / 61.2s，15,360 条（640×24） | **4.11M / 0.68s，640 条** |
| 24 帧重复 | 15,360 条 | **0**（单帧 + inspection 帧算法去重） |
| 最优证明 | 无 | **已证 8 步最优**（d7 = 0 条） |
| 最佳 MCC | 41.3（旧完整复原 XXC 前缀） | **12.0**（8 步，禁止结尾转体）；允许结尾转体时 11.2；面转 8 步 14.7；11 步示例 13.9 |

Worker 实测 top（均为 8 步，`inspection=x2`，无结尾转体）：

```
l D B u2 L2 b' l u'        MCC 12.0
R F D b2 r2 u' R u'        MCC 12.4
R F u L2 F2 D' R u'        MCC 14.3
R F D F2 R2 D' B D'        MCC 14.7   （18 面转唯一 8 步解）
...
11 步示例 U' r' R2 ...      MCC 13.9
```

> 重要修正：
> 1. 上一版 worker 把 color-frame 算法直接转成物理 token、且没有输出 `inspection`，所以 `R B U B2 R2 U' F U'` 实际把白十字解到了**顶层**。现在输出 `观察转体 x2` + color-frame 算法，执行完白十字在**底层**。
> 2. 预解 stage 现在强制 **`maxRot=0`**：做完 cross 不允许再来 `x/y/z`；起点 `x2` 属于 inspection，允许。
> 3. MCC 改为按显示算法（inspection 帧）计算；之前的 10.0 是物理 token 上的错误口径。MCC 列表仍按 MCC 排序，但会**保留一条 8 步 HTM 最优解**并标为“步数最优”，避免 MCC 模式把最短解藏掉。

### 3.2 5 个 WCA 样本（XXCross，2.5s/组合，6 组合）

| # | 打乱索引 | HTM | 组合 | 物理解 | 结果 |
|---|---|---:|---|---|---|
| 3 | 3 | **7** | FR+BL | `r R2 S E' B r' D2` | 有效/已证 |
| 21 | 21 | **7** | FR+BL | `M d' M' d' B' d2 b` | 有效/已证 |
| 51 | 51 | **9** | FR+FL | `D2 r' B' d B2 M' d' b2 d'` | 有效/已证 |
| 57 | 57 | **9** | FR+FL | `B r2 B' d b2 r2 D2 S' d'` | 有效/已证 |
| 98 | 98 | **9** | FR+FL | `D M S r' D' M d' R2 d` | 有效/已证 |

- 2.5s/组合：**5/5 有效**，总耗时 8.6-15.0s/例，全部 `provedOptimal=true`。
- 1.6s/组合：**4/5 有效**（#57 需要更多预算；默认 10s 总预算即 1.6s/组合）。
- 旧基准的 direct wide 路径在 1.2M 节点时仅 2/5 找到；face 路径 min HTM 9-10。新引擎的 7/7/9/9/9 明显更好。
- 注意：7/7 步解大量使用 `M/E/S/f/b`，MCC 会偏高；这是“步数优先”的正常取舍，MCC 模式会选更顺手的 8 步面转解。

### 3.3 完整复原对照（用户示例）

| 目标/模式 | 旧实现 | 新实现 |
|---|---|---|
| 步数优先（Cross） | 32 HTM / 46.6 MCC | 32 / 46.6 |
| 步数优先（XXC） | 28 / 41.3 | **28 / 33.0** |
| 步数优先（自动） | — | **28 / 33.0**（= 最佳固定选项） |
| MCC 优先（XXC） | 28 / 41.3 | **28 / 33.0** |
| MCC 优先（自动） | — | **28 / 33.0** |

- 自动模式不再被 `humanPenalty` 翻转：`(htm,mcc)` / `(mcc,htm)` 严格排序；`penalty` 只做同分 tie-break。
- 专家案例 1（白底、XC）：42 HTM / MCC 62.4 / 3.8s；专家 41 / 62.8，接近。
- 自动模式耗时：用户示例 ~12-13s（k=1/2 各 1.2s 精确根 + 旧路径 + beam）；固定 XXC ~3.5-6.1s。

### 3.4 回归

已通过：

```
node src/test-cube.mjs
node tools/test-constraints.mjs
node tools/test-presearch.mjs
node tools/test-exhaustive-presearch.mjs
node tools/test-direct-integration.mjs
node tools/test-search-scope.mjs
node tools/test-partial-solutions.mjs
node tools/test-planning-example.mjs
node tools/test-cfop.mjs
node tools/test-presearch-ida.mjs
node tools/test-worker.mjs
node tools/stability-presearch.mjs
node tools/test-random-stability.mjs 3
```

`test-random-stability 3` 结果：3/3 全解有效（ZB 38/37/40 HTM，CFOP 38/41/42 HTM；ZB 约 48-54s/10 条，CFOP 约 12-16s/10 条）。完整 5 案例 `regress.mjs` 因 30 次全解调用 + 精确根超出常规测试窗口，改用 expert 案例 1 + 3 个随机案例 + 5 个 WCA 预解稳定性替代。

关键断言：

- 45 token 单步回搜、宽/中层受限集合、旧 exhaustive 语义仍通过。
- `test-search-scope`：自动模式 28/37.65 = XXC 28/37.65，不再“自动更差”。
- `test-presearch-ida`：18 面转 8 步唯一解；45 动作 640 条解全部有效；引擎允许结尾转体时 MCC 最优 11.2（UI 禁结尾转体时为 12.0）；120 个 3 步下界可采纳。
- `stability-presearch`：5/5 有效（2.5s/组合）。

浏览器测试 `node tools/test-browser.mjs` **已通过**：

```
Browser boot, white default, center cells, solve worker and stop button passed:
22663 ms · 白底 · 5 段 · 转体 3
```

（测试里原先用 Cross 作为“慢搜索”样本；新引擎 Cross 只需 90ms，已改为 XXC 停止检查。）

---

## 4. 步数上限：保留，0=自动

**不建议删除。** 原因：

1. **MCC 优先必须有上限**：否则“长步数、低 MCC”没有有限目标。
2. **HTM 优先可以自动**：IDA* 找到最优即停；上限只是安全阀。
3. **完整复原需要上限**控制根生成数量。
4. 用户原始需求就是“可以给定步数上限，如 12hm”；删掉会违背需求，且内部仍需要默认值。

实现：

- 预解：`0` → HTM 14 / MCC 12；正数 → 该值。
- 完整复原：`0` → `6+3k`（k=2 时 12）。
- `maxRot` / `maxHtm` 现在对预解生效，且在 Cross/XC/XXC 目标下可见。
- 诊断显示“证明深度 X 步”，预算耗尽时显示“其余组合受预算限制”，不再谎称“完整搜索”。

---

## 5. 已知限制与后续

| 项 | 现状 | 建议 |
|---|---|---|
| MCC 全局最优证明 | 未实现分支定界/下界；`mccProved` 只在全部组合完成时为 true | 后续 M3：前缀下界 + best-first/beam，显示 `mccLowerBound` |
| k=3/4 | 仍走旧预算路径 | 需要 6+ 片表或 WASM |
| #57 样本 | 1.6s/组合 4/5；2.5s/组合 5/5 | 默认 effort 3=10s；需要 5/5 时用 effort 4=20s |
| 完整复原 beam | 仍用 `humanPenalty` 做 beam 启发式；最终排序严格 | 若要更纯的 HTM/MCC，可把 beam 的 `v` 也切到严格目标 |
| 精确根开销 | 固定/自动模式每 k 最多 1.2s；有模块级缓存 | 可调 `useExactPreSolve` / 预算 |
| 完整 5 案例 regress | 30 次全解 + 精确根，整轮超出常规测试窗口 | 已用 expert1 + 3 随机 + 5 WCA 稳定性替代；必要时 `useExactPreSolve:false` |
| 全解 resultCount=10 速度 | ZB 约 48-54s，CFOP 约 12-16s（未优化） | 本次只优化预解；全解 beam 可后续单独调 |
| 浏览器 | **已通过**（22.7s，白底 5 段转体 3） | 保持回归 |

---

## 6. 复现命令

```powershell
# 新引擎单元/对拍
node tools/test-presearch-ida.mjs

# 5 个 WCA 样本稳定性（默认 900ms/组合；可用 DEADLINE 覆盖）
$env:DEADLINE='2500'; node tools/stability-presearch.mjs

# 用户示例 8 步 + 旧实现 d7/d8 对拍
node tools/verify-plan-claims.mjs

# 完整复原单案例
node tools/one-expert-check.mjs

# 旧 exhaustive 规模（对照）
node tools/diag-probe-xxc.mjs
node tools/diag-45x24.mjs
```

---

## 7. 结论

- P0/P1 已完成：新引擎、worker、UI、完整复原接入、严格排序、“自动比较”、步数上限。
- 用户示例：**8 步最优**；UI 禁结尾转体时 MCC 最好 **12.0**（允许结尾转体时 11.2；面转 8 步 14.7，11 步示例 13.9）；旧实现 24 帧 175M/61s → 新实现单帧 4.11M/0.68s 全枚举 640 条。
- 5 个 WCA 样本：2.5s/组合下 **5/5 有效，HTM 7/7/9/9/9**；1.6s/组合 4/5。
- 步数上限保留，0=自动；MCC 模式仍需上限。
- 剩余最大项是 MCC 全局下界（M3）和 k=3/4 的精确化（M5）。
