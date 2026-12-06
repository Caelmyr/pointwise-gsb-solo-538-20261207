import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bead,infer,level,microphone,rate,specFor,wave,width} from '../src/stock.mjs';
import {compatible,inspect,maxGap,ringWindows} from '../src/windows.mjs';
import {plan,score} from '../src/orders.mjs';
import {append,choose,newRing,replay,sealRing,setBounds,word} from '../src/journal.mjs';
import {duty,evaluate,load,read} from '../src/receiver.mjs';
import {archive,nativeAudio,open,originalCsv,pngCounts,receivingCsv,stationAudio,visa} from '../src/archive.mjs';

const spec=specFor(5);
const lot='ring32-demo-fixture';
const PREFIX='000001100101';
const RING_A='00000110010101101110100010011111';   // short-interval work order, universal
const RING_B='00000110010101101110100100011111';   // same old columns, missing and repeated windows
const SAVER='00000110010111011010100111110001';    // bead-saving work order
const MIDDLE='00000110010111011010100010011111';
const mount=(session,bits)=>[...bits].reduce((a,bit)=>append(a,Number(bit)),session);
const prefix=()=>mount(newRing(lot,5),PREFIX);
const sealed=bits=>sealRing(mount(newRing(lot,5),bits));
const roundtrip=(session,runs)=>open(JSON.parse(JSON.stringify(archive(session,runs))));

test('stock / 32-slot beads keep the original per-slot PCM spec',()=>{
 assert.equal(bead(31,1,spec).drive,level);assert.throws(()=>bead(32,0,spec),/Invalid physical slot/);
 const session=mount(newRing(lot,5),RING_A),bytes=nativeAudio(session),view=new DataView(bytes.buffer);
 assert.equal(bytes.length,44+32*width*2);assert.equal(view.getUint32(24,true),rate);assert.equal(view.getInt16(44,true),-level);
});

test('windows / both actual rings share old four-slot columns but differ in five-windows',()=>{
 assert.equal(inspect(RING_A,5).universal,true);
 assert.deepEqual(inspect(RING_B,5).missing,['00010','10011']);assert.deepEqual(inspect(RING_B,5).duplicate,['00011','10010']);
 const a=mount(newRing(lot,5),RING_A),b=mount(newRing('ring32-second-fixture',5),RING_B);
 assert.equal(pngCounts(a).length,16);assert.deepEqual(pngCounts(a),pngCounts(b));assert.ok(pngCounts(a).every(n=>n===2));
});

test('windows / four actual five-slot windows cross the physical seam',()=>{
 assert.deepEqual(ringWindows(RING_A,5).slice(-4),[
  {slot:28,code:'11110',wrap:true},{slot:29,code:'11100',wrap:true},{slot:30,code:'11000',wrap:true},{slot:31,code:'10000',wrap:true}]);
});

test('windows / largest actual trigger interval includes a seam-crossing segment',()=>{
 const {hits,gap}=maxGap(ringWindows(RING_A,5),spec.triggers);
 assert.deepEqual(hits,[9,15,26,30]);assert.equal(gap,11);
 const rotation=[...hits,hits[0]+32],segments=hits.map((at,i)=>({length:rotation[i+1]-at,crosses:rotation[i+1]>32}));
 assert.ok(segments.some(s=>s.length===gap&&s.crosses));
});

test('orders / default limits list the nondominated work orders from the real prefix',()=>{
 const result=plan(PREFIX,{edits:10,gap:16},spec);
 assert.equal(result.examined,40);assert.equal(result.options.length,17);
 assert.deepEqual(result.frontier.map(r=>[r.bits,r.edits,r.gap]),[[SAVER,6,16],[MIDDLE,8,12],[RING_A,10,11]]);
 assert.ok(result.options.every(r=>r.bits.startsWith(PREFIX)));
});

test('orders / tighter limits verify no solution and the real prefix survives',()=>{
 assert.equal(plan(PREFIX,{edits:9,gap:11},spec).options.length,0);
 const session=setBounds(prefix(),{edits:9,gap:11});
 assert.equal(session.events.length,12);assert.equal(word(session),PREFIX);assert.equal(session.chosen,null);
});

test('journal / bead-saving and short-interval orders mount save reopen and seal',()=>{
 for (const bits of [SAVER,RING_A]) {
  let session=choose(prefix(),bits);assert.equal(session.chosen.prefix,12);
  session=append(session,Number(bits[12]));assert.throws(()=>append(session,Number(!Number(bits[13]))),/Release the plan/);
  const reopened=roundtrip(session,[]);assert.deepEqual(reopened,{session,runs:[]});
  session=reopened.session;
  for (let slot=13;slot<32;slot++) session=append(session,Number(bits[slot]));
  session=sealRing(session);
  assert.equal(session.seal.bits,bits);assert.deepEqual(replay(session),session);
  const recomputed=score(word(session),spec);
  assert.deepEqual(session.seal.performance,recomputed);assert.ok(session.seal.truth.universal);
 }
 assert.equal(sealed(SAVER).seal.performance.edits,6);assert.equal(sealed(RING_A).seal.performance.gap,11);
});

test('journal / the non-universal actual ring cannot seal yet its certificate downloads',()=>{
 const session=mount(newRing(lot,5),RING_B);
 assert.throws(()=>sealRing(session),/does not meet/);
 const reopened=roundtrip(session,[]);
 assert.equal(reopened.session.events.length,32);assert.equal(reopened.session.seal,null);assert.equal(word(reopened.session),RING_B);
});

test('receiver / three desks read two physical halves across a save and reopen',()=>{
 const session=sealed(RING_A),states={};
 for (const dock of ['Direct','Offset','Hood']) {
  let run=read(session,load(session,dock));assert.equal(run.takes[0].rows.length,16);
  const reopened=roundtrip(session,[run]);run=reopened.runs[0];
  run=read(reopened.session,run);assert.equal(run.takes[1].rows[0].slot,16);
  states[dock]=evaluate(reopened.session,run);
 }
 assert.equal(states.Direct.state,'Accepted');assert.equal(states.Direct.bits.join(''),RING_A);assert.equal(states.Direct.visible.length,32);
 assert.equal(states.Offset.state,'Rejected');assert.equal(states.Offset.bits.join(''),RING_B);
 assert.deepEqual(states.Offset.truth.missing,['00010','10011']);assert.deepEqual(states.Offset.truth.duplicate,['00011','10010']);
 assert.equal(states.Hood.state,'Pending');assert.equal(states.Hood.known,31);assert.equal(states.Hood.bits[24],null);assert.equal(states.Hood.visible.length,27);
});

test('receiver / visas rebuild local five-windows from real numbered samples',()=>{
 const session=sealed(RING_A);
 const full=dock=>read(session,read(session,load(session,dock)));
 assert.deepEqual(visa(session,full('Direct')),{dock:'Direct',source:session.seal.id,state:'Accepted',known:32,windows:ringWindows(RING_A,5).map(w=>w.code),gap:11,duty:true});
 const hoodBits=[...RING_A].map(Number);hoodBits[24]=null;
 assert.deepEqual(visa(session,full('Hood')),{dock:'Hood',source:session.seal.id,state:'Pending',known:31,windows:compatible(hoodBits,5).map(w=>w.code),gap:null,duty:null});
 assert.equal(infer(microphone(session.seal,'Offset',23).samples),Number(!Number(RING_A[23])));
 assert.equal(microphone(session.seal,'Hood',24).samples,null);assert.equal(microphone(session.seal,'Hood',23).samples.length,width);
});

test('receiver / duty bell judges the two sealed work orders differently',()=>{
 const readDirect=session=>read(session,read(session,load(session,'Direct')));
 const high=sealed(RING_A),saved=sealed(SAVER);
 assert.deepEqual(duty(high,readDirect(high)),{state:'Accepted',gap:11,onDuty:true});
 assert.deepEqual(duty(saved,readDirect(saved)),{state:'Accepted',gap:16,onDuty:false});
});

test('receiver / complete desks export local audio and window table, hood keeps the covered row',()=>{
 const session=sealed(RING_A);
 const direct=read(session,read(session,load(session,'Direct')));
 const offset=read(session,read(session,load(session,'Offset')));
 const hood=read(session,read(session,load(session,'Hood')));
 assert.equal(stationAudio(session,direct).length,44+32*width*2);assert.equal(stationAudio(session,offset).length,44+32*width*2);
 assert.throws(()=>stationAudio(session,hood),/Incomplete local audio/);
 assert.match(receivingCsv(session,hood),/Hood\/2,24,,covered,,Pending/);
 const lines=receivingCsv(session,direct).trim().split('\n');
 assert.equal(lines.length,33);assert.match(lines[1+24],/Direct\/2,24,4000,measured,10011,Accepted/);
});

test('archive / station files block retaped restaffed refilled and revised evidence',()=>{
 const session=sealed(RING_A);
 const direct=read(session,read(session,load(session,'Direct')));
 const hood=read(session,read(session,load(session,'Hood')));
 const tamper=(session,runs,change)=>{const packet=JSON.parse(JSON.stringify(archive(session,runs)));change(packet);return packet;};
 assert.throws(()=>open(tamper(session,[direct],p=>{p.runs[0].dock='Offset';})),/do not replay/);
 assert.throws(()=>open(tamper(session,[direct],p=>{p.runs[0].source='LC-DEADBEEF';})),/do not replay/);
 assert.throws(()=>open(tamper(session,[direct],p=>{p.session.seal.bits=RING_B;})),/must replay exactly/);
 assert.throws(()=>open(tamper(session,[hood],p=>{p.runs[0].takes[1].rows[8].samples=wave(level);})),/do not replay/);
 assert.throws(()=>open(tamper(session,[direct],p=>{p.runs[0].visa.state='Rejected';})),/visa/);
 assert.deepEqual(roundtrip(session,[direct,hood]).runs.map(r=>r.visa.state),['Accepted','Pending']);
});

test('archive / old charts still wait for the actual ring and baseline archives still open',()=>{
 assert.throws(()=>open({histogram:pngCounts(sealed(RING_A))}),/needs its actual signed ring/);
 const legacy=JSON.parse(JSON.stringify(archive(newRing('ring16-baseline-lot'),[])));
 delete legacy.session.order;
 const reopened=open(legacy);
 assert.equal(reopened.session.order,4);assert.equal(reopened.session.events.length,0);
});

test('archive / 32-slot source csv lists actual wrap slots and signed drives',()=>{
 const csv=originalCsv(sealed(RING_A)).trim().split('\n');
 assert.equal(csv.length,33);
 assert.match(csv[1+31],/ring32-demo-fixture,31,4000,10000,true/);
 assert.match(csv[1+24],/ring32-demo-fixture,24,4000,10011,false/);
});
