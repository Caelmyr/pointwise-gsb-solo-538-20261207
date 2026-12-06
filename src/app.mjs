import {docks,specFor} from './stock.mjs';
import {inspect} from './windows.mjs';
import {plan,score} from './orders.mjs';
import {append,choose,newRing,release,sealRing,setBounds,word} from './journal.mjs';
import {duty,evaluate,load,read} from './receiver.mjs';
import {archive,nativeAudio,open,originalCsv,pngCounts,receivingCsv,stationAudio} from './archive.mjs';

const $=id=>document.getElementById(id);
let session=newRing(),runs=[],active=null,player=null,dutyReport=null;
const selected=()=>runs.find(r=>r.dock===active);
const spec=()=>specFor(session.order);

function node(tag,text,id) {
  const element=document.createElement(tag);
  if (text!==undefined) element.textContent=text;
  if (id) element.id=id;
  return element;
}

function act(fn) {
  try {$('status').textContent=fn() || '';render();}
  catch(error){$('status').textContent=error.message;}
}

function update(action,message) {
  return ()=>act(()=>{session=action(session);return message;});
}

function button(label,id,action,disabled=false,active=false){
  const el=node('button',label,id);el.className='alt';el.disabled=disabled;el.onclick=action;
  if(active)el.setAttribute('aria-pressed','true');return el;
}

function table(id,rows){
  $(id).replaceChildren(...rows.map(row=>{
    const tr=node('tr');tr.append(...row.map(cell=>{const td=node('td');td.append(cell instanceof Node?cell:document.createTextNode(cell??'—'));return td;}));return tr;
  }));
}

function chart(counts=[]){
  const ctx=$('old-chart').getContext('2d'),bars=counts.length||8,bits=Math.log2(bars),step=320/bars;
  ctx.fillStyle='#f7f3fa';ctx.fillRect(0,0,320,128);
  ctx.fillStyle='#3f3650';ctx.font='10px system-ui,sans-serif';ctx.textAlign='center';ctx.fillText(`Old ${spec().order-1}-slot histogram`,160,16);
  ctx.font=`${bars>8?7:10}px system-ui,sans-serif`;
  const scale=counts.length?Math.max(4,...counts):4;
  for(let i=0;i<bars;i++){
    const start=3+i*step,h=69*(counts[i]??0)/scale;
    ctx.fillStyle='#71449a';ctx.fillRect(start,98-h,step-8,h);
    ctx.fillStyle='#3f3650';ctx.fillText(i.toString(2).padStart(bits,'0'),start+(step-8)/2,114);
    if(counts.length)ctx.fillText(String(counts[i]),start+(step-8)/2,93-h);
  }
}

function deck(){
  const current=spec(),bits=word(session),complete=bits.length===current.size;
  const truth=complete?inspect(bits,current.order):null;
  const measure=complete?score(bits,current):null;
  $('lot').textContent=session.seal?.id??`Lot ${session.lot.slice(0,8)}`;
  $('ring-size').value=String(session.order);
  $('deck-state').textContent=`${bits.length} of ${current.size} physical slots mounted`;
  $('slots').replaceChildren(...Array.from({length:current.size},(_,slot)=>{
    const el=node('div',undefined,`slot-${slot}`);el.className='slot';
    if (bits[slot]!==undefined) el.dataset.bit=bits[slot];else if (slot===bits.length) el.dataset.next='';
    el.append(node('small',String(slot)),node('b',bits[slot]===undefined?'·':bits[slot]==='1'?'+':'−'));return el;
  }));
  for(const bit of [0,1]) $(`bit-${bit}`).disabled=complete || (session.chosen!==null && session.chosen.bits[bits.length]!==String(bit));
  $('seal').disabled=!truth?.universal || !!session.seal || measure.edits>session.limits.edits || measure.gap>session.limits.gap;
  $('listen').disabled=!bits.length;
  $('source-wav').disabled=!bits.length;
  $('old').disabled=!complete;
  $('windows-summary').textContent=`All real ${current.order}-slot windows`;
  $('old-chart').setAttribute('aria-label',`Old ${current.order-1}-slot histogram`);
  $('source-metric').textContent=truth?`${current.size-truth.missing.length} distinct windows · fee ${measure.edits} · trigger gap ${measure.gap??'unavailable'}${truth.missing.length?` · missing ${truth.missing.join(', ')} · repeated ${truth.duplicate.join(', ')}`:''}`:'The window report opens when the real ring is closed.';
  table('windows',truth?.windows.map(w=>[w.slot,node('code',w.code),w.wrap?'Yes':'No'])??[]);
  chart(complete?pngCounts(session):[]);
}

function orders(){
  const current=spec();
  $('plan-explain').textContent=`Every ${current.order}-slot window must occur once. Fee counts changed slots against the reference ring. Trigger distance includes the seam.`;
  $('guide').textContent=current.guide;$('triggers').textContent=current.triggers.join(', ');
  $('edits').max=current.size;$('gap').max=current.size;
  $('edits').value=session.limits.edits;$('gap').value=session.limits.gap;
  $('apply').disabled=!!session.seal;
  $('release').disabled=!session.chosen || !!session.seal;
  const bits=word(session),live=bits.length>=current.order?plan(bits,session.limits,current):null;
  $('options-state').textContent=live?(live.options.length?`${live.options.length} feasible rings of ${live.examined} physical completions.`:`No feasible continuation among ${live.examined} complete rings. Actual slots remain mounted.`):`Mount ${current.order} actual pulses to plan from a real prefix.`;
  $('chosen').textContent=session.chosen?`Adopted ${session.chosen.bits}. Next actual slot: ${bits.length<current.size?bits.length:'complete'}.`:'No plan adopted.';
  const columns=r=>[node('code',r.bits),r.edits,r.gap];
  table('frontier',live?.frontier.map(r=>[...columns(r),button('Adopt',`adopt-${r.bits}`,update(s=>choose(s,r.bits),'Adopted this ring. Mount each physical pulse by hand.'),bits.length===current.size)])??[]);
  table('options',live?.options.map(columns)??[]);
}

function receiver(){
  const current=spec();
  $('docks').replaceChildren(...docks.map(dock=>button(dock,`desk-${dock}`,()=>act(()=>{
    if (!runs.some(r=>r.dock===dock))runs=[...runs,load(session,dock)];active=dock;return `${dock} mounted ${session.seal.id}.`;
  }),!session.seal,active===dock)));
  const run=selected();const result=run?evaluate(session,run):null;
  $('decision').dataset.state=result?.state??'';
  $('decision').textContent=result?`${run.dock} · ${run.source} · ${result.state} · ${result.known} of ${current.size} physical slots measured${result.truth?` · ${current.size-result.truth.missing.length} distinct windows`:''}`:'Seal a complete universal ring to open the microphones.';
  $('read').disabled=!run || run.takes.length>=2;
  $('duty').disabled=result?.known!==current.size;
  $('local-wav').disabled=result?.known!==current.size;
  $('local-csv').disabled=!run?.takes.length;
  const report=dutyReport&&dutyReport.run===run?dutyReport.verdict:null;
  $('duty-note').textContent=report?(report.state!=='Accepted'?`Duty bell waits for an accepted local certificate (${report.state.toLowerCase()} now).`:report.onDuty?`On duty: actual trigger gap ${report.gap} stays within 12.`:`Stand down: actual trigger gap ${report.gap} exceeds 12.`):'';
  table('readings',run?.takes.flatMap(t=>t.rows.map(r=>[r.slot,r.samples?.[0]??'Covered',result.visible.find(w=>w.slot===r.slot)?.code]))??[]);
}

function render(){deck();orders();receiver();}
function blob(data,type){return data instanceof Blob?data:new Blob([data],{type});}
function download(name,data,type){
  const url=URL.createObjectURL(blob(data,type)), link=node('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function reset(next){
  session=next;runs=[];active=null;dutyReport=null;
}
$('ring-size').onchange=e=>act(()=>{reset(newRing(undefined,Number(e.target.value)));return `A new empty ${spec().size}-slot physical ring is mounted.`;});
$('new').onclick=()=>act(()=>{reset(newRing(undefined,session.order));return 'A new empty physical ring is mounted.';});
for(const bit of [0,1]) $(`bit-${bit}`).onclick=update(s=>append(s,bit),'Mounted one actual signed pulse.');
$('seal').onclick=update(sealRing,'Sealed the complete actual ring.');
$('release').onclick=update(release,'Released the plan. Actual pulses remain mounted.');
$('limits').onsubmit=e=>{e.preventDefault();update(s=>setBounds(s,{edits:Number($('edits').value),gap:Number($('gap').value)}),'Applied limits to the actual prefix.')();};
$('read').onclick=()=>act(()=>{runs=runs.map(r=>r.dock===active?read(session,r):r);return 'Read one physical half on this independent head.';});
$('duty').onclick=()=>act(()=>{
  const run=selected();if (!run) return 'Mount a receiving desk first.';
  dutyReport={run,verdict:duty(session,run)};
  return dutyReport.verdict.onDuty?'Duty bell may go on duty.':'Duty bell stays off duty.';
});
$('listen').onclick=async()=>{
  if(player)player.pause();
  const url=URL.createObjectURL(blob(nativeAudio(session),'audio/wav'));player=new Audio(url);
  player.addEventListener('ended',()=>URL.revokeObjectURL(url),{once:true});
  try{await player.play();$('status').textContent='Playing the actual mounted signed pulses.';}
  catch(error){URL.revokeObjectURL(url);$('status').textContent=error.message;}
};
$('archive').onclick=()=>download('loop-original.json',JSON.stringify(archive(session,runs),null,2)+'\n','application/json');
$('old').onclick=()=>$('old-chart').toBlob(png=>download('loop-old.png',png,'image/png'));
$('source-wav').onclick=()=>download('loop-source.wav',nativeAudio(session),'audio/wav');
$('source-csv').onclick=()=>download('loop-windows.csv',originalCsv(session),'text/csv');
$('local-wav').onclick=()=>download('loop-local.wav',stationAudio(session,selected()),'audio/wav');
$('local-csv').onclick=()=>download('loop-local.csv',receivingCsv(session,selected()),'text/csv');
$('open').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if (!file) return;
  if (file.type==='image/png' || file.name.toLowerCase().endsWith('.png')) {$('status').textContent='Old histogram pending actual signed ring and source identity.';return;}
  const text=await file.text();act(()=>{const packet=open(JSON.parse(text));session=packet.session;runs=packet.runs;active=runs.at(-1)?.dock??null;dutyReport=null;return 'Reopened and replayed actual evidence.';});
};
render();
