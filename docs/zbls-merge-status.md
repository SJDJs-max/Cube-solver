# ZBLS 公式整合 · 最终状态

日期：2026-11-02

## 数据源

| 槽位 | 基准（用户 docx，严格一格一公式） | 追加（Masahiro 表） |
|---|---|---|
| FR | `ZBLS-FR-V2.docx`（302 格） | `ZBLS for FR - Masahiro.docx` |
| FL | `ZBLS-FL.docx`（302 格） | `ZBLS for FL - Masahiro.docx` |

## case 定义

```
pair（第四组角块: 位置+朝向，第四组棱块: 位置+朝向）
+ 含顶面颜色的四个棱块：各自 (当前位置, 顶面色是否朝上)，四者排序后取集合
```

- 四个棱块的**排列不影响 case**（已用 `U F' U' L' U' L F` 与 `[U2] R' F R F' R U2 R'` 验证为同一 case）
- 基准 302 格 ↔ 302 个不同 key，一一对应

## 合并结果

| 槽位 | case | 基准公式 | Masahiro 并入 | 合计 | 匹配率 |
|---|---|---|---|---|---|
| FR | 302 | 302 | 827 / 848 | 1129 | 97.5% |
| FL | 302 | 302 | 640 / 668 | 942 | 95.8% |

（上表为修正前数字；修正后以最终跑批为准）

## 存储格式

```json
{
  "slot": "FR",
  "key": "0:4|0:4|1:1,2:1,3:0,8:0",
  "algs": [
    { "auf": "",    "alg": "R' F R F'",       "htm": 4, "mcc": 5.3, "rot": 0, "source": "user" },
    { "auf": "y'",  "alg": "S' R' U' R S",    "htm": 5, "mcc": 8.2, "rot": 1, "source": "masahiro" }
  ]
}
```

- `auf` = 执行前的调整，可为 `""` / `"U"` / `"U2"` / `"U'"` / `"y"` / `"y'"` / 组合（如 `"y' U2"`）
- `alg` 不含 AUF 与转体
- 排序：转体数 → MCC → HTM

## 计数口径

- **面转 / 双层 / 中层各记 1 步；转体不计步**

## 未完成 / 待办

1. 用户修正的 10 条公式尚未重新并入（见下）
2. `y'` 开头公式的归属：按最新要求**归 FR 槽位、转体写入 `auf`**
3. 解析层需增加：`X` 与 `X'` 相邻（如 `R R'`）判为解析错误并丢弃

## 用户修正表

| 原 | 改为 |
|---|---|
| `d' F R U R' F'` | `y U' F R U R' F'` |
| `F U' F' U2 R U' R'` | `F' U' F U2 R U' R'` |
| `U F' U2 L U L' U' L' U2 L F` | `U F' U2 L' U L U' L' U2 L F` |
| `F U' R U' B U' B U R' U' F'` | `F U' R U' B U' B' U R' U' F'` |
| `U' R' F' r U' r F2 R U' r' F' r` | `U' R' F' r U' r' F2 R U' r' F' r` |
| `F U R U R' F' U' F U R U2 F'` | `F U R U R' F' U' F U R U2 R' F'` |
| `r' F r F U R U' R' U'` | `U r' F r F U R R' U' R' U' F'` |
| `U' R' F' R U' r' U' M' U' R` | 作废 |
| `U r' F' R r' U r U' R' F r` | 作废 |
| `U' r' F r F U R R' U' R' U F'` | 作废（解析产生的假公式） |

`R' D' R U' R' r U r' D R2 U R'` 保留（即 case `[U2] r U' r' U r R' U2 R U r`）
