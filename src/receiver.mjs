import {docks,infer,microphone,specFor} from './stock.mjs';
import {compatible,inspect} from './windows.mjs';
import {equal} from './journal.mjs';
import {score} from './orders.mjs';

export const dutyGap=12;

export function load(session,dock) {
  if (!session.seal || !docks.includes(dock)) throw new RangeError('Mount a real sealed source at a named receiving desk.');
  return {source:session.seal.id,dock,takes:[]};
}

export function read(session,run) {
  const spec=specFor(session.order);
  if (run.source!==session.seal?.id) throw new RangeError('The local head has a different source seal.');
  if (run.takes.length>=2) throw new RangeError('The two physical tracks have already been read.');
  const first=run.takes.length*(spec.size/2);
  const rows=Array.from({length:spec.size/2},(_,i)=>microphone(session.seal,run.dock,first+i));
  return {...run,takes:[...run.takes,{head:`${run.dock}/${run.takes.length+1}`,rows}]};
}

export function evaluate(session,run) {
  const spec=specFor(session.order);
  if (run.source!==session.seal?.id) throw new RangeError('The local head has a different source seal.');
  const bits=Array(spec.size).fill(null);
  for (const take of run.takes) for (const row of take.rows) if (row.samples!==null) bits[row.slot]=infer(row.samples);
  const known=bits.filter(x=>x!==null).length, visible=compatible(bits,spec.order);
  if (known<spec.size) return {state:'Pending',known,bits,visible,truth:null,performance:null};
  const text=bits.join(''),truth=inspect(text,spec.order),performance=score(text,spec), limit=session.seal.limits;
  const accepted=truth.universal && performance.edits<=limit.edits && performance.gap!==null && performance.gap<=limit.gap && text===session.seal.bits;
  return {state:accepted?'Accepted':'Rejected',known,bits,visible,truth,performance};
}

export function duty(session,run) {
  const result=evaluate(session,run), gap=result.performance?.gap??null;
  return {state:result.state,gap,onDuty:result.state==='Accepted' && gap!==null && gap<=dutyGap};
}

export function verify(session,stored) {
  let result=load(session,stored.dock);
  for (const _take of stored.takes) result=read(session,result);
  if (!equal(stored,result)) throw new RangeError('Independent measurements do not replay.');
  return result;
}
