import {docks,guide,order,size,triggers} from './stock.mjs';
import {inspect} from './windows.mjs';
import {plan,score} from './orders.mjs';
import {append,choose,newRing,release,sealRing,setBounds,word} from './journal.mjs';
import {evaluate,load,read} from './receiver.mjs';
import {archive,nativeAudio,open,originalCsv,pngCounts,receivingCsv,stationAudio} from './archive.mjs';
import {mountDisk} from './disk-app.mjs';

const $=id=>document.getElementById(id);
let session=newRing(),runs=[],active=null,player=null;
const selected=()=>runs.find(r=>r.dock===active);
const disk=mountDisk(()=>session,msg=>{$('status').textContent=msg;});
$('guide').textContent=guide;$('triggers').textContent=triggers.join(', ');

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
  const ctx=$('old-chart').getContext('2d');
  ctx.fillStyle='#f7f3fa';ctx.fillRect(0,0,320,128);
  ctx.fillStyle='#3f3650';ctx.font='10px system-ui,sans-serif';ctx.textAlign='center';ctx.fillText('Old three-slot histogram',160,16);
  const scale=counts.length?Math.max(4,...counts):4;
  for(let i=0;i<8;i++){
    const start=19+i*39,h=69*(counts[i]??0)/scale;
    ctx.fillStyle='#71449a';ctx.fillRect(start,98-h,24,h);
    ctx.fillStyle='#3f3650';ctx.fillText(i.toString(2).padStart(3,'0'),start+12,114);
    if(counts.length)ctx.fillText(String(counts[i]),start+12,93-h);
  }
}

function deck(){
  const bits=word(session),complete=bits.length===size;
  const truth=complete?inspect(bits,order):null;
  const measure=complete?score(bits):null;
  $('lot').textContent=session.seal?.id??`Lot ${session.lot.slice(0,8)}`;
  $('deck-state').textContent=`${bits.length} of ${size} physical slots mounted`;
  $('slots').replaceChildren(...Array.from({length:size},(_,slot)=>{
    const el=node('div',undefined,`slot-${slot}`);el.className='slot';
    if (bits[slot]!==undefined) el.dataset.bit=bits[slot];else if (slot===bits.length) el.dataset.next='';
    el.append(node('small',String(slot)),node('b',bits[slot]===undefined?'·':bits[slot]==='1'?'+':'−'));return el;
  }));
  for(const bit of [0,1]) $(`bit-${bit}`).disabled=complete || (session.chosen!==null && session.chosen.bits[bits.length]!==String(bit));
  $('seal').disabled=!truth?.universal || !!session.seal || measure.edits>session.limits.edits || measure.gap>session.limits.gap;
  $('listen').disabled=!bits.length;
  $('source-wav').disabled=!bits.length;
  $('old').disabled=!complete;
  $('source-metric').textContent=truth?`${size-truth.missing.length} distinct windows · fee ${measure.edits} · trigger gap ${measure.gap??'unavailable'}${truth.missing.length?` · missing ${truth.missing.join(', ')} · repeated ${truth.duplicate.join(', ')}`:''}`:'The window report opens when the real ring is closed.';
  table('windows',truth?.windows.map(w=>[w.slot,node('code',w.code),w.wrap?'Yes':'No'])??[]);
  chart(complete?pngCounts(session):[]);
}

function orders(){
  $('edits').value=session.limits.edits;$('gap').value=session.limits.gap;
  $('apply').disabled=!!session.seal;
  $('release').disabled=!session.chosen || !!session.seal;
  const bits=word(session),current=bits.length>=order?plan(bits,session.limits):null;
  $('options-state').textContent=current?(current.options.length?`${current.options.length} feasible rings of ${current.examined} physical completions.`:`No feasible continuation among ${current.examined} complete rings. Actual slots remain mounted.`):'Mount four actual pulses to plan from a real prefix.';
  $('chosen').textContent=session.chosen?`Adopted ${session.chosen.bits}. Next actual slot: ${bits.length<size?bits.length:'complete'}.`:'No plan adopted.';
  const columns=r=>[node('code',r.bits),r.edits,r.gap];
  table('frontier',current?.frontier.map(r=>[...columns(r),button('Adopt',`adopt-${r.bits}`,update(s=>choose(s,r.bits),'Adopted this ring. Mount each physical pulse by hand.'),bits.length===size)])??[]);
  table('options',current?.options.map(columns)??[]);
}

function receiver(){
  $('docks').replaceChildren(...docks.map(dock=>button(dock,`desk-${dock}`,()=>act(()=>{
    if (!runs.some(r=>r.dock===dock))runs=[...runs,load(session,dock)];active=dock;return `${dock} mounted ${session.seal.id}.`;
  }),!session.seal,active===dock)));
  const run=selected();const result=run?evaluate(session,run):null;
  $('decision').dataset.state=result?.state??'';
  $('decision').textContent=result?`${run.dock} · ${run.source} · ${result.state} · ${result.known} of ${size} physical slots measured${result.truth?` · ${size-result.truth.missing.length} distinct windows`:''}`:'Seal a complete universal ring to open the microphones.';
  $('read').disabled=!run || run.takes.length>=2;
  $('local-wav').disabled=result?.known!==size;
  $('local-csv').disabled=!run?.takes.length;
  table('readings',run?.takes.flatMap(t=>t.rows.map(r=>[r.slot,r.samples?.[0]??'Covered',result.visible.find(w=>w.slot===r.slot)?.code]))??[]);
}

function render(){deck();orders();receiver();disk.render();}
function blob(data,type){return data instanceof Blob?data:new Blob([data],{type});}
function download(name,data,type){
  const url=URL.createObjectURL(blob(data,type)), link=node('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('new').onclick=()=>act(()=>{session=newRing();runs=[];active=null;disk.reset();return 'A new empty physical ring is mounted.';});
for(const bit of [0,1]) $(`bit-${bit}`).onclick=update(s=>{const next=append(s,bit);disk.reset();return next;},'Mounted one actual signed pulse.');
$('seal').onclick=update(sealRing,'Sealed the complete actual ring.');
$('release').onclick=update(release,'Released the plan. Actual pulses remain mounted.');
$('limits').onsubmit=e=>{e.preventDefault();update(s=>setBounds(s,{edits:Number($('edits').value),gap:Number($('gap').value)}),'Applied limits to the actual prefix.')();};
$('read').onclick=()=>act(()=>{runs=runs.map(r=>r.dock===active?read(session,r):r);return 'Read one physical half on this independent head.';});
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
  const text=await file.text();act(()=>{const packet=open(JSON.parse(text));session=packet.session;runs=packet.runs;active=runs.at(-1)?.dock??null;disk.reset();return 'Reopened and replayed actual evidence.';});
};
render();
