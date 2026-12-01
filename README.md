# 魔方求解器（ZB / CFOP）

**简体中文** | [English](README.en.md) | **在线体验（GitHub Pages）**：https://sjdjs-max.github.io/Cube-solver/

一个支持本地离线与 GitHub Pages 在线运行的 3×3×3 魔方求解器，提供 **ZB** 与 **CFOP** 两条完整路线，也支持只求 Cross / XCross / XXCross / XXXC / XXXXC / F2L 等部分目标。公式数据、cubing.js、3D 展示资源与零依赖 WebAssembly 内核均内置在项目内，本地启动无需联网。

主要能力：

- 多底色、24 种观察朝向、面转 / 宽层 / 中层动作集合、执行转体上限；
- 目标感知的预解搜索（Cross、XCross、XXCross、XXXC、XXXXC，以及“+标态”自由 pair 插入、Keyhole 预搜索二次深度延续、2-Pair 联合剪枝表与极限模式全局 NISS 伪块预解）；
- F2L 库 + 现场计算的短宏、空槽 / 双槽多槽插入（Multislotting）、EO 感知多样性束搜索；
- ZB 路线：F2L → ZBLS（表内公式 + 计算兜底）→ ZBLL / LL skip；
- CFOP 路线：OLL / PLL，可选 COLL、OLLCP、1LLL、OLS（VLS / WV / SV / CLS）；
- CFOP 的 OLS 支持表外现场搜索与 LL-Skip Hunter，可能出现 OLS 后直接跳 LL；
- 双零依赖 WebAssembly IDA\* 加速内核（`ida-kernel.wasm` 与 `presearch-kernel.wasm`，支持透明 JS 回退）、24 朝向轨道感知宽层 / 中层末槽 IDA\* 与 4 步反向还原球直达搜索；
- 统一后十字执行动态规划（Execution DP）：联合优化 4 朝向转体、LL 公式变体与跨阶段同面抵消，在保持 HTM 的前提下显著改善 MCC 手感；
- 极限模式持续搜索，支持暂停 / 继续，并在 ZB 极限模式中尝试“表外 ZBLS + 更短 ZB 后缀”的总步数搜索；
- 自适应多核并行与 CPU 运行时保护：`SharedArrayBuffer` 零拷贝剪枝表共享、IndexedDB 本地持久化秒开、事件循环负载/后台标签页自动降频保护（支持 `?workers=N` 手动覆写）；
- 交互式工作台：HTM / MCC 双目标排序、**Pareto 散点图**（`HTM × MCC × 观察容易度`）、**个人解法复盘**（支持 `//` 备注拆分、宽容无空格输入、经构造验证的「可优化」标注与任意阶段分支求解）、**2D / 3D 阶段聚焦贴纸**、打乱与解法双向**撤回 / 反撤回**、等价手法展开、观察容易度评分、训练模式与导出 / 历史最佳。

> 搜索是**有预算的启发式搜索**，不是穷举 3×3 状态空间。找不到解表示“当前范围 / 预算内没找到”，不表示数学上无解；不同参数会得到不同结果，见[参数与结果差异](#参数与结果差异重要)。

## 快速开始

### 方式一：在线直接访问（免安装）

直接打开 GitHub Pages 托管地址：

```text
https://sjdjs-max.github.io/Cube-solver/
```

- 通过 `.github/workflows/pages.yml` 自动部署，长期免费可用；
- 内置 `coi-sw.js`（Cross-Origin Isolation Service Worker），在 HTTPS 下自动注入 `COOP` / `COEP` 响应头以开启 `SharedArrayBuffer` 多核共享（不支持时自动降级为非 SAB 模式）；
- 首次访问会加载本地公式表并初始化剪枝表（稍慢属正常现象），完成后自动写入浏览器 IndexedDB 缓存，后续刷新即可秒开。

### 方式二：本地运行（离线 & 最快冷启动）

#### 环境要求

- Node.js 18 或以上（项目只使用 Node 内置模块，**不需要 `npm install`**）。
- 可选：Chrome，仅用于运行浏览器界面测试。
- 本地公式表、cubing.js、three.js 均已在 `web/public` 与 `web/vendor` 内。

#### 启动

在项目根目录任选一种：

```powershell
npm start
# 或
node web/serve.mjs . 8787
```

然后打开：

```text
http://127.0.0.1:8787/web/
```

Windows 也可以双击 `启动求解器.bat`。

`web/serve.mjs` 会以项目根目录为静态站点根，并附带 `COOP` / `COEP` 响应头以开启 `SharedArrayBuffer` 多核零拷贝共享；普通求解与极限搜索在后台多 Worker 中运行（首次建表后自动写入 IndexedDB 缓存），点击“停止”可中止，已找到的候选会保留。可通过 URL 参数 `?workers=N` 手动指定并发线程数。

## 界面配置

### 搜索范围

- **求解底色**：白、黄、红、橙、绿、蓝，可多选。每个底色独立排行、独立保存候选。
- **转动集合**：面转 / 双层 / 中层。未勾选的记号不会出现在解法里；预解、标态、F2L、末层和公式变换都会检查。
- 动作集合表示“允许使用的范围”，实际解法可以只用其子集。

### 搜索设置

- **思考强度 1–5**：对应约 2 / 5 / 10 / 20 / 40 秒热搜索，另有节点、宏展开、末层评估预算；公式首次加载与建表另计。
- **目标**：
  | 目标 | 说明 |
  |---|---|
  | Cross | 只完成十字 |
  | Cross + 标态 | 十字 + 一组 ≤4 步的自由 pair 插入 |
  | XCross | 十字 + 一组 pair |
  | XCross + 标态 | XCross + 一组自由 pair |
  | XXCross | 十字 + 两组 pair |
  | XXCross + 标态 | XXCross + 一组自由 pair |
  | XXXCross / XXXXCross | 三组 / 四组 pair，热搜索资源默认与 XXCross 一致，可配置但最多 1.25 倍 |
  | F2L | 只到前两层完成 |
  | 完整复原 | 按整条解计分 |
- **候选数量**：每种底色最多显示 50 条。显示数量不改变内部搜索宽度，只限制列表。
- **求解模式**：
  - `自动`：自动比较 ZB / CFOP，优先 ZB；
  - `ZB`：F2L → ZBLS → ZBLL；
  - `CFOP`：F2L → OLL / PLL，可叠加扩展公式。

### 约束与预解

- **转体上限**：执行阶段允许的整层转体数量；观察转体不计 HTM，也不占这个上限。
- **预解段 HTM 上限**（F2L / 完整复原）：从打乱到预解结束的 HTM 上限，默认 12，范围 1–18。
- **总 HTM 上限**（F2L / 完整复原）：整条解的 HTM 上限；0 表示不限制总长度，但仍受搜索预算约束。
- **Cross 类目标**：Cross / XCross / XXCross / XXXC / XXXXC 及其“+标态”只显示一个**总 HTM 上限**，默认 12，范围 0–120。总上限同时约束根和标态插入；0 只取消长度限制，不取消计算预算。
- **预解**（目标为 F2L / 完整复原时）：
  | 选项 | 说明 |
  |---|---|
  | Cross | 只做十字后接 F2L |
  | Cross + 标态 | 十字 + 一组自由 pair |
  | XCross | 十字 + 一组 pair |
  | XCross + 标态 | XCross + 一组自由 pair |
  | XXCross | 十字 + 两组 pair |
  | XXCross + 标态 | XXCross + 一组自由 pair |
  | XXXCross / XXXXCross | 三组 / 四组 pair |
  | 自动比较（Cross / XC / XXC） | 默认项；自动比较 Cross、XCross、XXCross，以及 XC / XXC + 标态 |

  “标态”在本项目中指一组**不超过 4 步**、不破坏已完成部分的自由 pair 插入。它计入预解 / 总 HTM 上限。

- **预解转动限制**：在“预解高级选项”中可取消勾选“同全局”，单独收窄预解阶段的可用转动集合（F2L / 末层仍使用全局动作集合）。

### 结果区

- HTM / MCC、解法序号、前 / 后切换，以及打乱区与解法区的**撤回 / 反撤回**；
- 顶部操作排（`清空`、`训练`、`复盘`、`复制`、`导出`、`历史最佳`）：默认无解法时与左侧 `2D/3D · 聚焦 · 倍速` 同一水平线停靠，出现解法后自动上移至标题栏与 `解法底色` 左对齐；“训练”模式可遮罩公式点击逐段揭示；
- **Pareto 散点图（`散点图`）**：以交互式 SVG 展示候选的 `HTM × MCC × 观察容易度` 帕累托前沿，支持自动离群裁剪（`聚焦前沿` / `显示全部`）与顶部快捷锚点（`最短步` / `★ 均衡` / `最顺手`）；
- **个人解法复盘（`复盘`）**：支持直接粘贴纯公式或 csTimer 复盘注释，宽容解析大小写 `X/Y/Z`、`R2 / R'2 / R2'`、中文/全角引号、`Rw'` 与连续无空格输入；若含 `/`、`//`、`\`、`\\` 备注则优先按备注拆分阶段；仅对数学/构造实测存在更短合法走法的 Cross / F2L 标注`可优化 · 最短X步`；点击任意阶段的分支图标可保留用户输入前缀并仅对后续新步骤按当前界面参数分支求解；
- **2D / 3D 阶段聚焦（`聚焦`）**：开启后按当前播放阶段淡化无关块贴纸（支持全部六种底色），直观聚焦当前正在完成的 Cross / F2L / LL 块；
- **单步分支求解**：任意步骤均支持点击分支图标，保留该步之前的前缀继续探索其他路线；
- 观察行悬停提示展示**观察容易度评分**（0–100 分与 `易观察` / `中等` / `偏难` 标签）；
- 搜索进度条实时显示当前线程数与自适应保护状态（负载保护 / 后台节能）；
- 按底色分组，每组从 1 排名；候选行显示序号 / HTM / MCC / 方法 / 备注；
- 备注会根据实际局面标注：`LL skip`、`OLL skip`、`PLL skip`、`F2L skip`、`多组入槽`、`标态`、`OLS`、`ZBLS` 等；
- 同一物理方案只显示一条主条目，最多展开 3 种等价手法；切换等价手法会重新验证动作集合、转体上限和局面；
- 支持 2D / 3D 播放、单步前后、进度条阶段跳转、逐行复制、浅色 / 深色主题切换与反向语境语言切换（中文界面显示 `Language ▾ (CHS/ENG)`，英文界面显示 `语言 ▾ (中/英)`）。

## 求解器功能详解

### 目标与预解

搜索是“目标感知”的：预解（Cross / XC / XXC / XXXC / XXXXC）不是只找一个最短十字，而是把预解与后续 F2L 一起纳入排序。预解阶段会按照所选目标、动作集合、转体上限和 HTM 上限枚举/采样，然后把每个预解交给 F2L 束搜索。

- **Cross 类目标**：达到预解目标即停止，不再进入 F2L / 末层；带“标态”时额外执行并展示一组自由 pair。
- **F2L 目标**：预解后继续用 F2L 库、空槽 / 多槽公式、认可短触发和计算宏，直到四组 pair 完成。
- **完整复原**：候选到达方法边界后先评估末层，再做束筛选；排序按整条解计分。

### F2L

- 已验证的 F2L 库；
- 空槽 / 多槽插入；
- 现场计算的短触发宏（`genMacros`，带 pair 距离剪枝和节点预算）；
- 合法变体：`U` 调整入槽、`R U' R'` 的替代收尾、转体交换、宽层等价改写；
- 束搜索按整个 F2L 排序，不预测未来末层难度；完整复原时会把“当前稍长但让后续 pair / 末层更短”的节点保留在束中。

F2L 与预解都受动作集合、转体上限、预解 / 总 HTM 上限约束；候选最终仍需通过物理状态校验。

### ZB 路线

完整复原的 ZB 流程：

1. F2L 到三组 pair；
2. **ZBLS**：插入最后一组 pair，同时把顶层四棱定向；
3. **ZBLL / LL skip**：用一个末层公式完成，或在已经解完时直接跳过。

ZBLS 的处理：

- 先查项目内的 ZBLS 公式表（按槽位、AUF、顶层棱朝向等 key）；
- 当 `compute` 开启且最后一组 pair 距离 ≤4 步时，用 `genMacros`（迭代加深 DFS，pair 距离剪枝）现场枚举短插入；只有同时满足 `f2lDone && eoDone` 的插入才会作为 ZBLS 候选；
- 表内和短插入都没有时，`computeZbls` 兜底：F2L 库 / 计算插入 + 两条标准控棱公式（`F R U R' U' F'`、`F U R U' R' F'`）+ U 调整，最多两层，达到 EO 后接 ZBLL / LL skip。

因此 ZBLS **不是纯查表**，但也不是任意 ZBLS 算法的无限枚举：主路径是表优先 + 有限计算兜底。

#### 极限模式的表外 ZBLS 总步数搜索

极限 ZB 模式额外开启一个低优先级的总步数搜索（普通模式不运行）：

- 只在 `极限 + ZB + 完整复原` 时进入；
- 先得到表内 / `computeZbls` 的结果 `base`；
- 如果 `base` 已经 LL skip，或 ZBLS 后面的 ZBLL/AUF 部分短于 6 步，则不搜索；
- 否则以 `f2lDone && eoDone` 为目标，用 pair 距离 + 精确棱朝向距离做启发式，搜索表外 ZBLS；
- 每个命中点调用 `finishLL`，按 **ZBLS + 完整 ZB 后缀** 的总步数评分，只有优于 `base` 才返回；
- 预算：按强度限制状态数、单状态节点、会话总节点和深度（强度 3 默认 24 个状态 / 30 万节点每状态 / 480 万节点每会话 / 深度 12）；
- 这项深搜曾在随机样本中把 36 步降到 35 步。普通模式另有较小预算的末槽短搜，见“借空槽、连续 Keyhole 与伪末槽”。

### CFOP 路线

完整复原的 CFOP 流程：

1. F2L 到四组 pair；
2. OLL：顶层朝向；
3. PLL：顶层排列；
4. 可选扩展：COLL、OLLCP、1LLL、OLS（VLS / WV / SV / CLS）。

- **OLL / PLL** 使用项目内公式表；`OLL skip`、`PLL skip`、`LL skip` 会按实际局面标注；
- **COLL / OLLCP / 1LLL**：在勾选后参与候选；1LLL 表并非所有理论末层状态都有公式，找不到时回退 OLL / PLL；
- **OLS**：在最后一组 pair 处插入并完成顶层朝向。
  - 先查 VLS / WV / SV / CLS 表；
  - 勾选 OLS 且 `compute` 开启时，再用受限 IDA* 搜索“插入最后一组 pair + 末层朝向完成”的表外算法；
  - 找到的 OLS 会交给 `finishCFOP` 评估 PLL 或 LL skip，因此可能出现 OLS 后直接跳 LL；
  - 搜索有尝试次数、单状态节点、深度和缓存上限；强度 3 默认 24 次 / 6 万节点，强度 5 为 48 次 / 10 万节点；
  - 这是有预算的补充搜索，找不到只表示当前预算没覆盖。

### HTM 与 MCC

- **HTM**：本项目口径为面转、宽层、中层每次计 1，转体计 0，180° 转动也计 1。该口径不一定等同于其他工具的标准 HTM。
- **MCC**：使用项目内 `algSpeed` 计算的真实 MCC；不同手法可能在 HTM 相同的情况下 MCC 不同。
- **HTM 优先 / MCC 优先**：排序分别是 (HTM, MCC, 手法同分项) 与 (MCC, HTM)；同物理方案会优先选择 y 后 RU / LU、`r U(') r'` 等更顺手的写法，并重新计算实际 MCC。

### 候选、等价与去重

阶段交界可以合并或抵消同面转动。例如 `L' U L | L U2` 实际执行为 `L' U L2 | U2`。网页只给合并后留下的 `L2` 加下划线。完全抵消的两个动作会直接省略。HTM、MCC、复制与回放都使用实际执行串。保留的原分段用来验证十字、已解槽和标态，合并转动中间的检查点属于原分段。将指针移到阶段步数可查看该段的 MCC、估算换手和宽层动作数。

展开候选列表后，**按预解分组**可以比较同一预解的不同接法。**已保留解法**可以找回超出当前显示名额的方案与原手法。归档按打乱、底色和搜索配置区分，分别保留 HTM 与 MCC 表现好的方案，保存在当前浏览器中。

极限模式会为领先解尝试前后槽换握，并尝试调整收尾 `y` 转体与下一段 `U` 层动作的先后，按整条解法重算 MCC。新分支持续没有命中时，会降低它的搜索频率。

- 同一物理方案（相同阶段边界状态）只保留一条主条目；
- 不同观察转体、不同槽位记法、独立换手、末尾 AUF 等等价执行会折叠成“等价手法”，最多展开 3 种；
- 展开的等价手法会重新检查动作集合、转体上限和物理局面；
- 跨底色分别排行，不把不同底色的解混在一起比较。

### 在 XCross 和 XXCross 预解中借槽

普通与极限搜索都可以先做出差一次 D 层归位的十字，借槽插入后再对齐。单独求 XC / XXC 时，最后检查真实十字和槽位。求完整复原时，后续 F2L 和末层从这个真实局面继续搜索。在候选列表中选择 **Keyhole 预解** 可以查看这类路线和伪对插入。

默认打乱选白底、XXCross、普通强度 2，允许 `r`。在 `x' z'` 的握法下，有一条 11 HTM 的解法。预解末尾的 `R` 与插入开头的 `R` 合成了带下划线的 `R2`。悬停可查看原始分段。[逐步回放及完整解](docs/pseudo-xcross-0.3.3.md)

### 借空槽、连续 Keyhole 与伪末槽

普通求解会在已对齐的十字或 F2L 中间局面尝试借槽。只有部分角棱归位时，求解器会分别记录角和棱。它可以先用短插入归角，再拨 `D`、`D'` 或 `D2`，按错层后的角棱组合查表或现场搜索。借层可以保持到多组插入结束，最后一次归位计入 HTM。0.3.1 把连续插入逐次显示为 F2L，每行备注都是 `keyhole`。借层动作属于第一行，归位动作属于最后一行。每行都可以单独回放和复制。

从黄底、完整复原、ZB、Cross 预解开始，预解上限设为 2、转体上限设为 4，即可用以下局面复现。第一行也可以直接选择 F2L 目标。

| 打乱 | 自动搜索可找到的执行 | HTM |
|---|---|---:|
| `B2 D2 F2 D F2 B2 D' B2 D R D B D' B2 D2 B' U L2 D2 B'` | `D (R U' R' y') ×4 D'`，四次插入共用一次借层 | 14 |
| `U D U2 R2 B' R' B R' D'` | `D (R U R2 F R F') D'`，伪 ZBLS | 8 |
| `U D U2 R2 B' R' B R' D' R U R'` | `R U' R'` 先归角，再接上一行的伪 ZBLS | 11 |

在“已保留解法”里也能选到原来的四次右手插入。[查看四段 F2L 的实际回放](docs/keyhole-chain-0.3.1.png)

0.3.2 会在搜索找到的十字上检查三个 D 错层。每次插入先匹配角棱位置和朝向，短手法能形成新配对时才展开。借层插入一到两次后可以提前归位，已完成的真实组须全部保留且至少新增一组，再接常规 F2L、ZBLS 或 OLS。伪末槽会参考实际留下的末层和缓存的接法安排搜索顺序，最后按完整解的 HTM 或 MCC 排名。[21 HTM 的两段 Keyhole 实例](docs/keyhole-early-close-0.3.2.png)

上一版在固定随机打乱中验证了借空槽、先归角和表外末槽，并找到了普通模式漏掉的 22 HTM 案例。0.3.2 的同预算对照记录了新旧版完整解、前十手法和耗时。[0.3.1 完整复原验证](docs/full-solve-slot-audit.md) · [0.3.2 搜索对照](docs/keyhole-search-0.3.2.md)

CFOP 勾选 **OLS** 后也会尝试伪 OLS。生成器在还原真实 D 层后检查四槽和顶层朝向，再接 ZBLL、PLL 或跳过末层。普通模式为表外短搜分配少量时间，枚举至多 6 步的插入。极限模式保留游标，分批探索至多 8 步的插入，并继续已有的深搜。

离线 F2L 库的 2,904 条记录中，有 414 条带空槽条件。匹配时会检查所借槽位是否尚未完成，并在实际执行后复核已完成的组。候选与复制文本会指出借用的槽，例如 `BR`。

### 极限模式

设备资源允许时使用两个 Worker。多底色按颜色分工，单底色完整复原和 F2L 可按预解任务分片。独立页面可共享距离表，嵌入页面也支持消息通信。暂停会等待各分片确认。

持续搜索会尝试错位底十字后通过 Keyhole 入槽归位、最后两槽联合搜索、受限动作集中的一次内部转体，以及允许的宽层或中层 ZBLS / OLS。Keyhole 的 D 层归位计入 HTM，单独求 Cross 时仍须对齐。左手 `L F' L' F` 替代插入与原有右手插入均需验证其产生的实际局面。搜索详情会显示联合搜索命中数和预算淘汰的分支数。

极限模式是持续运行的连续搜索：

- 保留预解 DFS / 续解游标、束状态和 LL 缓存，暂停后从原位置继续；
- 支持普通 → 极限交接，避免重新从头搜索；
- 根队列满时可淘汰低收益分支，保留已找到的解。诊断会显示淘汰数，遇到记录上限或曾淘汰分支时会标明覆盖受限；
- ZB 极限模式会额外运行上面说的“表外 ZBLS 总步数搜索”；
- 长时间运行可能继续改善，但不保证达到全局最优。

## 参数与结果差异（重要）

**同一个打乱，换参数得到不同结果是正常的。** 这不是缓存错误，也不代表某一次“算错了”。本项目是有预算的启发式搜索，结果受以下因素影响：

1. **思考强度 / 时间预算**：强度 1–5 对应约 2/5/10/20/40 秒；同一打乱在强度 3 没找到，强度 5 可能找到；反过来，时间预算变化也可能改变保留的分支，得到另一条同 HTM 或不同 HTM 的解。
2. **机器速度与负载**：时间预算按实际运行时间计算；CPU 慢、后台任务多、浏览器 worker 被节流，都会让同一参数在不同机器上得到不同结果。
3. **冷启动 / 同会话复用**：同一页面、同一 worker 内可能复用之前的结果或缓存；刷新页面、换一个全新浏览器 profile 才是冷启动。极限模式暂停 / 继续也会保留原有进度。
4. **底色**：白底、黄底等是独立的搜索空间；白底找不到不等于黄底找不到。
5. **动作集合**：少勾一个 B / L / 宽层 / 中层，就可能让某些解不合法或直接找不到；放宽集合会引入新路径，但也可能改变束排序。
6. **转体上限**：执行转体上限越低，可用写法越少；观察转体不占该上限。
7. **预解 / 总 HTM 上限**：上限越低，搜索空间越小；0 只表示“不限制长度”，不表示“无限计算”。
8. **目标 / 预解选择**：Cross、XC、XXC、XXXC、XXXXC、F2L、完整复原是不同目标；带“标态”会增加自由 pair 插入，结果和纯 Cross / XC 不同。
9. **方法 / 扩展公式**：ZB、CFOP、自动比较会走不同末层；OLS、COLL、OLLCP、1LLL 会改变候选池和耗时。开启更多扩展通常能找到更多候选，但不保证每条都更短。
10. **HTM / MCC 优先**：两种排序会选不同主手法；HTM 更短不一定 MCC 更好。
11. **候选数量**：只影响显示 / 保留数量，不改变内部搜索宽度；不能靠把候选数量调大来“搜得更强”。
12. **极限模式的运行时长**：极限模式可以持续改善，也可以在暂停 / 继续后得到与短时间普通搜索不同的结果。

因此：

- 比较两个结果时，请保证**打乱、底色、动作集合、转体上限、预解、目标、方法、扩展、强度 / 时间、HTM 口径**一致；否则差异可能来自参数，而不是算法。
- `0` 上限不是无限预算；找不到解只表示当前范围 / 预算内没找到。
- 需要可重复对照时，使用测试脚本中的固定节点 / LL 预算或 `deterministic` 模式；普通网页搜索默认按时间预算，不承诺逐次完全一致。
- 同一物理方案可能以不同观察 / 转体 / 宽层写法出现；先用“等价手法”和方案去重判断，不要只看字符串是否相同。

## 验证与测试

安装依赖：无。所有测试直接运行：

```powershell
# 快速核心回归
npm test

# 阶段二功能、v0.5.0 升级（双 WASM 内核 / Execution DP / Multislotting / NISS / 前端三功能）与经典案例候选保留
npm run test:next
npm run test:slots
npm run test:presolve-keyhole
npm run test:cpu
npm run test:boundary
npm run test:wide
npm run test:v05
npm run test:retention

# 加上 8 组固定 WCA 打乱的同预算对照，每例在独立进程中运行
npm run test:retention -- --timed

# 36 案双目标独立盲测基准（HTM 优先 + MCC 优先，支持 --quick / --compare）
npm run bench:blind -- --quick

# 复现借槽技巧的完整复原抽样，各用 16 组固定打乱
npm run audit:full-slots
npm run audit:full-slots -- --xxcross

# 或逐项运行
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

`npm test` 只跑一组不依赖浏览器的核心回归；完整测试清单以 `tools/` 下脚本为准。

浏览器界面测试需要 Chrome，脚本目前按 Windows 默认路径查找 Chrome：

```powershell
node tools/test-target-search-browser.mjs
node tools/test-continuous-browser.mjs
node tools/test-ui-improvements-browser.mjs
node tools/test-known-best-browser.mjs white-f2l-14
```

这些脚本会启动本地静态服务器、用无头 Chrome 打开页面，并验证布局、暂停 / 继续、语言切换、候选导航等。若 Chrome 不在默认路径，需要先修改脚本里的路径或设置环境变量。浏览器测试脚本使用 Node 的全局 `WebSocket`，建议 Node 22+；求解器本身 Node 18+ 即可。

测试脚本可能按设计重写 `docs/` 下的回归 / 验证 JSON 或截图；这些是验证产物，不是运行时依赖。

## 数据与重建

运行时只需要：

- `web/public/data.json`：F2L / ZBLL / ZBLS / OLL / PLL 等编译后的公式数据；
- `web/public/cfop.json`：CFOP 扩展公式；
- `web/public/wca.json`、`web/public/wca-cubing.json`：离线 WCA 打乱池；
- `web/vendor/`：cubing.js、three.js、algSpeed。

`data/` 下保存公式源 / 中间表 / 回归案例：

- `data/*.json`：F2L、ZBLS、ZBLL 源与已知最好结果、回归案例；
- `data/tables/`：ZBLL / ZBLS 中间表，`audit-zbls-samples` 等审计脚本会读取；
- `resorce/` 是原始第三方公式资料（docx / xlsx / SCDB 等），仅重建 CFOP 表时需要；普通运行使用已生成的 `web/public/cfop.json`。

重建顺序（需要对应的 `data/` / `resorce/` 原始资料；WASM 内核可独立零依赖重建）：

```powershell
node tools/build-wasm.mjs          # 或 npm run build:wasm，生成 src/wasm/*.wasm
node tools/build-tables.mjs
node tools/build-demo-data.mjs
node tools/build-cfop-tables.mjs
```

普通运行和测试使用已经生成的 `web/public/data.json`、`cfop.json` 与 `src/wasm/*.wasm`，不依赖上述原始路径。

## 项目结构

```text
.
├─ index.html           GitHub Pages 根入口（重定向至 ./web/）
├─ coi-sw.js            HTTPS 下的 COOP/COEP Service Worker（开启 SharedArrayBuffer）
├─ .github/workflows/   GitHub Pages 自动部署工作流（pages.yml）
├─ web/                 网页入口、worker、2D/3D 展示、Pareto/复盘/聚焦模块、运行时公式与 vendor
│  ├─ index.html
│  ├─ app.mjs
│  ├─ solver-worker.mjs
│  ├─ public/           data.json / cfop.json / WCA 池
│  └─ vendor/           cubing / three / algSpeed
├─ src/                 魔方模型、求解内核、Execution DP、NISS、Endgame Service、目标/连续搜索
│  └─ wasm/             零依赖 WebAssembly IDA* 内核（ida-kernel.wasm / presearch-kernel.wasm）
├─ tools/               测试、WASM/数据构建、审计、基准与诊断脚本
├─ data/                公式源、中间表、回归样本
├─ docs/                实施报告、历史记录与验证说明
├─ README.md
├─ LICENSE
├─ THIRD_PARTY_NOTICES.md
├─ package.json
└─ 启动求解器.bat
```

## 已知限制

- 搜索有节点、候选、宏展开、末层评估和时间预算；受限动作集、较低步数或转体上限可能导致找不到解，找不到不代表数学上无解。
- 极限模式保留进度并持续尝试，但仍受宏范围、内存记录上限和公式表覆盖限制，不能保证全局最优。
- ZBLS / OLS 的现场搜索都是有限预算的补充搜索；找不到只表示当前预算没覆盖。
- 末槽现场短搜既支持面转，也内置了 24 朝向轨道感知（Orbit-Aware）宽层 / 中层末槽 IDA\* 与 4 步反向还原球直达搜索；但仍属于有预算的启发式补充搜索，不保证覆盖全部理论短解。
- 人体手法用启发式评分近似；HTM 最优不等于 MCC 最优。
- 1LLL 表并非所有理论末层状态都有公式，找不到时回退 OLL / PLL。
- ZBLL 的 COLL 组号按本地 explorer 的 case 排列分组，并非另行校对的通用 COLL 命名。
- 网页默认按时间预算搜索，因此同一参数在不同机器、不同冷/热启动下可能得到不同结果；可重复对照请使用测试脚本的固定预算。

## 许可证与第三方

本项目包含第三方组件，**按 GPL-3.0 发布**（主要因为 `web/vendor/cubing` 中的 cubing.js 及其依赖）。完整文本见 [LICENSE](LICENSE)，第三方组件与数据来源见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

- `web/vendor/cubing/`：cubing.js（GPL-3.0，含 min2phase 等组件，具体以 vendor 内声明为准）；
- `web/vendor/three/`：three.js（MIT）；
- `web/vendor/algSpeed.js`：trangium algSpeed（MIT）；
- 公式数据来自项目内 `data/` 与第三方公式表 / 复原数据；公开发布或再分发前请确认各来源条款。

如果你希望改用其他许可证，需要先确认 vendored cubing.js 的许可证兼容性，并保留相应的版权与许可声明。
