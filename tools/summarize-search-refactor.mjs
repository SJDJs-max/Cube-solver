import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const read=p=>JSON.parse(fs.readFileSync(p));
const before=read('docs/search-refactor-random-before-2026-11-05.json');
const after=read('docs/search-refactor-random-after-2026-11-05.json');
assert.equal(before.rows.length,12);assert.equal(after.rows.length,12);
assert(after.rows.every(r=>r.sourceSha256===after.sourceSha256));
const rows=before.rows.map((b,i)=>{const a=after.rows[i];assert.equal(a.id,b.id);return{...a,beforeHtm:b.htm,beforeMcc:b.mcc,delta:a.htm-b.htm};});
const improved=rows.filter(r=>r.delta<0).length,worse=rows.filter(r=>r.delta>0).length;
const mccRegressions=rows.filter(r=>r.delta===0&&r.mcc>r.beforeMcc);
const continuous=read('docs/continuous-full-strength5.json'),first=continuous.checkpoints[0],last=continuous.checkpoints.at(-1),d=continuous.diagnostics;
const sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=['src/solver.mjs','src/search-planner.mjs','src/search-session.mjs','src/continuous-search.mjs','src/search-profiles.mjs','web/solver-worker.mjs','web/app.mjs'];
const summary={date:'2026-11-05',backup:after.backup,sourceSha256:after.sourceSha256,sourceHashes:Object.fromEntries(files.map(p=>[p,sha(p)])),
  improved,equal:12-improved-worse,worse,mccRegressions:mccRegressions.map(r=>r.id),rows,
  continuous:{initialWallMs:first.wallMs,lastWallMs:last.wallMs,initialHtm:first.htm,finalHtm:d.bestHtm,initialMcc:first.mcc,finalMcc:d.bestMcc,
    finalNodes:d.nodes,computedMoves:d.computedNodes,distinctPhysicalStates:d.uniqueMacroStates,LL:d.llEvaluations,rootContexts:d.retainedRootContexts,
    retainedLlEntries:d.retainedLlEntries,liveBeamCursors:d.liveBeamCursors,peakRssMiB:continuous.peakRssMiB}};
fs.writeFileSync('docs/search-refactor-validation-summary-2026-11-05.json',JSON.stringify(summary,null,2)+'\n');
const table=rows.map(r=>`| ${r.id}（池 ${r.poolIndex}） | ${r.color} / ${r.target} / ${r.mode} | ${r.beforeHtm} → ${r.htm} | ${r.beforeMcc} → ${r.mcc} |`).join('\n');
const text=`# 2026-11-05 搜索续接与范围扩展日志

## 备份与范围

按用户认可的五点方案实施，先备份、再改代码。备份：${after.backup}

1307 个文件、133,495,557 字节，逐文件比较一致；SHA-256 清单位于备份目录旁。保留旧份用于既有诊断和本轮固定对照，未删除被引用的快照。没有改公式库或 UI 外观。

## 实现

1. 普通模式保留原有深度/槽位排序。续接首次得到 8 次 LL 评估，暂停在真实 next() 位置；剩余额度按已有完整解的潜力与轮换机会追加，后续单片逐步扩大至 32。缓存命中不是搜索完成；实际展开、调度尝试和缓存回放分开计数。普通候选队列移出的根仍保留在交接记录中。
2. F2L/全解的普通预解使用保留栈的固定深度游标。普通与极限共享底层游标，由 search-session.mjs 接管未完成预解、续接、根记录和精确 LL 缓存；同配置普通 worker 保留，修改打乱、取消、错误或配置变化清理旧状态。单独 Cross 保留原有搜索和证明路径。
3. 极限模式另加允许经过较早预解完成状态的长预解通道，继续库中的空槽/多槽及不同槽序。分支优先级随着已获得的片数降低，保留 FIFO 公平机会。前沿和标签有上限；同时存活的 beam 游标也有单独上限，避免只限制标签而遗漏 beam 内存。
4. 精确 LL 缓存包含执行状态及完整阶段/动作前缀，保留 MCC 上下文；缓存为有限样本，不能用于证明穷尽。强度 5 最多 6144 条，其余 4096 条。显示去重继续独立使用方案物理等价键，一个代表加最多两种展开手法。
5. 局部计算从重复三轮 IDA* 改为可恢复的认可语法枚举：setup、单/双 trigger、中间及结尾 U、认可交换子和宽层 trigger。每片只推进新元组，宏长受剩余 HTM 上界限制；逐段检查十字、已完成 pair 和终点。新物理状态计数归一化四个 yaw 并有容量/饱和标志，计算动作数与最终合法宏尝试分别报告。

普通和极限仍使用不同的调度策略：前者保持经过回归保护的快速采样顺序，后者推进保存的工作和更宽的宏范围。此次没有把任意内部执行转体枚举、磁盘前沿或全局最优证明宣称为已完成。

## 经典案例与约束验收

强度 5 冷启动与 40 秒计时模式均验证：白底 F2L **14**、XXC **8**、完整求解 **22**（含 LL skip）、红底标态全解 **23** HTM。已知最好动作串保存在 solver-best-known-results.json，搜索前不注入证据解。

原两例分配退步（池 21 / 25）：在相同 **200 万预解节点、600 次 LL** 内均为 **29** HTM；改动前为 32 / 31，更早的基线为 29 / 30。新增 solver-budget-regressions.json 保存动作串及不可放宽的 29 步上界，test-budget-regressions.mjs 独立进程验证。

通过 test-search-resumption、test-continuous-search、test-target-contract、test-target-aware、test-solution-equivalence、test-constraints、test-worker 与 test-continuous-browser。覆盖固定深度游标与旧内核相同次序/节点、局部语法分片一致、实际游标交接、暂停稳定/恢复、多底色、输入取消、受限动作与零转体、完整解不得用局部 F2L 最短代替目标、等价展开最多三种。白底 22 步另通过 test-known-best-browser 的强度 3 首次打开和刷新后冷启动测试。

## 冻结随机对照

先冻结 12 条此前未用于调参的离线 WCA 池样本，种子 20261105；这是随机选取的既有打乱，不是新生成的均匀随机状态。含六底色、F2L/全解、ZB/CFOP/自动、默认动作集/全动作及零转体。两侧均为独立新进程、无 seed、原生 MCC、强度 5、3000 万预解节点、900 次 LL、确定性工作预算，显示 10 组。

HTM：**${improved} 条改善、${12-improved-worse} 条持平、${worse} 条退步**。同 HTM 时 MCC 有 ${mccRegressions.length} 条回退，不能据此声称全部评分改善。

| 样本 | 配置 | HTM 前 → 后 | MCC 前 → 后 |
|---|---|---:|---:|
${table}

每个返回候选及展开项均重新执行物理校验，主列表方案键唯一，展开最多两种附加手法。逐项动作串、诊断、内存及耗时保存在 search-refactor-before/after-random-N-2026-11-05.json，汇总和源码哈希见 search-refactor-validation-summary-2026-11-05.json。测试期间存在并行任务，耗时仅作观测，不用于宣称速度提升；固定工作预算的解质对照可重放。

## 极限长时检查与限制

默认白底全解，总墙钟约 120 秒，**包含一次普通初搜**。首个检查点 ${Math.round(first.wallMs/1000)} 秒为 ${first.htm} HTM / MCC ${first.mcc}；末次 ${Math.round(last.wallMs/1000)} 秒为 ${d.bestHtm} HTM / MCC ${d.bestMcc}。累计 ${d.llEvaluations} 次真实 LL、${d.computedNodes} 次计算宏动作、${d.uniqueMacroStates} 个归一化新物理状态；保留 ${d.retainedRootContexts} 个根上下文，进程峰值 RSS ${continuous.peakRssMiB} MiB。详细时间序列见 continuous-full-strength5.json。

这次 **没有突破 22 步**。根上下文达到容量时，根发现会背压等待，不能把宏工作增长说成所有搜索通道都持续增长。旧快照保存的极限历史测量峰值约 552 MiB，本次进程占用仍更高；游标/标签/缓存条数上限不是固定 RSS 承诺。即使有更多合法新状态，也不保证刷新 HTM；同 HTM 的 MCC 还会受候选分配影响。表和宏语法都有限，记忆满时报告停止，仍未证明全局最优。其他历史退步任务的系统分类仍待继续，不能用这 12 条推断任意打乱均无回退。
`;
fs.writeFileSync('docs/search-refactor-2026-11-05.md',text+'\n');
console.log(JSON.stringify({improved,equal:12-improved-worse,worse,mccRegressions:mccRegressions.length,continuous:summary.continuous}));
