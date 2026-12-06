import {guide,order,triggers} from './stock.mjs';
import {maxGap,ringWindows} from './windows.mjs';

export const bounds=Object.freeze({edits:7,gap:10});
export function validBounds(limit) {
  return Number.isInteger(limit.edits) && limit.edits>=0 && limit.edits<=guide.length && Number.isInteger(limit.gap) && limit.gap>=1 && limit.gap<=guide.length;
}

export function cycles(prefix,span=order) {
  if (!Number.isInteger(span)||span<2||span>5||typeof prefix!=='string'||/[^01]/.test(prefix)||prefix.length>2**span) throw new RangeError('Invalid actual ring prefix.');
  const length=2**span, used=new Set(), result=[];
  function extend(word) {
    if (word.length===length) {
      const closing=ringWindows(word,span).filter(row=>row.wrap).map(row=>row.code);
      if (closing.every(code=>!used.has(code)) && new Set(closing).size===closing.length) result.push(word);
      return;
    }
    for (const bit of prefix[word.length]??'01') {
      const candidate=word+bit;
      if(candidate.length<span){extend(candidate);continue;}
      const edge=candidate.slice(-span);
      if(used.has(edge)) continue;
      used.add(edge);extend(candidate);used.delete(edge);
    }
  }
  extend('');return result;
}

export function score(bits) {
  const difference=[...bits].flatMap((bit,i)=>bit!==guide[i]?[i]:[]);
  return {edits:difference.length,difference,...maxGap(ringWindows(bits,order),triggers)};
}

export function plan(prefix,limits) {
  if (!validBounds(limits)) throw new RangeError('Invalid current edit or trigger limits.');
  const rings=cycles(prefix), options=rings.map(bits=>({bits,...score(bits)})).filter(x=>x.gap!==null && x.edits<=limits.edits && x.gap<=limits.gap);
  options.sort((a,b)=>a.edits-b.edits||a.gap-b.gap||a.bits.localeCompare(b.bits));
  const frontier=options.filter(x=>!options.some(y=>y.edits<=x.edits&&y.gap<=x.gap&&(y.edits<x.edits||y.gap<x.gap)));
  return {examined:rings.length,options,frontier};
}
