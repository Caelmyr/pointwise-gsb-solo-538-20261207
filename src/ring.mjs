import {level,pulseLength,size,wave,width} from './stock.mjs';

// Quick loop cue disk construction.
// Everything here is recomputed from the actual mounted source PCM. Source
// waves are never rebuilt from names or bead orders.
export const ringLength=1408;
export const equalStep=88;
export const gaps=Object.freeze([80,88,96]);
const head=pulseLength;
// A slot start is p_s = 88*s + 8*a_s; every legal gap moves a by -1, 0 or +1.
const unit=8;

function checkWaves(waves) {
  if(!Array.isArray(waves)||waves.length!==size) throw new RangeError('Sixteen actual source waves are required.');
  const drives=[];
  for(const [slot,w] of waves.entries()){
    if(!Array.isArray(w)&&!(w instanceof Int16Array)&&!(w instanceof Int32Array)) throw new RangeError(`Source ${slot} is not real PCM.`);
    if(w.length!==width) throw new RangeError(`Source ${slot} must hold ${width} actual samples.`);
    if(![level,-level].includes(w[0])||w.slice(0,head).some(v=>v!==w[0])) throw new RangeError(`Source ${slot} has no calibrated ±${level} head.`);
    if([...w].some(v=>!Number.isInteger(v)||v<-32768||v>32767)) throw new RangeError(`Source ${slot} contains invalid PCM.`);
    drives.push(w[0]);
  }
  return drives;
}

// Naive ring overlay: every source keeps its own 320-sample time base, tails
// wrap past the ring end and overlaps are summed as signed integers.
export function naiveRing(waves,starts,L=ringLength){
  const ring=new Int32Array(L);
  for(let s=0;s<waves.length;s++){
    const w=waves[s],base=starts[s];
    for(let k=0;k<w.length;k++)ring[(base+k)%L]+=w[k];
  }
  return ring;
}

// The delivered piece equals the naive ring everywhere except the 16 heads,
// each forced sample-by-sample back to that slot's original ±4000 drive.
export function calibratedPiece(naive,starts,drives,L=ringLength){
  const piece=Int32Array.from(naive);
  for(let s=0;s<starts.length;s++)for(let k=0;k<head;k++)piece[(starts[s]+k)%L]=drives[s];
  return piece;
}

export function deviation(starts){
  return Math.max(...starts.map((p,s)=>Math.abs(p-equalStep*s)));
}

export function changeCost(naive,piece){
  let sum=0;
  for(let i=0;i<naive.length;i++){const d=piece[i]-naive[i];sum+=d*d;}
  return sum;
}

// Only the four nearest preceding slots can still be sounding at a head
// (3 gaps of at least 80 already exceed the 320-sample tail). pos is the
// full slot-indexed position array so wrapped heads 0..2 read slots 13..15.
function localFactor(h,pos,waves,drives,L){
  const qs=[h,(h+size-1)%size,(h+size-2)%size,(h+size-3)%size];
  const ph=pos[h];
  let cost=0;
  for(let k=0;k<head;k++){
    let n=0,index=ph+k;
    for(const q of qs){
      let d=index-pos[q];
      if(d<0)d+=L;
      if(d<width)n+=waves[q][d];
    }
    const diff=drives[h]-n;
    cost+=diff*diff;
  }
  return cost;
}

// Exact dynamic program for the minimum change cost among all legal timings
// whose |a_s| never exceeds cap (one unit of a is 8 real samples).
function solveCap(waves,drives,cap,L){
  const range=[];
  for(let a=-cap;a<=cap;a++)range.push(a);
  let best=null;
  for(const a1 of range){
    if(Math.abs(a1)>1)continue; // first gap must itself be 80, 88 or 96
    for(const a2 of range){
      if(Math.abs(a2-a1)>1)continue;
      let dp=new Map([[JSON.stringify([0,a1,a2]),{cost:0,a:[0,a1,a2]}]]);
      for(let s=3;s<size;s++){
        const next=new Map();
        for(const [key,val] of dp){
          const tri=JSON.parse(key);
          for(const a of range){
            if(Math.abs(a-tri[2])>1)continue;
            const aSeq=[...val.a,a];
            const pos=aSeq.map((x,j)=>equalStep*j+unit*x);
            const cost=val.cost+localFactor(s,pos,waves,drives,L);
            const nk=JSON.stringify([tri[1],tri[2],a]);
            const old=next.get(nk);
            if(!old||cost<old.cost)next.set(nk,{cost,a:aSeq});
          }
        }
        dp=next;
      }
      // Seam gap back to slot 0: a_15 must be -1, 0 or +1.
      for(const [key,val] of dp){
        const a15=JSON.parse(key)[2];
        if(![-1,0,1].includes(a15))continue;
        const pos=val.a.map((x,j)=>equalStep*j+unit*x);
        const cost=val.cost+localFactor(0,pos,waves,drives,L)+localFactor(1,pos,waves,drives,L)+localFactor(2,pos,waves,drives,L);
        if(!best||cost<best.cost)best={cost,pos};
      }
    }
  }
  if(!best)return null;
  return {starts:best.pos,cost:best.cost,deviation:deviation(best.pos)};
}

function legalCheck(starts,L){
  if(starts[0]!==0||starts.length!==size)return false;
  for(let s=1;s<size;s++)if(!gaps.includes(starts[s]-starts[s-1]))return false;
  return gaps.includes(L-starts[size-1]);
}

export function construct(waves,limits={}){
  const drives=checkWaves(waves);
  const maxDev=Number.isInteger(limits.maxDeviation)?limits.maxDeviation:16;
  const maxCost=Number.isInteger(limits.maxChange)?limits.maxChange:500000000;
  const equalOnly=!!limits.equalOnly;
  if(maxDev<0||maxCost<0)throw new RangeError('Limits cannot be negative.');
  const capMax=equalOnly?0:Math.floor(maxDev/unit);
  // One exact solve per reachable deviation cap; each entry is the cheapest
  // legal timing allowed by that cap.
  const byCap=[];
  for(let cap=0;cap<=capMax;cap++){
    const r=solveCap(waves,drives,cap,ringLength);
    if(r)byCap[cap]=r;
  }
  const perCap=byCap.filter(Boolean);
  const seen=new Set();
  const frontier=[];
  for(const r of perCap){
    const tag=JSON.stringify([r.deviation,r.cost]);
    if(seen.has(tag))continue;
    seen.add(tag);
    if(!frontier.some(x=>x.deviation<=r.deviation&&x.cost<=r.cost&&(x.deviation<r.deviation||x.cost<r.cost)))frontier.push(r);
  }
  frontier.sort((a,b)=>a.deviation-b.deviation||a.cost-b.cost);
  const feasible=frontier.filter(r=>r.deviation<=maxDev&&r.cost<=maxCost);
  // The reverse tradeoff piece is the cheapest physically legal timing on
  // the same hard ring, with no deviation work-order cap. Among all timings
  // sharing the global minimum change cost, the smallest deviation is kept so
  // the piece remains a genuine nondominated endpoint.
  let reverseTiming=null,reverseCost=Infinity;
  const consider=r=>{
    if(!r)return;
    if(reverseTiming===null||r.cost<reverseCost||(r.cost===reverseCost&&r.deviation<reverseTiming.deviation)){reverseCost=r.cost;reverseTiming=r;}
  };
  if(equalOnly)reverseTiming=byCap[0];
  else for(const r of byCap)consider(r);
  if(!equalOnly){
    for(let cap=capMax+1;cap<size;cap++)consider(solveCap(waves,drives,cap,ringLength));
  }
  const materialize=r=>{
    if(!legalCheck(r.starts,ringLength))throw new RangeError('Constructed timing breaks the hard ring constraints.');
    const naive=naiveRing(waves,r.starts);
    const piece=calibratedPiece(naive,r.starts,drives);
    if(changeCost(naive,piece)!==r.cost)throw new RangeError('Recomputed change cost disagrees with the construction.');
    for(let s=0;s<size;s++)for(let k=0;k<head;k++)if(piece[(r.starts[s]+k)%ringLength]!==drives[s])throw new RangeError('Head calibration failed.');
    const intervalGaps=r.starts.map((p,s)=>s===0?ringLength-r.starts[size-1]:p-r.starts[s-1]);
    return {...r,naive,piece,drives,gaps:intervalGaps};
  };
  const adopted=feasible.length?materialize(feasible[0]):null;
  const reverse=materialize(reverseTiming);
  return {
    drives,
    frontier:frontier.map(r=>({deviation:r.deviation,change:r.cost,starts:[...r.starts]})),
    feasible:feasible.map(r=>({deviation:r.deviation,change:r.cost,starts:[...r.starts]})),
    adopted,
    reverse,
    equalOnly,
    limits:{maxDeviation:maxDev,maxChange:maxCost},
    conflict:adopted?null:'No legal quick disk passes both current limits; the previous sounds are retained.'
  };
}

// The all-88 equal-beat naive ring and the head-0-only calibration: the
// eight-sample head addition touches ring indices 0..7 and nothing else.
export function equalExperiment(waves){
  const drives=checkWaves(waves);
  const starts=Array.from({length:size},(_,s)=>equalStep*s);
  const naive=naiveRing(waves,starts);
  const head0=Int32Array.from(naive);
  for(let k=0;k<head;k++)head0[k]=drives[0];
  return {starts,naive,head0,headSamples:Array.from(naive.slice(0,head))};
}

export function sourceWaves(session){
  if(!session?.events||session.events.length!==size)throw new RangeError('Mount all sixteen actual slots before reading the source WAV.');
  return session.events.map(e=>{
    if(![level,-level].includes(e.drive))throw new RangeError('An actual slot lost its calibrated drive.');
    return wave(e.drive);
  });
}
