import {specFor,wave,wav} from './stock.mjs';
import {inspect} from './windows.mjs';
import {equal,replay,word} from './journal.mjs';
import {duty,evaluate,verify} from './receiver.mjs';
const schema='loop-cabinet/1';

export function visa(session,run) {
  const result=evaluate(session,run);
  return {dock:run.dock,source:run.source,state:result.state,known:result.known,windows:result.visible.map(w=>w.code),gap:result.performance?.gap??null,duty:result.state==='Accepted'?duty(session,run).onDuty:null};
}

export function archive(session,runs=[]) {return {schema,session,runs:runs.map(run=>({...run,visa:visa(session,run)}))};}

export function open(record) {
  if (record?.schema!==schema || !Array.isArray(record.runs)) throw new RangeError('An old chart needs its actual signed ring.');
  const session=replay(record.session), runs=record.runs.map(run=>{
    const {visa:stored,...physical}=run;
    const result=verify(session,physical);
    if (stored!==undefined && !equal(stored,visa(session,result))) throw new RangeError('The local visa does not replay from the physical record.');
    return stored===undefined?result:{...result,visa:stored};
  });
  if (new Set(runs.map(r=>r.dock)).size!==runs.length) throw new RangeError('Duplicate local evidence.');
  return {session,runs};
}

export function pngCounts(session) {
  const spec=specFor(session.order);
  if (session.events.length!==spec.size) throw new RangeError('Record all real slots to produce an old cyclic chart.');
  return inspect(word(session),spec.order-1).counts;
}

export function nativeAudio(session) {return wav(session.events.flatMap(e=>wave(e.drive)));}
export function stationAudio(session,run) {
  if (evaluate(session,run).known!==specFor(session.order).size) throw new RangeError('Incomplete local audio cannot be exported as a full WAV.');
  return wav(run.takes.flatMap(t=>t.rows.flatMap(r=>r.samples)));
}

export function originalCsv(session) {
  const spec=specFor(session.order);
  const windows=session.events.length===spec.size?inspect(word(session),spec.order).windows:[];
  return csv([['lot','slot','signed_drive','window','wrap'],...session.events.map(event=>[session.lot,event.slot,event.drive,windows[event.slot]?.code,windows[event.slot]?.wrap])]);
}

export function receivingCsv(session,run) {
  const result=evaluate(session,run), rows=[['seal','desk','head','slot','signed_pcm','status','window','decision']];
  for (const take of run.takes) for (const row of take.rows) {
    const clock=row.slot;
    rows.push([run.source,run.dock,take.head,clock,row.samples?.[0],row.samples===null?'covered':'measured',result.visible.find(w=>w.slot===clock)?.code,result.state]);
  }
  return csv(rows);
}
function csv(rows){return rows.map(row=>row.join(',')).join('\n')+'\n';}
