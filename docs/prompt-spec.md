# 求解器改造 · 提示词汇总

> 用途：直接交给编码代理执行。包含「意见」6 条与「已完成成果」5 项。
> 路径均为当前工作区 `D:\dsh_workspace\cube`。

---

## 一、意见（需求）

### 1. 统一评价指标

- 只保留 **HTM** 与 **MCC** 两个步数/流畅度指标。
- 去掉其它重复或近似的指标（如 STM、ETM、TPS 等），UI 与日志统一用这两个。

### 2. 转体次数约束

- **同一个步骤内不得出现两次转体**（一个 stage 最多一次 `y`/`x`/`z`）。
- 生成或拼接公式时若出现连续两个转体，必须合并或拆到不同步骤。

### 3. 右侧 UI 调整

- 右侧面板**整体紧缩**（减小内边距、行距、字号）。
- **魔方缩略图放到最上面**，其余控件依次下排。

### 4. 顶部解法去重

2026-11-04 补充：允许完整起始转体覆盖，但不能用不同起始观察、显示槽位或换手的等价写法凑候选数量。默认打乱 `U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'` 的白底 F2L 出现前十余条都是同一 14 步思路，须按阶段实际物理状态合并，只保留最好代表。已知最好结果及动作串应持久保存，并共同验收白底 8 步 XXC、22 步完整复原、14 步 F2L 和另一打乱的红底 23 步。

- 现状：top N 里会出现**雷同解法**——只差一两步，属于同一思路的等效写法。
- 要求：做**语义等价去重**，不能只比字符串。
  - 判定思路：把解法按阶段对齐后，比较每一步的等效性（同一转动不同写法、AUF 位置不同、转体位置不同），或直接比较**每个阶段的终态**；终态相同且阶段步数差 ≤ 1 的，视为重复，只留最优的一条。

### 5. 新增「XC + 一组标态」选项

- 新增一个选项：**XC + 一组标态**。
- **标态定义：≤ 4 步即可完成的 pair（可包含转体）**。
- 语义：先做 xcross，然后确保下一组 pair 处于标态，再继续后面的求解。

### 6. 求解模式：CFOP / ZB 可选

不再强制 ZB，改为**模式选择**，ZB 作为"较优先"选项而非唯一选项。

| 模式 | 内容 |
|---|---|
| **ZB** | F2L（3 组）→ ZBLS → ZBLL |
| **CFOP** | F2L（4 组）→ OLL → PLL |

CFOP 模式下的**扩展模块**（可勾选）：

- **COLL**
- **VLS**（实际包含 **WV、SV、CLS、VLS**）
- **OLLCP**
- **1LLL**

其它要求：

- ZB 不强制：**少量情况下 OLL、PLL 可能更优**（例如 PLL 跳步、或改用 WV 更省），求解器应能比较并选择。
- 展示 top 10 解法时，**每条加备注**，标明用到的技术，如 `zb` / `cfop` / `wv` / `coll` / `ollcp` / `1lll` / `pll skip`。

---

## 二、已完成成果（可直接使用）

### 1. 双向 ZBLS（已合并）

- `data/zbls-fr-merged.json` — FR 槽位，**303 个 case / 1076 条公式**
- `data/zbls-fl-merged.json` — FL 槽位，**302 个 case / 854 条公式**

结构（每条公式）：

```json
{ "auf": "y'", "alg": "R' U2 R U R' U' R", "htm": 7, "mcc": 10.4, "rot": 0,
  "source": "masahiro", "convertedFrom": "y' R' U2 R U R' U' R" }
```

- `auf` = 执行前调整（`U/U2/U'/y/y'` 或组合），`alg` 不含 AUF 与转体
- case key = 第四组 pair（角/棱 位置+朝向）+ **四个含顶面颜色棱块的 (位置, 色相) 排序集合**

### 2. F2L + 空槽（已构建）

- `data/f2l.json` — **672 个 case**（42 页 × 16 格），四槽位各 **168**
- `data/f2l-empty-slot.json` — **96 个空槽 case**（标注了 `(XX empty)`）

结构（每个 case）：

```json
{ "pageNo": 1, "row": 1, "col": 1, "slot": "FR",
  "targetPair": { "corner": "DFR", "edge": "FR" },
  "emptySlots": [], "isEmptySlotAlg": false, "pairAlreadySolved": false,
  "algs": [ { "preAuf": "", "alg": "R' F R F'", "full": "R' F R F'", "htm": 4, "affectedSlots": ["FR"] } ] }
```

- **要求：有空槽可用时，优先使用空槽解法**（`isEmptySlotAlg: true` 的 case 在对应槽位已空时优先）。

### 3. LL 公式集（已抓取）

- 路径：`D:\dsh_workspace\cube\resorce\scdb`
- 内容：**OLL、PLL、COLL、OLLCP** 等
- 备注：**若对某个公式集的用法/字段不了解，可直接提问确认**，不要猜。

### 4. ZBLL（已构建）

- 路径：`D:\dsh_workspace\cube\resorce\zbll`

### 5. 实战复盘数据（已抓取）

- `D:\dsh_workspace\cube\resorce\reco_3x3_reconstructions.json`
- 规模：**1 万+** 条 3x3 复盘，可用于评测、对照与调参。

---

## 三、验收标准

1. UI 只显示 **HTM / MCC**；右侧面板紧缩、缩略图置顶。
2. 任一解法中，**同一 stage 不出现两次转体**。
3. top 10 中**无等效重复解法**。
4. 提供「XC + 一组标态（≤4 步 pair，可含转体）」选项，且勾选后真实生效。
5. 提供 **ZB / CFOP** 模式切换；CFOP 下可勾选 COLL / VLS(WV,SV,CLS) / OLLCP / 1LLL。
6. top 10 每条带技术备注（`zb` / `cfop` / `wv` / `coll` / `ollcp` / `1lll` / `pll skip`）。
7. 空槽解法在空槽可用时被优先采用。
