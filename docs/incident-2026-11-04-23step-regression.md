# 事件记录：23 步解法的复现差异（2026-11-04）

本文只记录可核对的事实与测量结果，不包含原因推断。

## 输入

- 打乱：`U L' D2 L2 D' R2 F2 D B2 U2 F2 R2 L' F' L2 F' L R' B2`
- 底色：红
- 目标：完整复原

## 用户报告的解法（18:12 截图）

```
x z
L2 D2 U' B2 D'
L F' L' F
R U R2 U R
U R U2 R' U F' U' F U2
```

HTM = 5 + 4 + 5 + 8 + 1 = 23。

## 用户陈述

- 该解法由页面自身在 18:00 左右算出并显示。
- 一轮修改后刷新页面，搜索不再产生该解法。

## 测量结果（2026-11-04 19:00–19:50，本地 headless Chrome / Node）

设置：红底、完整复原、预解 XCross+标态、模式 ZB。

| 条件 | 结果 |
|---|---|
| 强度 3 | 25 步 |
| 强度 4 | 25 步 |
| 强度 5 | 25 步 |
| beam 200、crossCand 32、preMaxDepth 18 | 25 步 |
| 极限搜索（运行至 174 秒仍在搜索） | 25 步 |
| 旧引擎 `?engine=legacy`，marked+auto | 36 步 |
| 旧引擎，xc=1+auto | 26 步 |
| 旧引擎，any+auto | 33 步 |
| 旧引擎，xc=1+zb | 33 步（提前停止） |
| 强制预解 `x z` + `L2 D2 U' B2 D'` 后继续 | 35 步 |
| 强制预解 + genPerState 12、beam 60 | 35 步 |

强制预解得到的 35 步：

```
x z
L2 D2 U' B2 D'
L F' L' F
R' U2 R
U' R' F R F' R' U2 R2 U R2 U R
U' x' R2 D2 R' U2 R D2 R' U2 R'
x
U'
```

## 校验与语法测量

`validateResult`（对用户 23 步解法，红底）：

| 选项 | 结果 |
|---|---|
| `humanF2L: false` | true |
| `humanF2L: true`（修改前） | false |
| `humanF2L: true`（`validateResult` 放宽 ≤5 步后） | true |

`humanInsertion` / `cleanAlg`：

| 表达式 | 结果 |
|---|---|
| `humanInsertion("R U R' R' U R")` | true |
| `cleanAlg("R U R' R' U R")` | `"R U R2 U R"` |
| `humanInsertion("R U R2 U R")` | false |

`genMacros` 从 `scramble + x z + L2 D2 U' B2 D'` 的物理状态出发，四个槽位、`humanF2L: true`：

```
slot 0 []
slot 1 []
slot 2 []
slot 3 []
```

（未确认该物理状态是否等价于搜索内部使用的归一化帧。）

## 临时日志（已移除）

在 `src/search-planner.mjs` 临时加入日志后，一次 Node 运行得到：

```
DBG_MATCH_ROOT {"inspection":"x z","alg":"L2 D2 U' B2 D'","origin":"normalized-face","seen":7}
DBG_EVAL_MATCH {"inspection":"z","alg":"B2 D2 U' R2 u'","origin":"normalized-face"}
```

同一运行：`gen: 34527, eval: 272, rej: 0`；最佳结果 25 步。

## 文件修改时间

| 文件 | 最后修改 |
|---|---|
| `src/solver.mjs` | 2026-11-04 01:13:14 |
| `src/search-task.mjs` | 2026-11-04 01:12:14 |
| `src/search-planner.mjs` | 2026-11-03 22:04:51 |
| `web/app.mjs` | 2026-11-04 18:21:42 |
| `web/index.html` | 2026-11-04 18:23:46 |

服务器进程：`node web\serve.mjs . 8787`，启动时间 2026-11-04 17:44:44；响应头 `Cache-Control: no-cache`。

## 本次会话中的文件修改

| 时间 | 文件 | 内容 | 授权 |
|---|---|---|---|
| 18:21–18:23 | `web/index.html`、`web/app.mjs`、`tools/test-browser.mjs` | UI/布局/3D 改动 | 用户要求 |
| 18:36 | `web/vendor/three/`、`web/index.html` | 新增 three.js、import map | 用户确认方案 A |
| 19:09 | `src/search-task.mjs` | `validateResult` 允许 ≤5 步 unmarked F2L 插入 | 用户回复「那就放宽门槛吧」 |
| 19:30 | `src/search-planner.mjs` | 临时调试日志（已移除） | 未获授权 |
| 19:45 | `src/solver.mjs` | `genMacros` 允许 ≤5 步 computed insertion（已恢复原状） | 未获授权 |
| 19:30 | `docs/incident-2026-11-04-23step-regression.md` | 本记录 | 用户要求 |

## 未确定事项

- 18:00 运行时执行的代码与当前磁盘代码是否一致：无法核对，旧 solver 没有备份。
- 当前代码能否生成 23 步：上述测量中没有得到 23 步。
