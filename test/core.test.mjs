import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bead,docks,infer,level,microphone,rate,testRings,wav,wave,width} from '../src/stock.mjs';
import {compatible,inspect,maxGap,ringWindows} from '../src/windows.mjs';
import {bounds,cycles,plan,score} from '../src/orders.mjs';
import {append,choose,newRing,replay,sealRing,setBounds} from '../src/journal.mjs';
import {evaluate,load,read,verify} from '../src/receiver.mjs';
import {archive,nativeAudio,open,originalCsv,pngCounts,receivingCsv,stationAudio,visa} from '../src/archive.mjs';
const lot='ring-demo-fixture';
const mount=(session,bits)=>[...bits].reduce((a,bit)=>append(a,Number(bit)),session);
const prefix=()=>mount(newRing(lot),'0000');
const completed=()=>sealRing(mount(choose(prefix(),testRings[0]),testRings[0].slice(4)));
const received=(s,dock)=>read(s,read(s,load(s,dock)));

test('stock / raw pulse is actual signed PCM not a name lookup',()=>{
 assert.equal(infer(wave(bead(0,0).drive)),0);assert.equal(infer(wave(bead(1,1).drive)),1);assert.deepEqual(wave(level).slice(0,8),Array(8).fill(level));
});
test('stock / binary pulse does not use zero as a third measured value',()=>assert.throws(()=>infer(Array(width).fill(0)),/No calibrated/));
test('stock / tail magnetic flips keep the head fixed',()=>{
 const s=completed().seal;assert.equal(infer(microphone(s,'Direct',9).samples),1);assert.equal(infer(microphone(s,'Offset',9).samples),0);assert.deepEqual(microphone(s,'Direct',4).samples,microphone(s,'Offset',4).samples);
});
test('stock / one true hood position has no samples',()=>{
 const s=completed().seal;assert.equal(microphone(s,'Hood',13).samples,null);assert.equal(microphone(s,'Hood',12).samples.length,width);
});
test('stock / signed native wav keeps PCM rate duration and sign',()=>{
 const waveBytes=wav(wave(-level)),v=new DataView(waveBytes.buffer);
 assert.equal(v.getUint32(24,true),rate);assert.equal(v.getUint32(40,true),width*2);assert.equal(v.getInt16(44,true),-level);assert.equal(waveBytes.length,44+width*2);
});

test('windows / equal low order counts hide missing high order windows',()=>{
 assert.deepEqual(inspect(testRings[0],3).counts,Array(8).fill(2));assert.deepEqual(inspect(testRings[1],3).counts,Array(8).fill(2));assert.equal(inspect(testRings[0],4).missing.length,0);assert.equal(inspect(testRings[1],4).missing.length,6);
});
test('windows / three actual windows cross the physical seam',()=>{
 assert.deepEqual(ringWindows(testRings[0],4).slice(-3),[{slot:13,code:'0110',wrap:true},{slot:14,code:'1100',wrap:true},{slot:15,code:'1000',wrap:true}]);
});
test('windows / largest actual trigger gap can cross the seam',()=>{
 const windows=ringWindows('0000110010111101',4);assert.deepEqual(maxGap(windows,['0101','1010','1100']),{hits:[4,7,13],gap:7});
});
test('windows / only windows with physically measured slots may appear',()=>{
 const known=[...testRings[0]].map(Number);known[13]=null;const full=compatible(known,4);assert.equal(full.length,12);assert.ok(full.every(w=>![10,11,12,13].includes(w.slot)));
});
test('windows / malformed truth cannot produce a zero window',()=>{
 assert.throws(()=>ringWindows('100?',4),/valid window/);assert.throws(()=>compatible(Array(16).fill(-1),4),/Invalid independent/);
});

test('orders / all 16 true completions retain three nondominated choices',()=>{
 const r=plan('0000',bounds);assert.equal(r.examined,16);assert.equal(r.options.length,11);assert.deepEqual(r.frontier.map(a=>[a.edits,a.gap]),[[3,10],[5,7],[7,6]]);
});
test('orders / edit and real gap hard limits can make completion impossible',()=>{
 assert.equal(plan('0000',{edits:6,gap:6}).options.length,0);assert.deepEqual(plan('0000',{edits:7,gap:6}).options.map(p=>p.bits),[testRings[0]]);
});
test('orders / all continuations keep the actually written head',()=>{
 const a=cycles('00001010');assert.ok(a.length>0 && a.length<16);assert.ok(a.every(bits=>bits.startsWith('00001010')&&inspect(bits,4).universal));
});
test('orders / a repeated real word can make all continuations impossible',()=>assert.deepEqual(cycles('000000'),[]));
test('orders / fee reports the actual differing positions',()=>{
 const v=score(testRings[0]);assert.equal(v.edits,7);assert.deepEqual(v.difference,[4,7,8,9,10,12,15]);
});

test('journal / choosing a work order cannot mount a pulse',()=>{
 const a=prefix(),b=choose(a,testRings[0]);assert.deepEqual(a.events,b.events);assert.equal(b.chosen.prefix,4);
});
test('journal / one real divergent pulse survives original cold replay',()=>{
 const a=mount(choose(prefix(),testRings[0]),testRings[0].slice(4,8));assert.deepEqual(replay(a),a);assert.throws(()=>append(a,0),/Release the plan/);
});
test('journal / stronger bounds never undo an actual physical prefix',()=>{
 const a=mount(prefix(),'1'),b=setBounds(a,{edits:6,gap:6});assert.deepEqual(a.events,b.events);assert.equal(b.chosen,null);
});
test('journal / missing or incomplete actual windows cannot obtain seals',()=>{
 assert.throws(()=>sealRing(prefix()),/entire original ring/);assert.throws(()=>sealRing(mount(newRing(lot),testRings[1])),/does not meet/);
});
test('journal / complete universal source certifies exact real waveform',()=>{
 const a=completed();assert.equal(a.seal.bits,testRings[0]);assert.equal(a.seal.performance.gap,6);assert.deepEqual(replay(a),a);
});

test('receiver / one physical source yields true accept reject and pending',()=>{
 const a=completed(),res=docks.map(d=>evaluate(a,received(a,d)));assert.deepEqual(res.map(x=>x.state),['Accepted','Rejected','Pending']);assert.equal(res[1].bits.join(''),testRings[1]);assert.equal(res[1].truth.missing.length,6);
});
test('receiver / hood keeps fifteen independent real readings',()=>{
 const a=completed(),b=evaluate(a,received(a,'Hood'));assert.equal(b.known,15);assert.equal(b.bits[13],null);assert.equal(b.visible.length,12);assert.equal(b.truth,null);
});
test('receiver / physical first eight measurements survive clean replay',()=>{
 const a=completed(),r=read(a,load(a,'Offset'));assert.deepEqual(verify(a,r),r);assert.equal(evaluate(a,r).known,8);
});
test('receiver / swapping another head or filling an actual missing pulse fails',()=>{
 const a=completed(),r=received(a,'Hood');r.takes[1].rows[5].samples=wave(level);assert.throws(()=>verify(a,r),/do not replay/);
});
test('receiver / identical shape from another source lot does not reattach',()=>{
 const a=completed(),b=sealRing(mount(newRing('other-native-lot'),testRings[0]));assert.throws(()=>read(b,load(a,'Direct')),/different source seal/);
});

test('archive / an old histogram cannot be promoted to an original ring',()=>assert.throws(()=>open({histogram:pngCounts(completed())}),/needs its actual signed ring/));
test('archive / original csv includes actual wrap slots and signed pulse',()=>assert.match(originalCsv(completed()),/ring-demo-fixture,15,4000,1000,true/));
test('archive / local missing sample and window remain empty',()=>{
 const a=completed();assert.match(receivingCsv(a,received(a,'Hood')),/Hood\/2,13,,covered,,Pending/);assert.throws(()=>stationAudio(a,received(a,'Hood')),/Incomplete local audio/);
});
test('archive / a real partial source and first half restore independently',()=>{
 const a=completed(),r=read(a,load(a,'Direct'));
 assert.deepEqual(open(JSON.parse(JSON.stringify(archive(a,[r])))),{session:a,runs:[{...r,visa:visa(a,r)}]});assert.equal(nativeAudio(prefix()).length,44+4*width*2);
});
test('archive / duplicate result or altered source edge is refused',()=>{
 const a=completed(),r=read(a,load(a,'Direct'));assert.throws(()=>open(archive(a,[r,r])),/Duplicate/);
 const copy=structuredClone(a);copy.events[3].drive=0;assert.throws(()=>open(archive(copy)),/must replay exactly/);
});
