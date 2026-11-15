// Capacity limits describe retained search records, not a promised RSS value.
const TIMES = [2000, 5000, 10000, 20000, 40000];
const BEAMS = [8, 14, 20, 30, 56];
export function searchProfile(effort = 3) {
  const level = Math.max(1, Math.min(5, Math.trunc(Number(effort) || 3)));
  const high = level === 5;
  return { effort: level, budgetMs: TIMES[level - 1], beam: BEAMS[level - 1],
    preSearchNodes: high ? 30000000 : 20000000,
    maxRootEvaluations: high ? 288 : 192, maxMacroNodes: high ? 9000 : 6000,
    maxLlEvaluations: high ? 900 : 600, pendingRootCapacity: high ? 768 : 512,
    resultPoolCapacity: high ? 96 : 64, tailCandidateCapacity: high ? 48 : 32,
    macroPerState: high ? 8 : 6, genPerState: high ? 6 : 4, markedVariants: high ? 6 : 4,
    olsSearchLimit: high ? 48 : [8, 16, 24, 32][level - 1],
    olsNodeBudget: high ? 100000 : [40000, 50000, 60000, 80000][level - 1],
    continuousRootCapacity: high ? 1536 : 1024, continuousActiveRoots: high ? 12 : 8,
    continuousClosedCapacity: high ? 75000 : 50000,
    continuousLabelCapacity: high ? 18000 : 12000,
    continuousTotalLabelCapacity: high ? 112500 : 75000,
    llCacheCapacity: high ? 6144 : 4096,
    zbTotalSearchLimit: high ? 48 : [12, 18, 24, 32][level - 1],
    zbTotalNodeBudget: high ? 600000 : [200000, 250000, 300000, 400000][level - 1],
    zbTotalNodeLimit: high ? 9600000 : [2400000, 3200000, 4800000, 6400000][level - 1],
    zbTotalMaxDepth: 12,
    zbTotalSuffixThreshold: 6,
  };
}
