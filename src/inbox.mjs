import {level,pulseLength,rate,size,width} from './stock.mjs';
import {ringLength,gaps,naiveRing} from './ring.mjs';
import {sourceIdentity} from './audio.mjs';

export const clockSchema='loop-cabinet/clock/1';
const head=pulseLength;

// Real emission clock book produced alongside the audible piece. It records
// the actual absolute starts, the real 80/88/96 intervals (seam first), the
// source identity and the eight real PCM samples present at every head.
export function makeClock(piece,waves,starts,intervalGaps){
  return {
    schema:clockSchema,
    rate,
    ringSamples:ringLength,
    sourceId:sourceIdentity(waves),
    starts:[...starts],
    gaps:[...intervalGaps],
    drives:waves.map(w=>w[0]),
    bits:waves.map(w=>(w[0]>0?1:0)),
    heads:starts.map(p=>Array.from(piece.slice(p,p+head)))
  };
}

function integerList(v,n,name){
  if(!Array.isArray(v)||v.length!==n||v.some(x=>!Number.isInteger(x)))throw new RangeError(`${name} must be ${n} integers.`);
}

// Every check below reads the actually received WAV and clock book. No sender
// accepted label, candidate plan or known bead order is trusted.
export function verifyInbox({localWaves,receivedSamples,clock}){
  // 1. Local original tape: real independently installed source PCM.
  if(!Array.isArray(localWaves)||localWaves.length!==size)throw new RangeError('Install the local original source WAV first.');
  for(const [slot,w] of localWaves.entries()){
    if(!Array.isArray(w)&&!(w instanceof Int16Array)&&!(w instanceof Int32Array))throw new RangeError(`Local source slot ${slot} must be real ${width}-sample PCM.`);
    if(w.length!==width)throw new RangeError(`Local source slot ${slot} must be real ${width}-sample PCM.`);
    if(![level,-level].includes(w[0])||w.slice(0,head).some(v=>v!==w[0]))throw new RangeError(`Local source slot ${slot} lacks its calibrated ±${level} head.`);
  }
  const localId=sourceIdentity(localWaves);
  // 2. Received piece is a real int16 mono ring of the exact hard length.
  if(!(receivedSamples instanceof Int16Array))throw new RangeError('The received quick disk must be actual PCM samples.');
  if(receivedSamples.length!==ringLength)throw new RangeError(`Received ring is ${receivedSamples.length} samples; the hard ring is ${ringLength}.`);
  if([...receivedSamples].some(v=>v<-32768||v>32767))throw new RangeError('Received ring contains samples outside the int16 range.');
  // 3. Clock book structure and hard timing constraints.
  if(!clock||clock.schema!==clockSchema)throw new RangeError('Unknown or missing real clock book schema.');
  if(clock.rate!==rate||clock.ringSamples!==ringLength)throw new RangeError('Clock book rate or ring length does not match the hard line.');
  integerList(clock.starts,size,'Clock starts');
  integerList(clock.gaps,size,'Clock gaps');
  if(clock.starts[0]!==0)throw new RangeError('Slot 0 must start at absolute sample 0.');
  for(let s=1;s<size;s++){
    const g=clock.starts[s]-clock.starts[s-1];
    if(!gaps.includes(g))throw new RangeError(`Clock gap ${s} is ${g}, not 80/88/96.`);
    if(g!==clock.gaps[s])throw new RangeError(`Clock gap book at slot ${s} disagrees with its starts.`);
  }
  if(!gaps.includes(clock.gaps[0])||ringLength-clock.starts[size-1]!==clock.gaps[0])throw new RangeError('Seam gap does not return slot 15 to slot 0.');
  if(clock.gaps.reduce((a,b)=>a+b,0)!==ringLength)throw new RangeError('Clock gaps do not total the ring length.');
  if(new Set(clock.starts).size!==size||clock.starts.some(p=>p<0||p>=ringLength))throw new RangeError('Clock starts must be distinct absolute ring samples.');
  if(clock.sourceId!==localId)throw new RangeError('Clock source identity does not match the locally installed original tape.');
  // 4. Read the eight real received PCM samples at each actual emission time
  //    and recover polarity with the same sample-exact ±4000 rule as infer().
  const recovered=[];
  for(let s=0;s<size;s++){
    const p=clock.starts[s];
    const eight=Array.from(receivedSamples.slice(p,p+head));
    if(eight.length!==head||eight.some(v=>!Number.isInteger(v)||Math.abs(v)!==level)||new Set(eight).size!==1)throw new RangeError(`Slot ${s} received head is not eight identical ±${level} samples.`);
    recovered.push(eight[0]>0?1:0);
  }
  const localBits=localWaves.map(w=>(w[0]>0?1:0));
  if(recovered.join('')!==localBits.join(''))throw new RangeError('Recovered polarity order does not match the local original tape order.');
  // 5. Recompute the whole ring from the local originals and the actual clock,
  //    then demand every non-head sample match the received file.
  const expectedNaive=naiveRing(localWaves,clock.starts);
  const expected=Int32Array.from(expectedNaive);
  for(let s=0;s<size;s++)for(let k=0;k<head;k++)expected[clock.starts[s]+k]=localWaves[s][0];
  for(let i=0;i<ringLength;i++)if(expected[i]!==receivedSamples[i])throw new RangeError(`Received sample ${i} was altered relative to the recomputed real ring.`);
  return {
    accepted:true,
    sourceId:localId,
    bits:recovered.join(''),
    starts:[...clock.starts],
    gaps:[...clock.gaps],
    deviation:Math.max(...clock.starts.map((p,s)=>Math.abs(p-88*s))),
    change:(()=>{let c=0;for(let i=0;i<ringLength;i++){const d=expected[i]-expectedNaive[i];c+=d*d;}return c;})()
  };
}
