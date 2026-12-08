import {test} from 'node:test';
import assert from 'node:assert/strict';
import {level,pulseLength,rate,size,testRings,width} from '../src/stock.mjs';
import {append,choose,newRing,sealRing,word} from '../src/journal.mjs';
import {calibratedPiece,changeCost,construct,deviation,equalExperiment,equalStep,gaps,naiveRing,ringLength,sourceWaves} from '../src/ring.mjs';
import {joinSourceWav,pcm16Wav,readWav,splitSourceWav,sourceIdentity} from '../src/audio.mjs';
import {clockSchema,makeClock,verifyInbox} from '../src/inbox.mjs';
import {diskProject,inboxArchive,openDiskProject,openInboxArchive} from '../src/archive.mjs';

const lot='disk-demo-fixture';
const mount=(session,bits)=>[...bits].reduce((a,bit)=>append(a,Number(bit)),session);
const sealedRing=(bits,lotId=lot)=>sealRing(mount(choose(mount(newRing(lotId),'0000'),bits),bits.slice(4)));
const unsealedRing=(bits,lotId='disk-ring-two-fixture')=>mount(newRing(lotId),bits);
const wavesOf=session=>sourceWaves(session);

test('disk / equal 88 naive ring produces the specified real head samples',()=>{
  const waves=wavesOf(sealedRing(testRings[0]));
  const exp=equalExperiment(waves);
  assert.deepEqual(exp.headSamples,[-1480,-1503,-1527,-1550,-5027,-5027,-5026,-5027]);
  assert.deepEqual(exp.starts,Array.from({length:size},(_,s)=>s*equalStep));
  const head0=exp.head0;
  assert.deepEqual(Array.from(head0.slice(0,pulseLength)),Array(pulseLength).fill(-level));
  for(let i=pulseLength;i<ringLength;i++)assert.equal(head0[i],exp.naive[i]);
});

test('disk / every construction is a hard 1408 ring of 80/88/96 intervals including the seam',()=>{
  const result=construct(wavesOf(sealedRing(testRings[0])),{});
  for(const f of [result.adopted,result.reverse]){
    assert.equal(f.starts[0],0);
    assert.ok(f.gaps.every(g=>gaps.includes(g)));
    assert.equal(f.gaps.reduce((a,b)=>a+b,0),ringLength);
    assert.equal(ringLength-f.starts[size-1],f.gaps[0]);
    assert.equal(f.piece.length,ringLength);
    assert.ok([...f.piece].every(v=>v>=-32768&&v<=32767));
  }
});

test('disk / delivered pieces calibrate all sixteen heads sample by sample to the original drives',()=>{
  const waves=wavesOf(sealedRing(testRings[0]));
  const result=construct(waves,{});
  for(const f of [result.adopted,result.reverse]){
    f.starts.forEach((p,s)=>{
      const eight=Array.from(f.piece.slice(p,p+pulseLength));
      assert.deepEqual(eight,Array(pulseLength).fill(waves[s][0]));
    });
  }
});

test('disk / change SSD equals the sample-exact signed difference to the full naive overlay',()=>{
  const waves=wavesOf(sealedRing(testRings[0]));
  const result=construct(waves,{});
  for(const f of [result.adopted,result.reverse]){
    const naive=naiveRing(waves,f.starts);
    const rebuilt=calibratedPiece(naive,f.starts,f.drives);
    assert.deepEqual(Array.from(rebuilt),Array.from(f.piece));
    assert.equal(changeCost(naive,rebuilt),f.cost);
  }
});

test('disk / default limits produce three nondominated points and a real reverse tradeoff',()=>{
  const result=construct(wavesOf(sealedRing(testRings[0])),{});
  assert.deepEqual(result.frontier.map(f=>[f.deviation,f.change]),[[0,448159184],[8,219443932],[16,203400755]]);
  assert.equal(result.adopted.deviation,0);
  assert.equal(result.adopted.cost,448159184);
  assert.ok(result.reverse.deviation>result.adopted.deviation&&result.reverse.cost<result.adopted.cost);
  assert.equal(result.reverse.deviation,16);
  assert.equal(result.reverse.cost,203400755);
  // nothing on the front is dominated
  result.frontier.forEach((a,i)=>result.frontier.forEach((b,j)=>{
    if(i===j)return;
    assert.ok(!(b.deviation<=a.deviation&&b.change<=a.change&&(b.deviation<a.deviation||b.change<a.change)));
  }));
});

test('disk / the second mountable original ring is fully recomputed, not reused',()=>{
  const result=construct(wavesOf(unsealedRing(testRings[1])),{});
  assert.deepEqual(result.frontier.map(f=>[f.deviation,f.change]),[[0,448159184],[8,202459257],[16,196993657]]);
  assert.equal(result.adopted.deviation,0);
  assert.equal(word(unsealedRing(testRings[1])),testRings[1]);
});

test('disk / tight limits conflict and retain nothing adopted; equal only gives the true equal piece',()=>{
  const waves=wavesOf(sealedRing(testRings[0]));
  const tight=construct(waves,{maxDeviation:0,maxChange:1000});
  assert.equal(tight.adopted,null);
  assert.match(tight.conflict,/No legal quick disk/);
  const equalOnly=construct(waves,{equalOnly:true});
  assert.equal(equalOnly.adopted.deviation,0);
  assert.deepEqual(equalOnly.adopted.starts,Array.from({length:size},(_,s)=>s*equalStep));
  assert.deepEqual(equalOnly.adopted.gaps,Array(size).fill(equalStep));
});

test('disk / deviation is measured against fixed equal-beat bases and cannot be hidden',()=>{
  const result=construct(wavesOf(sealedRing(testRings[0])),{});
  const f=result.reverse;
  assert.equal(deviation(f.starts),Math.max(...f.starts.map((p,s)=>Math.abs(p-equalStep*s))));
  assert.equal(f.starts[0],0);
});

test('disk / exported WAV is real 8kHz mono PCM16 of exactly 1408 samples',async()=>{
  const result=construct(wavesOf(sealedRing(testRings[0])),{});
  const bytes=pcm16Wav(result.adopted.piece);
  const parsed=await readWav(bytes);
  assert.equal(parsed.format.rate,rate);
  assert.equal(parsed.format.channels,1);
  assert.equal(parsed.format.bits,16);
  assert.equal(parsed.samples.length,ringLength);
  assert.deepEqual(Array.from(parsed.samples),Array.from(result.adopted.piece));
});

test('disk / clock book holds real starts gaps and source identity',()=>{
  const waves=wavesOf(sealedRing(testRings[0]));
  const result=construct(waves,{});
  const clock=makeClock(result.adopted.piece,waves,result.adopted.starts,result.adopted.gaps);
  assert.equal(clock.schema,clockSchema);
  assert.equal(clock.ringSamples,ringLength);
  assert.equal(clock.sourceId,sourceIdentity(waves));
  assert.deepEqual(clock.starts,result.adopted.starts);
  assert.deepEqual(clock.gaps,result.adopted.gaps);
});

test('inbox / real WAV roundtrip verifies both pieces against a separately installed original',async()=>{
  const waves=wavesOf(sealedRing(testRings[0]));
  const localWaves=splitSourceWav((await readWav(pcm16Wav(joinSourceWav(waves)))).samples);
  const result=construct(waves,{});
  for(const f of [result.adopted,result.reverse]){
    const received=(await readWav(pcm16Wav(f.piece))).samples;
    const clock=makeClock(f.piece,waves,f.starts,f.gaps);
    const verdict=verifyInbox({localWaves,receivedSamples:received,clock});
    assert.equal(verdict.accepted,true);
    assert.equal(verdict.bits,testRings[0]);
    assert.equal(verdict.sourceId,sourceIdentity(waves));
  }
});

test('disk / DP construction is independently exact against an exhaustive local DFS',()=>{
  // Independent reference: walk every legal a-sequence within the cap and sum
  // each head from its four real predecessors. No DP state merging is used,
  // and one leaf is also checked against the complete full-ring overlay.
  const N=size,L=ringLength,P=pulseLength,W=width,EQ=equalStep,U=8;
  const reference=(waves,cap)=>{
    const drives=waves.map(w=>w[0]);const minByD=new Map();const seq=[0];
    const hc=(h,starts)=>{let c=0;const qs=[h,(h+N-1)%N,(h+N-2)%N,(h+N-3)%N];
      for(let k=0;k<P;k++){let n=0;const index=starts[h]+k;for(const q of qs){let d=index-starts[q];if(d<0)d+=L;if(d<W)n+=waves[q][d];}c+=(drives[h]-n)**2;}return c;};
    const walk=(s,partial)=>{
      if(s===N){if(![-1,0,1].includes(seq[N-1]))return;
        const starts=seq.map((a,j)=>EQ*j+U*a);let C=partial;for(let h=0;h<3;h++)C+=hc(h,starts);
        const D=deviation(starts);const cur=minByD.get(D);if(cur===undefined||C<cur)minByD.set(D,C);return;}
      for(let a=-cap;a<=cap;a++){if(Math.abs(a-seq[s-1])>1)continue;seq.push(a);
        const starts=seq.map((x,j)=>EQ*j+U*x);walk(s+1,partial+(s>=3?hc(s,starts):0));seq.pop();}
    };
    walk(1,0);return minByD;
  };
  for(const [idx,bits] of testRings.entries()){
    const session=idx===0?sealedRing(bits):unsealedRing(bits);
    const waves=wavesOf(session);
    const ref=reference(waves,1);
    const result=construct(waves,{maxDeviation:8});
    for(const f of result.feasible)assert.equal(ref.get(f.deviation),f.change);
    // the exhaustive leaf cost equals the literal full-ring signed SSD
    const equalStarts=Array.from({length:N},(_,j)=>EQ*j);
    const naive=naiveRing(waves,equalStarts);
    assert.equal(changeCost(naive,calibratedPiece(naive,equalStarts,waves.map(w=>w[0]))),ref.get(0));
  }
});

test('inbox / wrong clock book is rejected',()=>{
  const waves=wavesOf(sealedRing(testRings[0]));
  const result=construct(waves,{});
  const clock=makeClock(result.adopted.piece,waves,result.adopted.starts,result.adopted.gaps);
  const broken=structuredClone(clock);broken.gaps[4]=80;
  assert.throws(()=>verifyInbox({localWaves:waves,receivedSamples:Int16Array.from(result.adopted.piece),clock:broken}),/disagrees/);
  const wrongTotal=structuredClone(clock);wrongTotal.ringSamples=1400;
  assert.throws(()=>verifyInbox({localWaves:waves,receivedSamples:Int16Array.from(result.adopted.piece),clock:wrongTotal}),/ring length/);
  const badSeam=structuredClone(clock);badSeam.gaps[0]=80;
  assert.throws(()=>verifyInbox({localWaves:waves,receivedSamples:Int16Array.from(result.adopted.piece),clock:badSeam}),/return/);
});

test('inbox / non-head sample alteration and head alteration are both rejected',()=>{
  const waves=wavesOf(sealedRing(testRings[0]));
  const result=construct(waves,{});
  const clock=makeClock(result.adopted.piece,waves,result.adopted.starts,result.adopted.gaps);
  const tampered=Int16Array.from(result.adopted.piece);tampered[500]+=1;
  assert.throws(()=>verifyInbox({localWaves:waves,receivedSamples:tampered,clock}),/sample 500/);
  const headTampered=Int16Array.from(result.adopted.piece);headTampered[result.adopted.starts[7]]=0;
  assert.throws(()=>verifyInbox({localWaves:waves,receivedSamples:headTampered,clock}),/identical/);
});

test('inbox / a different local original tape is rejected even if the order matches',()=>{
  const waves=wavesOf(sealedRing(testRings[0]));
  const other=wavesOf(unsealedRing(testRings[1]));
  const result=construct(waves,{});
  const clock=makeClock(result.adopted.piece,waves,result.adopted.starts,result.adopted.gaps);
  assert.throws(()=>verifyInbox({localWaves:other,receivedSamples:Int16Array.from(result.adopted.piece),clock}),/identity/);
});

test('inbox / a wrong length WAV cannot enter and the old infer contract stays 320 samples',async()=>{
  const waves=wavesOf(sealedRing(testRings[0]));
  const result=construct(waves,{});
  const clock=makeClock(result.adopted.piece,waves,result.adopted.starts,result.adopted.gaps);
  const short=Int16Array.from(result.adopted.piece.slice(0,1000));
  assert.throws(()=>verifyInbox({localWaves:waves,receivedSamples:short,clock}),/1408/);
  // old stock infer remains strict about 320 samples; no padding shortcut
  const {infer}=await import('../src/stock.mjs');
  assert.throws(()=>infer(Array(width-1).fill(level)),/calibrated|320/);
});

test('archives / workshop project cold reopens by recomputing from actual PCM',async()=>{
  const session=sealedRing(testRings[0]);
  const result=construct(wavesOf(session),{});
  const reopened=await openDiskProject(diskProject(session,result));
  assert.equal(reopened.check,true);
  assert.equal(reopened.sourceId,sourceIdentity(wavesOf(session)));
  assert.equal(reopened.result.adopted.cost,result.adopted.cost);
  assert.equal(reopened.stored.adopted.clock.starts.join(','),result.adopted.starts.join(','));
  // tampering with stored WAV bytes fails the cold reopen
  const bad=diskProject(session,result);
  const bin=atob(bad.adopted.wav);bad.adopted.wav=btoa(bin.slice(0,60)+String.fromCharCode((bin.charCodeAt(60)+1)%256)+bin.slice(61));
  await assert.rejects(()=>openDiskProject(bad),/verif|WAV|sample/);
});

test('archives / independent inbox archive keeps only the last accepted three originals',async()=>{
  const session=sealedRing(testRings[0]);
  const waves=wavesOf(session);
  const result=construct(waves,{});
  const accepted={
    sourceWav:Buffer.from(pcm16Wav(joinSourceWav(waves))).toString('base64'),
    receivedWav:Buffer.from(pcm16Wav(result.adopted.piece)).toString('base64'),
    clock:makeClock(result.adopted.piece,waves,result.adopted.starts,result.adopted.gaps)
  };
  const cold=await openInboxArchive(inboxArchive(accepted));
  assert.equal(cold.verdict.accepted,true);
  assert.equal(cold.verdict.bits,testRings[0]);
  // a rejected candidate is simply never written: the archive remains the accepted trio
  const localWaves=splitSourceWav((await readWav(pcm16Wav(joinSourceWav(waves)))).samples);
  const tampered=Int16Array.from(result.adopted.piece);tampered[900]-=3;
  assert.throws(()=>verifyInbox({localWaves,receivedSamples:tampered,clock:accepted.clock}),/sample 900/);
  const cold2=await openInboxArchive(inboxArchive(accepted));
  assert.equal(cold2.verdict.change,cold.verdict.change);
});

test('archives / inbox cold open rejects a foreign archive schema',async()=>{
  await assert.rejects(()=>openInboxArchive({schema:'something-else'}),/independent inbox archive/);
});
