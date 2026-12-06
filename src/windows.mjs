export function ringWindows(bits,order) {
  if (!Number.isInteger(order) || order<2 || order>bits.length || /[^01]/.test(bits)) throw new RangeError('A complete signed ring and valid window length are required.');
  const closed=bits+bits.slice(0,order-1);
  return [...bits].map((_,slot)=>({slot,code:closed.slice(slot,slot+order),wrap:slot+order>bits.length}));
}

export function inspect(bits,order) {
  const windows=ringWindows(bits,order), counts=Array(2**order).fill(0);
  for (const {code} of windows) counts[Number.parseInt(code,2)]++;
  const code=i=>i.toString(2).padStart(order,'0');
  return {windows,counts,missing:counts.flatMap((n,i)=>n===0?[code(i)]:[]),duplicate:counts.flatMap((n,i)=>n>1?[code(i)]:[]),universal:counts.every(n=>n===1)};
}

export function maxGap(windows,markers) {
  const hits=windows.filter(w=>markers.includes(w.code)).map(w=>w.slot);
  if (hits.length<2) return {gap:null,hits};
  const rotation=[...hits,hits[0]+windows.length];
  return {hits,gap:Math.max(...hits.map((at,i)=>rotation[i+1]-at))};
}

export function compatible(observed,order) {
  if (!Array.isArray(observed) || observed.length!==2**order || observed.some(x=>x!==null && x!==0 && x!==1)) throw new RangeError('Invalid independent physical values.');
  return observed.flatMap((bit,slot)=>{
    if (bit===null) return [];
    const cells=Array.from({length:order},(_,i)=>observed[(slot+i)%observed.length]);
    return cells.includes(null)?[]:[{slot,code:cells.join(''),wrap:slot+order>observed.length}];
  });
}
