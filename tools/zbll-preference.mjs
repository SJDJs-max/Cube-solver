import { normalizeAlg } from './mcc.mjs';

// Explorer groups the same formula with different final AUFs into one row.
// Normalize source notation first so, for example, F2 and F2' match.
export function formulaGroupKey(alg) {
  const out = [];
  for (const t of normalizeAlg(alg).split(/\s+/).filter(Boolean)) {
    const prev = out[out.length - 1];
    if (prev && prev[0] === t[0]) {
      const power = x => x.endsWith("'") ? 3 : x.endsWith('2') ? 2 : 1;
      const n = (power(prev) + power(t)) % 4;
      out.pop();
      if (n) out.push(t[0] + (n === 2 ? '2' : n === 3 ? "'" : ''));
    } else out.push(t);
  }
  if (out.length && /^U(?:2|')?$/.test(out[out.length - 1])) out.pop();
  return out.join(' ');
}

export function rankZbllAlgorithms(list) {
  const groups = new Map();
  for (const [i, item] of list.entries()) {
    const key = formulaGroupKey(item.alg);
    if (!groups.has(key)) groups.set(key, { key, groupRank: groups.size + 1, members: [], tags: new Map() });
    const group = groups.get(key), member = { ...item, rank: i + 1 };
    group.members.push(member);
    for (const tag of item.tags) {
      const old = group.tags.get(tag.name);
      if (!old || (tag.votes || 0) > (old.votes || 0) || (tag.name === 'Juju' && tag.rank === 1)) group.tags.set(tag.name, tag);
    }
  }
  const ordered = [...groups.values()];
  const juju = ordered.slice(0, 3).find(g => g.tags.get('Juju')?.rank === 1);
  for (const group of ordered) {
    group.tagCount = group.tags.size;
    group.votes = [...group.tags.values()].reduce((sum, tag) => sum + (tag.votes || 0), 0);
  }
  const preferred = juju || ordered.slice().sort((a, b) => b.tagCount - a.tagCount || b.votes - a.votes || a.groupRank - b.groupRank)[0];
  const ranked = ordered.slice().sort((a, b) => a === b ? 0 : a === preferred ? -1 : b === preferred ? 1 : b.tagCount - a.tagCount || b.votes - a.votes || a.groupRank - b.groupRank);
  return ranked.flatMap((group, preference) => group.members.slice().sort((a, b) => {
    const aJuju = a.tags.some(t => t.name === 'Juju' && t.rank === 1);
    const bJuju = b.tags.some(t => t.name === 'Juju' && t.rank === 1);
    return (group === juju ? Number(bJuju) - Number(aJuju) : 0) || a.rank - b.rank;
  }).map((a, memberOrder) => ({ ...a, preference, memberOrder, groupRank: group.groupRank, tagCount: group.tagCount, votes: group.votes,
    jujuRank: group.tags.get('Juju')?.rank ?? null, selectionRule: group === juju ? 'juju' : 'annotations' })));
}
