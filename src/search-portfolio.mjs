// A small permission-subset portfolio. These are alternative search orders,
// not extra requirements on the solution and not all 2^N combinations.
export function representativeMoveSubsets(faces) {
  const all=new Set(faces??'URFDLBrufdlbMES'),out=[],seen=new Set([[...all].sort().join('')]);
  for(const letters of ['URFDLB','URFDLBr','URFDLBl']) {
    const subset=new Set([...letters].filter(f=>all.has(f))),key=[...subset].sort().join('');
    if(subset.size<2||seen.has(key))continue;
    seen.add(key);out.push(subset);
  }
  return out.slice(0,2);
}
