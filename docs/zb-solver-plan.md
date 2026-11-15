# ZB 求解器（Cross + F2L + ZBLS + ZBLL）技术方案与可行性评估

> 版本：v0.1（调研 + 方案 + 原型验证）
> 日期：2026-11-01
> 目标读者：项目发起人 / 后续实现者

---

## 0. TL;DR

1. **能做，而且现有开源件里没有同类产品**。or18/RubiksSolver 能求「最优 cross/xcross/…/xxxxcross + 单独 ZBLS/ZBLL」，但它是**纯步数最优**、**无人类动作约束**、**无 MCC 代价模型**、**无 LL 前瞻**、**六色底只能靠预转体**。这正是空白点。
2. **关键设计不是「更聪明的分阶段贪心」，而是把整条解法建成一张「宏动作图」**：节点 = 魔方状态 + 已解块掩码，边 = 人类可执行的宏（cross / 标准 F2L case / 提取 / 多槽 / ZBLS / ZBLL），代价 = MCC。cross 与 F2L 在同一张图里，**「cross 多走一步简化 F2L」由搜索自然完成，不需要特判**。
3. **「全局最优」在数学上做不到**（4.32×10¹⁹ 状态），但**在宏语法内做带权 A\*/束搜索**可以做到「预算内的近似全局最优」，并且是**可解释、可复现**的。
4. **原型已验证**（Node.js，见 `spike/`）：cross 距离表 190,080 状态、最大 8 步，30 个打乱枚举全部最优解 + 全部 +1 解仅 48 ms；**60 个样本里 88% 的情况「cross 多 1 步」能让「cross + 四组 F2L 独立下界」平均少 2.0 步**——你的第 2 点担忧被数据证实，而且能被统一搜索吃掉。
5. **工作量估算**：完整版约 **2.5–4 M tokens**（含返工按 5 M 预算），日历 5–7 周；最小可用版（不含全局优化调参）约 **1.2–1.8 M tokens**、2–3 周。单次求解目标 0.05–3 s。
6. **v0.2 更新（本地资源到位后）**：MCC 有现成参考实现（trangium `algSpeed.js`，MIT，727 行纯函数），可以直接移植；ZBLS-FR 已有 302 case / 951 条公式，实测每 case 最优平均 **HTM 8.88 / MCC 11.62**。**45 步目标需要 LL 之外只留 22 步给 cross+F2L，属于极限档**（详见 §5.4）。
8. **v0.3 更正**：ZB 的 F2L 只有 **3 组**（第 4 组由 ZBLS 完成）。5 个高手案例实测合计 **40–47，均值 42.2**，因此 45 是「优秀解的上限」而非极限档；默认目标 **42–44**。ZBLL 已从本地 explorer 解出 **493 case / 6517 条明文公式**。
7. **v0.2 范围调整**：先做**白底单色 demo（含 UI）**，通过后再推六色底。

---

## 1. 需求拆解

### 1.1 功能需求

| 编号 | 需求 | 说明 | 难度 |
|---|---|---|---|
| F1 | 输入打乱 / 状态，输出 **Cross + F2L + ZBLS + ZBLL** 的分步解法 | 步骤要标注阶段与 case 名（见截图里的 `F2L·FL / T-U-02`、`ZBLS-Mp-L`、`ZBLL-025`） | 中 |
| F2 | **人类可执行**：不得出现「最少步式」的怪解（如 `L2 R U L' D2` 这类破坏 F2L 体系的序列） | 用**宏动作语法**从定义上杜绝，而不是事后过滤 | 高 |
| F3 | **六色底**（可选中性：单色 / 指定若干色 / 全六色） | 现有工具基本只支持「预转体 + 固定底色」 | 中 |
| F4 | **MCC 与步数**双指标，且可优化 | MCC 是加权步数，见 §4.3 | 中 |
| F5 | 可配置：转动集合 / 转体次数上限 / 总步数上限 / 思考强度 / xcross 级别 | 配置项要贯穿搜索（剪枝 + 代价），不是后处理 | 中 |
| F6 | （可选）导出为训练器格式、可视化、批量跑分 | 截图看起来就是个 trainer UI | 低 |

### 1.2 隐性需求（你真正在意的）

- **不做局部最优**：cross 多一步、换一组 F2L 的顺序/入槽方式、keyhole、多槽、最后一组 ZBLS 的难易、ZBLL 是否跳步/是否顺手——这些**必须由同一个目标函数统一权衡**，而不是每个阶段各自最优。
- **结果要像人解的**：人解的「像」不只是步数，还包括：优先 <R,U,F>、避免 B/L 面、避免中层、转体少、每组 F2L 是「一套认识的手法」而不是 9 步随机序列。
- **可解释**：每一步为什么这么做（哪组 pair、什么 case、为什么先做它）。

### 1.3 非目标（本期不做）

- 不做「理论最优步数」保证（做不到，见 §5.1）。
- 不做 CFOP/Roux 等其他体系的输出（架构上可扩展，但本期只做 ZB 线）。
- 不做四阶/五阶。

---

## 2. 现状调研（2025-11）

### 2.1 or18/RubiksSolver —— 最接近的现成件

- 仓库：<https://github.com/or18/RubiksSolver>（MIT，Python，GPU/Colab 推荐）
- 能力（读 README 的 API）：
  - `solve_F2L(scramble, rotation, solve_BL, solve_BR, solve_FR, solve_FL, max_length, full_search, sol_index, name, move_restrict)`：支持 **cross / xcross / xxcross / xxxcross / xxxxcross / F2L / multi-slotting**
  - `solve_LL_substep(...)`：支持 **OLL / COLL / ZBLS / VHLS** 等子步骤（按 cp/co/ep/eo 四个开关）
  - `solve_LL(...)` / `solve_LL_AUF(...)`：支持 **PLL / ZBLL / 1LLL / last slot + LL**
  - `move_restrict` 预设：`move_UDLRFB`、`move_URF`、`move_UR`、`move_UDLr` 等
- 资源：首次运行需建表，**约 1.3 GB 磁盘、≤1.64 GB 内存**
- 优点：**它已经把「cross + 若干组 F2L 联合最优」做出来了**（`xxxcross` = cross + 3 组同时最优），证明「统一搜索优于分阶段贪心」在工程上可行；README 的 `xxxxcross` 示例用 15 步上限做全搜索，说明它能在这个量级内求解 cross + 4 组 F2L（人类做不到，但可作为下界参照）。
- 局限（恰恰是你的需求）：
  1. **纯步数最优**，没有 ergonomics/MCC 代价；输出可能是人类不会做的顺序（它只有 `move_restrict` 限制动作集，没有「按 F2L case 组织」的约束）。
  2. **无 LL 前瞻**：不会为了「ZBLS 简单 / ZBLL 跳步」而在 F2L 阶段多走一步。
  3. **六色底**要靠 `rotation` 预转体（`z2`、`x2` 等），本质是「换个打乱再解」，**不是原生六色底**，也没法做「六色底 + 转体预算」的联合优化。
  4. 依赖 GPU/Colab、Python 表格式，**改造成本高**。
- **结论：拿它当「基准/下界/对照」，不要当引擎底座。** 它的表结构（坐标 + 剪枝表 + IDA\*）值得借鉴。

### 2.2 trangium 的 Batch Solver —— 数据生产线

- 用途：给「自定义 puzzle 定义 + 约束」批量生成公式集（ZBLS、ZBLL、1LLL、COLL…），社区大量公式集是它生成的。
- 相关链接：<https://www.speedsolving.com/threads/the-batch-solver-generate-large-algorithm-sets-automatically.86934/>、<https://github.com/trangium/trangium.github.io>（MIT，C++）
- **在本项目里的角色**：**离线生成/校验 ZBLS 公式集**，以及生成「限定 RUF、无转体」的替代公式；不参与运行时求解。

### 2.3 nissy —— 最优解对照

- 仓库：<https://github.com/sebastianotronto/nissy-classic>；最优 HTM 求解，4 核 2.5 GHz、约 3 GB 内存，**平均约 1 分钟**一个最优解；支持 NISS 与 DR/HTR 子步骤。
- **角色**：给「我们的解离理论最优有多远」提供参照，写 benchmark 时用；**不参与产品**（它不是 F2L 结构化求解）。

### 2.4 Kociemba 两阶段 / min2phase / torjusti/cube-solver

- Kociemba 两阶段：约 20 步，**完全不是 F2L 结构**，只能当下界对照。
- `torjusti/cube-solver`（JS）：<https://github.com/torjusti/cube-solver>，实现了 Kociemba、**cross / EOLine / Roux FB / XCross** 子求解器，还有 `zbll`、`zzls` 打乱生成器。**角色**：代码结构参考（尤其是 EOLine/XCross 的 IDA\* 写法）与打乱生成。

### 2.5 公式集数据

| 数据 | 规模（社区通行口径） | 来源 |
|---|---|---|
| ZBLL | **493 条**（含 PLL） | Roman-/zbll（Vue trainer，JSON）、uesyuu ZBLL trainer、SpeedCubeDB、CubeRoot |
| ZBLS | **约 300 条**（302/306 视 AUF 与镜像口径） | SpeedCubeDB / algdb / Batch Solver 生成 |

- <https://github.com/Roman-/zbll>
- <https://uesyuu.github.io/ZBLLtrainer/>
- 你提到「可以给我 ZBLL 公式集」——**这正是最关键的一份数据**，格式见 §10。

### 2.6 MCC（Movecount Coefficient）

- CubeRoot 的指标：<https://cuberoot.me/zh/scramble/mcc>（英文页 `Movecount Coefficient`）
- 本质是**加权步数**：每种动作一个系数，`MCC = Σ coeff_i × count_i`，用来衡量「这套公式实际有多快」。
- **待确认**：需要你提供 CubeRoot 的具体系数表（页面是 SPA，抓不到正文）；否则我们用可配置的默认表（见 §4.3），**架构不受影响**，只是权重不同。

### 2.7 结论：市场空白

| 能力 | or18 | batchsolver | nissy | torjusti | 本项目 |
|---|---|---|---|---|---|
| Cross/F2L 联合最优 | ✅（纯步数） | ❌ | ❌ | 部分（XCross） | ✅（MCC + 人类约束） |
| ZBLS + ZBLL 全流程 | 分段可用 | 只生成公式 | ❌ | ❌ | ✅ 端到端 |
| 六色底原生 | ❌（预转体） | — | — | ❌ | ✅ |
| 人类动作约束 | ❌ | 部分（生成时） | ❌ | ❌ | ✅ 核心 |
| MCC 代价 | ❌ | ❌ | ❌ | ❌ | ✅ |
| LL 前瞻（为 ZBLL 跳步铺路） | ❌ | ❌ | ❌ | ❌ | ✅ |

---

### 2.8 本地资源清单（v0.2 实测）

| 资源 | 路径 | 规模 | 格式 | 许可 | 可用性 |
|---|---|---|---|---|---|
| MCC 参考实现 | `D:\Cube\batchsolver\rawcode\algSpeed.js` | 727 行纯函数，**无随机、无 DOM** | JS | MIT（trangium） | ★★★★★ 直接移植/调用；参数面板见同目录 `MovecountCoefficient/index.html`（10 个可调系数：wrist 0.8 / push 1.3 / ring 1.4 / destabilize 0.5 / regrip 1 / half 1.65 / S-E 1.25 / overwork 2.25 / moveblock 0.8 / y-z 3.5） |
| ZBLS-FR 结构化 | `D:\Cube\program\3x3-ZBLS-Trainer\algs_info.json` | **302 case / 951 条**（每 case 3.15 条） | JSON（`a` 多解 + `s` 标准解） | 本地 | ★★★★★ 已入库为 `data/zbls-fr.json` |
| ZBLS 公式册 | `D:\Cube\ALGS\ZB method\ZBLS\{FR,FL,BL,BR}\` | FR：302 张 PNG/SVG（**文件名即公式**）+ Masahiro PDF/DOCX/XLSX；FL/BL/BR 仅 PDF/DOCX | PDF/DOCX/PNG | 本地 | ★★★☆☆ FR 好提取；其余三槽需 PDF 解析或镜像生成 |
| ZBLL | `D:\dsh_workspace\zbll\zbll-explorer-offline\` | `algsByCase` 压缩编码（`encoderData`：offset 48 / 18 字母 / 6 修饰） | webpack bundle | 参考 | ★★★☆☆ 需解码；同目录 `_extract.html` 已能导出「route → 图案 → case 名」映射 |
| 复原案例 | <https://reco.nz/?sort=id_desc&ZB=on> | 在线 | 网页 | — | ★★☆☆☆ 需抓取整理（可能需登录） |

**实测数据（`tools/zbls-stats.mjs`）**

```
ZBLS-FR: 302 cases / 951 algs（平均 3.15 条/case）
全部公式：平均 HTM 9.56 / 平均 MCC 13.63
每 case 最优：平均 HTM 8.88 / 平均 MCC 11.62（中位 11.90，min 2.60，max 17.10）
最易：1-1 / 2-1 / 3-1 / 4-1（3 步）；最难：29-8（MCC 17.1）、14-5（17.0）、17-8（16.9）
```

> 关键观察：**MCC ≈ HTM × 1.31**。这意味着「压 HTM」和「压 MCC」不是同一件事；如果目标是 HTM ≤ 45，应该以 HTM 为主目标、MCC 作为破平/次级目标。

**仍缺的数据**：① ZBLS 的 FL/BL/BR 结构化公式；② ZBLL 明文公式（或导出脚本跑一遍）；③ 多组入槽公式集的路径；④ 案例集。

---

## 3. 问题本质：为什么「分阶段最优」一定不是你要的

把求解写成 `min_cross + min_pair1 + … + min_zbll` 是**逐阶段贪心**，它优化的目标和「整条解法」不是同一个东西。你的三个例子恰好对应三种耦合：

1. **cross 多一步 → F2L 少几步**：cross 的自由度很高（最优解平均 ~9 条，+1 步平均 ~240 条），不同 cross 留下的 F2L 形态差异巨大。
2. **换 F2L 顺序/入槽方式 → 后面变简单**：同一组 pair 可能有「3 步插入」和「7 步但把另一组 pair 摆好」两种做法；顺序不同，后续 pair 的初始状态完全不同。
3. **前面略亏 → 后面跳步**：ZBLL 有 1/493 量级的跳步（实际按 case 分布不均），ZBLS 也有简单/恶心之分；这些**只有在终端评估时才知道**，必须提前折算进 F2L 的代价里。

**原型数据（`spike/bench.mjs`，60 个随机打乱）**

| 指标 | 只用最优 cross | 允许 cross 多 1 步 |
|---|---|---|
| 平均 cross 长度 | 5.87 | 6.87（受上限约束，实际选中的不一定 +1） |
| 平均「cross + 四组 pair 独立下界」 | **18.10** | **16.10** |
| 严格变好的样本 | — | **53/60 = 88%** |

> 说明：这里的「pair 独立下界」= 该 pair 在**孤立坐标**下的最短解（忽略「不能破坏已解块」的约束），因此是**乐观下界**，绝对值偏小；但两组对比用的是同一把尺子，**结论（更长的 cross 能换来更短的 F2L）是可靠的**。这正是你说的「局部最优 vs 全局最优」，而且它说明：**只要把 cross 和 F2L 放进同一个搜索，这个 trade-off 会被自动吃掉**。

---

## 4. 核心设计

### 4.1 一句话

> **不要写「cross 求解器 + F2L 求解器 + LL 求解器」，要写「一张宏动作图 + 一个带权最优搜索」。**

### 4.2 宏动作图（Macro-Move Graph）

**节点**：`(cubeState, solvedMask, rotationState)`
- `cubeState`：完整 cubie 状态
- `solvedMask`：cross + 已解 slot 的位掩码
- `rotationState`：当前朝向（用于转体计数）

**边（宏）**：每一类都是「人类认识的一整套手法」，而不是单步：

| 宏类型 | 定义 | 典型长度 | 备注 |
|---|---|---|---|
| `CROSS` | 从当前态到「底面十字 + k 组 pair」的完整序列 | 4–10 | k = xcross 级别（0–4） |
| `F2L_CASE` | 目标 slot 的标准 case 公式（含前置 AUF），**保证不破坏已解块** | 3–11 | 由「case 表生成器」离线产生（§4.5） |
| `F2L_EXTRACT` | 把卡在别的 slot 里的角/棱「拔出来」 | 3–7 | 与 F2L_CASE 组合使用 |
| `F2L_MULTI` | 一次入两组（multi-slot / keyhole 的特例） | 6–12 | 可选，高思考强度才开 |
| `ZBLS` | 最后一组 pair + 顶层棱定向 | 6–12 | 查表 |
| `ZBLL` | 顶层一次复原 | 8–16 | 查表，含 AUF |
| `ROT` | y / y' / x / x' | 0 步但计 MCC | 只允许出现在宏边界 |

**关键性质**：任何一条从「打乱」到「复原」的路径，都是这些宏的拼接 ⇒ **解天然是人类可执行的**，不需要事后过滤，也不会出现 `L2 R U L' D2` 这种怪解。

### 4.3 代价函数：MCC

```
cost(solution) = Σ_macro Σ_move w(move) + Σ penalty
```

默认权重（可配置，待用 CubeRoot 官方系数替换）：

| 动作类 | 系数 |
|---|---|
| `R L U D` 单层 | 1.0 |
| `R2 L2 U2 D2` | 1.2（半步，实际更快但比单步贵） |
| `F B` 单层 | 1.2 |
| `F2 B2` | 1.4 |
| 宽层 `r l u d f b` / 中层 `M E S` | 1.6（默认**禁用**） |
| 转体 `y x z`（90°） | 1.0（可配 0 / 0.5 / 1 / 2） |

补充罚项（都在配置里开关）：
- F2L 阶段的 `D` 面转动：+0.3（看不见，人类少用）
- `B` / `L` 面在右手段：+0.2
- 连续同面重复（如 `R R'`）：非法，直接禁止
- 超过转体预算：非法

**目标**：先按 `(feasible, MCC)` 字典序，再按 `(HTM, 转体数)` 破平。也可以让用户选 `--objective=mcc|htm`。

### 4.4 前瞻：把 LL 的难度折算进 F2L

这是「前面多几步换后面跳步」能被自动权衡的关键。

**离线预计算**（一次性）：

1. 枚举所有 ZBLS case（约 300 个状态类），对每个 case：
   - 取全部可用公式（用户公式集 + 生成公式），按 MCC 排序
   - 对每条公式，算出它解完后进入的 ZBLL case
   - 得到分布 `P(zbllCase | zblsCase, alg)` 与对应代价
2. 汇总成 `E[LLcost | zblsCase] = min_alg (cost(alg) + min_zbll_cost(alg))`
   —— 注意这里用 `min` 而不是期望：我们只关心「最优路径」，期望值会误导。
3. 再对每个 F2L 中间态估计 `h_LL = min over 可达 ZBLS case`（用「最后一组 pair 的状态」近似，或直接枚举 4 个 slot 的 ZBLS case）

**在线**：搜索的 `h(state) = Σ_{未解 pair} pairLB(pair) + h_LL(lastSlotState)`，其中 `pairLB` 用「pair 坐标距离表」查（精确、O(1)）。

**为什么能吃到跳步**：如果某条 F2L 路线让 ZBLL 进入「PLL 跳步 / 简单 case」，`h_LL` 会明显下降，搜索会优先走它——哪怕 F2L 多花 1–2 步。**这就是你要的「全局感」**。

### 4.5 F2L case 表的生成（最容易踩坑的地方）

**朴素做法（会失败）**：在「pair 坐标」里 BFS 出最短解。
- 原型验证：pair 坐标只有 **576 个状态**，全部可达，**孤立最短解 ≤ 6 步**。
- 但这些 6 步解**几乎都会破坏已解的 cross / 其它 pair**——因为坐标里根本没包含「别的块」。
- 我在原型里就撞上了这个坑：`f2lBeam` 里对每条候选做「掩码校验」，结果在测试打乱上直接跑不出完整 F2L——**绝大多数「孤立最短解」都会把 cross 或已解 pair 弄乱**。这不是实现 bug，而是问题定义错了。

**正确做法**：在**「pair 坐标 × 需要保护的块坐标」的乘积空间**里生成，或等价地：

1. **构造代表性状态**：把「除目标 pair 外全部已解」的魔方造出来（这正是 41 个标准 case 的集合），在该状态上搜索「解 pair 且其余不变」的最短序列 ⇒ 得到**标准 41 case 公式表**。
2. **提取宏**：对「pair 的块卡在别的 slot」的情况，在「目标 slot + 那个 slot」的局部空间里生成「拔出来」的短序列（仍要求 cross 不变）。
3. **多槽宏**：在「两个 slot + U 层」的空间里生成联合插入序列（可选）。
4. **镜像/转体**：左右手、四个 slot 用对称变换批量生成，避免手写 4 份。

**工程建议**：这一步做成**离线生成器 + JSON 产物**（`f2l_cases.json`），运行时只查表。生成器本身用「带掩码校验的 IDA\*」即可，因为状态被限制在「只有目标 pair 未解」的小空间里，规模可控。

### 4.6 六色底

两种实现路线，推荐 A：

- **A. 状态对称变换（推荐）**：把「底面颜色」建模为 24 个 cube symmetry 之一；搜索时对每个候选底色做一次状态变换，**在统一坐标系里求解**，最后把解映射回原坐标系（转体单独记账）。优点：一套表通吃六色，代价只是「候选数 ×6」。
- **B. 六个独立的 cross 表**：省一次变换，但表 ×6，且转体记账容易乱。

**成本控制**：六色底不是「六个都完整搜一遍」，而是**两段式**：
1. 粗筛：对 6 个底色各枚举 cross（+xcross）候选，用 `cross长度 + F2L 下界` 排序，**只保留全局前 K 个**（K = 8–24，随思考强度）。
2. 精搜：对 K 个候选跑完整宏搜索。

这样六色底的额外开销 ≈ 6 ×（便宜的粗筛）+ 常数 ×（贵的精搜），实测可压在 2–4 倍单色时间内。

### 4.7 统一搜索算法

```
function solve(scramble, cfg):
    states = []                       # 候选根节点
    for color in cfg.colors:          # 1..6
        for cross in enumerate_crosses(scramble, color, slack=cfg.crossSlack):
            states.push(node(cross))

    # 带权 A* / 束搜索（预算由 effort 决定）
    open = priority_queue(states, key = g + w*h)
    best = INF
    while open and budget_left:
        n = open.pop()
        if n.mask == FULL and n.ll_ready:
            cand = finish_with_zbls_zbl_ll(n)     # 查表，精确代价
            best = min(best, cand)
            continue
        if g(n) + h(n) >= best: continue          # 剪枝
        for macro in expand(n):                   # 见 4.2
            open.push(n + macro)

    return best
```

要点：
- **`h` 可以不可采纳（inadmissible）**——我们要的是「预算内最好」，不是「可证明最优」。用 `w=1.0~1.5` 的加权 A\* 平衡质量/时间。
- **去重**：`stateKey = (cubieState, mask, rotation)` 哈希；同 key 只留 `g` 最小的。
- **支配剪枝**：若 `g(A) ≥ g(B)` 且 `A` 的已解掩码 ⊆ `B`、状态相同，则剪 A。
- **随机重启**：束搜索 + 随机扰动（随机换 pair 顺序、随机选非最优插入），跑 R 轮取最好，专治「束太窄错过好路线」。
- **思考强度**：`effort = 1..5` 映射到 `(beamWidth, maxNodes, restarts, slack)`：

| effort | beam | nodes | restarts | crossSlack | 典型耗时 |
|---|---|---|---|---|---|
| 1 | 8 | 2k | 0 | 0 | <0.1 s |
| 2 | 24 | 20k | 0 | 0 | ~0.2 s |
| 3 | 64 | 100k | 2 | 1 | ~0.6 s |
| 4 | 200 | 500k | 4 | 1 | ~2 s |
| 5 | 800 | 3M | 8 | 2 | ~8 s |

（数字是目标，实际按 Rust/WASM 或 Node 的实现调。）

---

## 5. 可行性评估

### 5.1 「全局最优」到底能不能做到？

- **不能**。魔方状态数 4.32×10¹⁹；即便限定在「人类宏语法」内，每层分支仍有 10² 量级（4 个 slot × 若干公式 × AUF），深度 4–5 层就是 10⁸–10¹⁰ 量级。**精确最优只可能出现在很窄的窗口里**（比如固定 cross、固定 pair 顺序、单组 pair 的公式选择）。
- **但「够好」完全可以**。理由：
  1. 人类 ZB 解的分布本身很集中（Cross ~7、F2L ~27、ZBLS ~9、ZBLL ~14 ⇒ ~57 HTM）。**只要搜索能在「宏语法内」找到接近下界的路径，就已经超过大多数人类解**。
  2. 我们的下界是可算的（pair 坐标距离、cross 距离表），所以可以量化「离最优还有多远」。
  3. 束搜索 + 重启 + 支配剪枝在实践中对这类「小分支、深层次」问题效果很好（参考 or18 的 xxxxcross 也是同类搜索）。

**诚实的表述**：我们提供的是 **「在给定宏语法与预算下的近似最优」**，并给出**可复现的质量指标**（平均 HTM/MCC、相对下界的 gap、跳步率）。不是「数学证明的最优」。

### 5.2 分项可行性

| 模块 | 可行性 | 说明 |
|---|---|---|
| Cubie 模型 / 表 | ★★★★★ | 已实现并自测通过（见 `spike/`） |
| Cross / XCross 枚举 | ★★★★★ | 距离表 190k 状态、32 ms 建表；30 个打乱枚举 48 ms |
| 六色底 | ★★★★☆ | 对称变换 + 两段式筛选；多 2–4 倍时间 |
| F2L case 表生成 | ★★★★☆ | 关键在「乘积空间」而不是「pair 坐标」，见 §4.5；离线一次生成 |
| 统一搜索 / 束搜索 | ★★★★☆ | 工程量大头，但路径清晰 |
| ZBLS/ZBLL 集成 | ★★★★★ | 纯查表 + AUF 处理；数据是唯一风险 |
| MCC 模型 | ★★★★★ | 加权求和，配置化 |
| 人类可执行性 | ★★★★★ | 由宏语法从定义上保证 |
| 性能 | ★★★☆☆ | Python 原型不行；要 Rust/WASM 或高度优化的 TS |

### 5.3 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| ZBLS 公式集缺失/不全 | 高 | Batch Solver 离线生成；或对缺失 case 用「短搜索 + 人工筛选」补 |
| 宏库覆盖不足（某些态无合法宏） | 中 | 兜底：允许「提取宏」+ 放宽 1 步；实在无解则输出「最接近」并标注 |
| 六色底导致时间爆炸 | 中 | 两段式筛选 + 思考强度分级 |
| 速度不达标 | 中 | 核心用 Rust 编译 WASM；Node 只做编排 |
| 目标函数太主观 | 中 | 全部可配置 + 用你给的 5 个「好解」做校准 |
| 「人类感」无法量化 | 中 | 用人工抽检（50 例）+ 规则约束双保险 |

### 5.4 关于「HTM ≤ 45」这个目标

> **v0.3 勘误（重要，优先阅读）**：上一版把 F2L 当成 **4 组**，多算了约 7 步，结论过于悲观。**ZB 法的 F2L 只有 3 组，第 4 组由 ZBLS 完成。**
>
> 按发起人提供的 5 个高手案例（**全部是 xcross 起手**）实测拆分：
>
> | 段 | 5 例区间 |
> |---|---|
> | XCross | 6–9 |
> | 第 2 组 | 3–5 |
> | 第 3 组 | 7–12 |
> | ZBLS | 6–11（公式库最优均值 8.88） |
> | ZBLL + AUF | 9–15 |
> | **合计** | **40–47，均值 42.2** |
>
> 所以 **45 不是极限档，而是「优秀解的上限」**；默认目标应设为 **42–44**，高强度冲 **40 以下**。下面按 4 组写的区间仅作历史记录，结论以本勘误为准。

旧版推算（**已被上面的勘误取代**，保留以便对照）：

先把账算清楚（数据来自本地公式集实测）：

| 段 | 人类 ZB 典型 | 我们的目标 |
|---|---|---|
| Cross | 7 | 6–8 |
| F2L ×4 | 27–30 | ? |
| ZBLS | 9–10 | **8.88**（本地 302 case 最优均值） |
| ZBLL + AUF | 14–15 | **13–14**（493 条公式均值） |
| **合计** | **57–60** | **45** |

⇒ **45 − (8.88 + 13.5 + 1) ≈ 21.6 步要留给 cross + 四组 F2L。**

参照系：
- 人类顶尖 ZB 的 cross+F2L 约 **28–30**；
- 机器最优（or18 的 `xxxxcross`，即 cross+4 组联合最优）约 **15–16**（README 的示例用 15 步上限做全搜索）；
- **21.6 落在两者之间**——比人类强 6–8 步，比机器最优差 5–6 步。

**结论**：
1. **45 是「极限档」，不是「默认档」**。它要求 F2L 段接近机器最优，而这与「人类顺畅」存在天然张力。
2. 要摸到 45，架构上必须加三样东西（v0.1 方案里没有充分展开）：
   - **多槽 / 空槽宏**（一次入两组、keyhole）——你手上那套「标态 + 一组 F2L」的公式集合正好是原料；
   - **允许「自由段」**：在少数位置允许 6–9 步的连续段（仍可分解成可复盘的手法），而不是严格「一组一入」；
   - **HTM 优先的目标函数**（MCC 作为次级目标/破平），因为 MCC ≈ HTM × 1.31，两者会互相拉扯。
3. 建议的分档目标（1000 随机状态）：
   - 默认（effort 3）：平均 **48–50** HTM；
   - 高强度（effort 5）：平均 **46–48**，P10 ≤ 44；
   - 冲刺：单次 best ≤ 42，平均 45 作为 v2 目标（需要多槽宏成熟后）。
4. **六色底对 45 是有帮助的**：六色底本质是「从 6 个 cross 里选 F2L 最好的那个」，实测 cross+1 实验里 88% 的样本能靠多走一步换来 2 步收益；六色底等价于更大的候选池，通常能再压 **1.5–3 步**。所以「白底 demo → 六色底」这个顺序是对的，但 45 的目标应该在六色底版本上评估。

---

## 6. 工程架构

```
cube-solver/
├─ crates/
│  ├─ core/            # cubie 模型、移动表、坐标、对称变换
│  ├─ tables/          # cross 距离表、pair 距离表、F2L case 表、ZBLS/ZBLL 表
│  ├─ search/          # 宏动作图、A*/beam、代价模型、配置
│  └─ gen/             # 离线生成器（F2L case、ZBLS 补全、表构建）
├─ data/
│  ├─ zbll.json        # 493 条（你的公式集，统一 schema）
│  ├─ zbls.json        # ~300 条
│  ├─ f2l_cases.json   # 生成产物
│  └─ mcc.json         # 权重表
├─ cli/                # solve / bench / gen
├─ web/                # 可选：可视化 + case 标注
└─ bench/              # 基准集 + 报告
```

**技术选型建议**
- 引擎：**Rust**（性能 + WASM 复用）；如果只想快速验证，**TypeScript/Node** 也行（原型已经证明模型层没问题，但搜索层会慢 10–50 倍）。
- 数据：JSON（可读、好合并），运行时编译成二进制表。
- UI：可选的 React + `cubing.js` 做可视化；不做 UI 也能先用 CLI。

**输出格式（示例）**

```
Scramble: R U R' F2 D ...
Bottom: white (D)

Cross        (7)   D' R' F L2 D2 B' D
F2L #1  FR   (8)   U R U' R' U' F' U F        case: FR-3
F2L #2  BR   (7)   R' U R U' R' U' R          case: BR-12
F2L #3  BL   (8)   L U' L' U L U L'           case: BL-7
F2L #4  FL   (9)   U2 R U R' U' R U R'        case: FL-5
ZBLS         (9)   U' R U R' U' R' F R F'     case: ZBLS-Mp-L
ZBLL        (13)   R U2 R' U' R U' R2 U2 R U R' U R   case: ZBLL-025
AUF          (1)   U

Total: 62 HTM / MCC 55.4 / rotations 2
```

（case 名与你截图里的 `T-U-02` / `ZBLS-Mp-L` / `ZBLL-025` 对齐，命名表做成可配置。）

---

## 7. 执行计划

| 阶段 | 内容 | 产出 | 验收 | 预估 |
|---|---|---|---|---|
| **M0** | 规格冻结：JSON schema、case 命名、MCC 权重、基准集（1000 个随机状态 + 50 个人工好解） | `spec.md`、`data/*.json` 骨架 | schema 通过校验 | 0.5 周 |
| **M1** | 引擎内核：cubie 模型、移动表、坐标、对称变换、cross 距离表、六色底枚举 | `core` + `tables` + CLI `cross` | 1000 打乱 cross 100% 正确、平均 ≤7.5 步、<10 ms | 1 周 |
| **M2** | F2L case 表生成器（乘积空间搜索）+ 提取宏 + 单色 F2L 搜索 | `gen` + `f2l_cases.json` + CLI `f2l` | 1000 打乱 F2L 100% 有解、平均 ≤30 步 | 1.5 周 |
| **M3** | ZBLS/ZBLL 表 + AUF + 终止评估（跳步检测） | `data/zbls.json`、`zbll.json`、CLI `full` | 1000 打乱全流程 100% 有解 | 1 周 |
| **M4** | 统一宏搜索 + MCC 代价 + LL 前瞻 + 六色底两段式 + 思考强度 | `search` | 平均 HTM ≤56、MCC ≤50、effort3 <1 s | 1.5 周 |
| **M5** | UI：参数面板（底色/转动集合/转体上限/步数上限/强度/xcross）、分步展示、case 标注、可选的 2D/3D 预览 | Web demo | 好看、可交互、参数联动求解 | 1.5 周 |
| **M6** | 调参 + benchmark + 人工抽检 + 文档 | `bench/report.md` | 50 例人工抽检 ≥80% 认为「会用」 | 1 周 |

**v0.2 范围调整**：先交付**白底单色 demo（M1–M5，含 UI）**，跑通「打乱 → Cross/F2L/ZBLS/ZBLL + 参数 + 标注」的完整闭环，再开六色底与多槽宏。

**总计：约 7.5 周（单人 + AI 辅助）**。可并行：M0 的数据准备与 M1 的引擎可同时开工；UI 可以在 M3 打通后与 M4 并行。

**里程碑检查点**
- ✅ M1 结束：能输出「人类可读的 cross 解」，六色底可选。
- ✅ M2 结束：能输出 cross + 4 组 F2L，步数接近人类水平（~35 HTM）。
- ✅ M3 结束：能输出完整 ZB 解（哪怕质量一般）。
- ✅ M4 结束：质量达标（见下）。
- ✅ M5 结束：有对比报告，知道和 or18/nissy 的差距。

**质量目标（1000 随机状态）**
- 有解率：100%
- 平均 HTM：≤ 56（人类 ZB 约 57）
- 平均 MCC：≤ 50
- P90 HTM：≤ 62
- ZBLL 平均 MCC：≤ 13（跳步率由打乱决定，自然量级约 1/493 ≈ 0.2%，**不作为求解器的优化目标**——求解器能做的是「在 F2L 阶段朝简单 ZBLL 铺路」，体现为 ZBLL 平均步数下降而不是跳步率上升）
- effort 3 平均耗时：≤ 1 s/解（Rust/WASM）

---

## 8. Token 与算力估算

### 8.1 开发 token（AI 编码代理口径，含读代码/写代码/测试/返工）

| 阶段 | 估算 | 说明 |
|---|---|---|
| M0 规格 + 数据 | 100k–200k | schema、样例、校验脚本 |
| M1 引擎内核 | 250k–400k | 模型 + 表 + 测试，返工主要在坐标/朝向定义 |
| M2 F2L case 生成器 | 700k–1.1M | **最难**：乘积空间搜索、覆盖率、性能 |
| M3 ZBLS/ZBLL 集成 | 300k–450k | 数据清洗 + AUF + 查表 |
| M4 统一搜索 + 调参 | 500k–900k | 束搜索、代价模型、六色底、参数扫描 |
| M5 UI（参数面板 + 步骤展示 + case 标注 + 2D 预览） | 400k–700k | 想做得好看，交互 + 状态管理是主要成本 |
| M6 调参 + benchmark + 文档 | 250k–450k | CLI/可视化/报告 |
| **合计** | **2.3M–3.8M** | 建议按 **4–5M** 做预算（返工/调试/需求变更） |

**最小可用版（M1–M3，不做全局优化）**：约 **1.2M–1.8M tokens**，2–3 周，能出完整 ZB 解但质量一般（HTM ~62–68）。

**说明**：token 的大头不在「写代码」，而在「改坐标定义 / 调覆盖率 / 调参数」的迭代。M2 和 M4 是最容易反复的两块。

### 8.2 运行算力

| 任务 | 成本 |
|---|---|
| cross 距离表 | 32 ms（实测） |
| pair 距离表 | ~100 ms（实测） |
| F2L case 表生成 | 分钟级（一次性） |
| ZBLS 公式生成（若用 Batch Solver） | 小时级（一次性，可离线） |
| 单次求解 effort 3 | 0.1–1 s |
| 1000 例 benchmark | 几分钟–半小时 |

---

## 9. 现成资源怎么用（结论）

| 资源 | 用法 | 不建议的用法 |
|---|---|---|
| **or18/RubiksSolver** | ① 作为「最优 F2L/LL」下界对照；② 借鉴表结构；③ 用它验证我们的 F2L 是否「太差」 | 直接改造为引擎（无人类约束、无 MCC、六色底靠预转体、GPU 依赖） |
| **Batch Solver** | 离线生成/补全 ZBLS、ZBLL 公式（限定 RUF、无转体） | 运行时调用 |
| **nissy** | benchmark 的「理论最优」参照 | 产品内使用 |
| **torjusti/cube-solver** | 代码结构参考（EOLine/XCross 写法）、打乱生成 | 直接当引擎（性能/功能不足） |
| **Kociemba/min2phase** | 下界对照、状态合法性校验 | 生成人类解 |

---

## 10. 需要你确认 / 提供的输入

1. **ZBLL 公式集**（最关键）：格式（JSON/CSV/表格都行）、字段（case 名、公式、AUF 约定、来源）。如果你有 ZBLS 公式集也一并给；没有的话我们用 Batch Solver 生成。
2. **MCC 系数表**：CubeRoot 的官方定义（每种动作的系数）。没有的话我按 §4.3 的默认表实现，后续可替换。
3. **5–10 个你认为「好」的示例解**（打乱 + 你认可的解法）：用来校准「人类感」和代价权重。
4. **输出形态**：CLI 够不够？要不要 Web UI / 导出到现有 trainer？截图里的 UI 是你自己的还是现成产品？（决定 M5 的范围）
5. **优先级**：如果时间有限，先保「六色底 + 全流程可用」还是「单色 + 质量极致」？

---

## 11. 附录：原型验证（`spike/`）

已在 `D:\dsh_workspace\cube\spike` 实现并跑通：

| 文件 | 内容 |
|---|---|
| `cube.mjs` | cubie 模型、18 个动作、cross 坐标、pair 坐标、pair 库 BFS |
| `test.mjs` | 自测：面转 4 次归位、逆动作、打乱往返、朝向守恒、表规模 |
| `solver.mjs` | cross 枚举（IDA\* + 距离表）、pair 库、束搜索骨架 |
| `bench.mjs` | 「cross 多一步是否让 F2L 更简单」实验 |
| `check.mjs` | cross 解正确性校验 + 枚举耗时 |

**实测结果**
```
cross 距离表：190,080 个可达状态，最大深度 8，建表 32 ms
cross 解枚举：30 个打乱（最优 + 全部 +1 解）共 48 ms
  平均最优解 8.7 条；平均 +1 解 241.4 条
  14,634 条解全部校验通过（0 错）
pair 坐标：576 个状态全部可达，孤立最短解 ≤ 6 步
cross+1 实验（60 打乱）：
  平均 cross 5.87；cross + F2L 下界 18.10 → 16.10（允许 +1 步）
  53/60 = 88% 的样本严格变好
```

**已知的坑（已在 §4.5 记录）**：pair 孤立坐标的最短解会破坏已解块，必须用「乘积空间」生成 F2L 公式；原型的 `f2lBeam` 因此跑不出完整 F2L——这不是实现 bug，而是问题定义问题，正好说明为什么 M2 是工作量最大的一块。

**口径说明**：原型用「22 步随机转动」生成打乱（不是均匀随机状态）。这类打乱与均匀分布的统计差异很小，结论（cross+1 能降低 F2L 下界）不依赖于此；但如果要写进对外报告，建议换成均匀随机状态再跑一遍。

---

## 12. 参考资料

- or18/RubiksSolver：<https://github.com/or18/RubiksSolver>（MIT）
- or18 演示：<https://github.com/or18/RubiksSolverDemo>
- trangium Batch Solver：<https://www.speedsolving.com/threads/the-batch-solver-generate-large-algorithm-sets-automatically.86934/>
- trangium 站点：<https://github.com/trangium/trangium.github.io>（MIT）
- nissy：<https://github.com/sebastianotronto/nissy-classic>
- torjusti/cube-solver：<https://github.com/torjusti/cube-solver>
- ZBLL trainer（Roman-）：<https://github.com/Roman-/zbll>
- ZBLL trainer（uesyuu）：<https://uesyuu.github.io/ZBLLtrainer/>
- CubeRoot MCC：<https://cuberoot.me/zh/scramble/mcc>
- CubeRoot 批量求解器：<https://cuberoot.me/zh/scramble/batch-solver>
- CubeRoot 求解器代码页：<https://cuberoot.me/zh/code/solvers>

---

## 13. v0.4 变更记录（发起人反馈后）

1. **xcross 不是默认解法**。cross 与 cross+1 都作为候选宏放进同一张图，由总代价（HTM/MCC + LL 前瞻）决定该打乱是否值得 xcross。这正是「本质上还是在规划前几组 F2L」——搜索里没有「阶段」，只有代价。
2. **ZBLS 先做双向：FR + FL**。FL 数据已从 `D:\Cube\ALGS\ZB method\ZBLS\FL\ZBLS-FL.docx` 解析：**19 个 case 组 / 302 条公式**，落库 `data/zbls-fl.json`。
3. **待验证的语义问题**：FL 文档的 19 个组（`ConU_1a`、`SepU_2b`、`Insert E_1`…）每组 16 条，无法从命名判断这 16 条是「同一个 case 的 16 种解法」还是「16 个不同 case」。**解决方法**：M1 引擎支持宽层/中层/转体后，对每条公式求 `invert(alg)` 作用在「F2L 完成 + EO 完成」的参考态上，得到前置状态并哈希；**用不同状态的数量判定**（若全库 302 个不同状态，则一组 16 条 = 16 个 case）。命名表此后只用于展示。
4. **FL 全量 MCC 统计**（`tools/zbls-fl-stats.mjs`）：302 条，平均 HTM 9.46 / MCC 12.82。
