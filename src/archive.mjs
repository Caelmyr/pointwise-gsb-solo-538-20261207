import {order,size,wave,wav} from './stock.mjs';
import {inspect} from './windows.mjs';
import {replay,word} from './journal.mjs';
import {evaluate,verify} from './receiver.mjs';
import {construct,ringLength,sourceWaves} from './ring.mjs';
import {joinSourceWav,pcm16Wav,readWav,splitSourceWav,sourceIdentity} from './audio.mjs';
import {makeClock,verifyInbox} from './inbox.mjs';
const schema='loop-cabinet/1';
const diskSchema='loop-cabinet/disk/1';
const inboxSchema='loop-cabinet/inbox/1';

export function archive(session,runs=[]) {return {schema,session,runs};}

export function open(record) {
  if (record?.schema!==schema || !Array.isArray(record.runs)) throw new RangeError('An old chart needs its actual signed ring.');
  const session=replay(record.session), runs=record.runs.map(run=>verify(session,run));
  if (new Set(runs.map(r=>r.dock)).size!==runs.length) throw new RangeError('Duplicate local evidence.');
  return {session,runs};
}

export function pngCounts(session) {
  if (session.events.length!==size) throw new RangeError('Record all real slots to produce an old cyclic chart.');
  return inspect(word(session),order-1).counts;
}

export function nativeAudio(session) {return wav(session.events.flatMap(e=>wave(e.drive)));}
export function stationAudio(session,run) {
  if (evaluate(session,run).known!==size) throw new RangeError('Incomplete local audio cannot be exported as a full WAV.');
  return wav(run.takes.flatMap(t=>t.rows.flatMap(r=>r.samples)));
}

export function originalCsv(session) {
  const windows=session.events.length===size?inspect(word(session),order).windows:[];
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

function base64(bytes){let binary='';for(const b of bytes)binary+=String.fromCharCode(b);return btoa(binary);}
function unbase64(text){const binary=atob(text),out=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)out[i]=binary.charCodeAt(i);return out;}

// Workshop quick-disk project. It stores the original ring and the real PCM
// of both pieces plus their actual clock books. Reopening recomputes every
// timing and metric from that PCM; decoded strings or cached energy are never
// trusted.
export function diskProject(session,result){
  if(!result?.adopted)throw new RangeError('Adopt a legal quick disk before saving the project.');
  const waves=sourceWaves(session);
  const emit=piece=>{
    const wavBytes=pcm16Wav(piece.piece);
    const clock=makeClock(piece.piece,waves,piece.starts,piece.gaps);
    return {wav:base64(wavBytes),clock};
  };
  return {
    schema:diskSchema,
    lot:session.lot,
    bits:word(session),
    sourceWav:base64(pcm16Wav(joinSourceWav(waves))),
    sourceId:sourceIdentity(waves),
    limits:result.limits,
    equalOnly:result.equalOnly,
    adopted:emit(result.adopted),
    reverse:emit(result.reverse),
    frontier:result.frontier
  };
}

export async function openDiskProject(record){
  if(record?.schema!==diskSchema)throw new RangeError('This is not a quick disk project file.');
  const source=await readWav(unbase64(record.sourceWav));
  const waves=splitSourceWav(source.samples);
  if(sourceIdentity(waves)!==record.sourceId)throw new RangeError('Project source identity does not match its stored WAV.');
  const rebuilt=construct(waves,{maxDeviation:record.limits.maxDeviation,maxChange:record.limits.maxChange,equalOnly:record.equalOnly});
  if(!rebuilt.adopted)throw new RangeError('Stored limits no longer produce any legal disk.');
  const reopen=async(packet)=>{
    const got=await readWav(unbase64(packet.wav));
    if(got.samples.length!==ringLength)throw new RangeError('Stored disk WAV has the wrong length.');
    const verdict=verifyInbox({localWaves:waves,receivedSamples:got.samples,clock:packet.clock});
    if(!verdict.accepted)throw new RangeError('Stored disk fails fresh receiver verification.');
    return {samples:Array.from(got.samples),clock:packet.clock};
  };
  const [adopted,reverse]=await Promise.all([reopen(record.adopted),reopen(record.reverse)]);
  return {
    bits:record.bits,
    sourceId:record.sourceId,
    waves,
    result:rebuilt,
    stored:{adopted,reverse},
    check:rebuilt.frontier.map(f=>[f.deviation,f.change]).join()===record.frontier.map(f=>[f.deviation,f.change]).join()
  };
}

// Independent inbox archive: only the three originals of the LAST successfully
// verified reception. A rejected candidate never overwrites this snapshot.
export function inboxArchive(lastAccepted){
  if(!lastAccepted)throw new RangeError('No successfully verified reception to archive yet.');
  return {
    schema:inboxSchema,
    sourceWav:lastAccepted.sourceWav,
    receivedWav:lastAccepted.receivedWav,
    clock:lastAccepted.clock
  };
}

// Cold open re-reads the three raw originals and re-verifies them. It never
// consults the workshop adoption state, sender waveforms or an accepted cache.
export async function openInboxArchive(record){
  if(record?.schema!==inboxSchema)throw new RangeError('This is not an independent inbox archive.');
  const [local,received]=await Promise.all([readWav(unbase64(record.sourceWav)),readWav(unbase64(record.receivedWav))]);
  const localWaves=splitSourceWav(local.samples);
  const verdict=verifyInbox({localWaves,receivedSamples:received.samples,clock:record.clock});
  return {verdict,snapshot:{sourceWav:record.sourceWav,receivedWav:record.receivedWav,clock:record.clock}};
}
