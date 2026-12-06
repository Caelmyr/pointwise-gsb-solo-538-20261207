import {docks,infer,microphone,order,size} from './stock.mjs';
import {compatible,inspect} from './windows.mjs';
import {equal} from './journal.mjs';
import {score} from './orders.mjs';

export function load(session,dock) {
  if (!session.seal || !docks.includes(dock)) throw new RangeError('Mount a real sealed source at a named receiving desk.');
  return {source:session.seal.id,dock,takes:[]};
}

export function read(session,run) {
  if (run.source!==session.seal?.id) throw new RangeError('The local head has a different source seal.');
  if (run.takes.length>=2) throw new RangeError('The two physical tracks have already been read.');
  const first=run.takes.length*(size/2);
  const rows=Array.from({length:size/2},(_,i)=>microphone(session.seal,run.dock,first+i));
  return {...run,takes:[...run.takes,{head:`${run.dock}/${run.takes.length+1}`,rows}]};
}

export function evaluate(session,run) {
  if (run.source!==session.seal?.id) throw new RangeError('The local head has a different source seal.');
  const bits=Array(size).fill(null);
  for (const take of run.takes) for (const row of take.rows) if (row.samples!==null) bits[row.slot]=infer(row.samples);
  const known=bits.filter(x=>x!==null).length, visible=compatible(bits,order);
  if (known<size) return {state:'Pending',known,bits,visible,truth:null,performance:null};
  const text=bits.join(''),truth=inspect(text,order),performance=score(text), limit=session.seal.limits;
  const accepted=truth.universal && performance.edits<=limit.edits && performance.gap!==null && performance.gap<=limit.gap && text===session.seal.bits;
  return {state:accepted?'Accepted':'Rejected',known,bits,visible,truth,performance};
}

export function verify(session,stored) {
  let result=load(session,stored.dock);
  for (const _take of stored.takes) result=read(session,result);
  if (!equal(stored,result)) throw new RangeError('Independent measurements do not replay.');
  return result;
}
