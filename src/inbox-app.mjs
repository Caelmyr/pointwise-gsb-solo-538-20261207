import {rate} from './stock.mjs';
import {readWav,splitSourceWav,sourceIdentity,pcm16Wav} from './audio.mjs';
import {verifyInbox} from './inbox.mjs';
import {inboxArchive,openInboxArchive,openDiskProject} from './archive.mjs';

const $=id=>document.getElementById(id);
const state={localWaves:null,localName:null,candidate:null,clock:null,lastAccepted:null,player:null};

function set(id,msg,ok){const el=$(id);el.textContent=msg;el.dataset.state=ok===undefined?'':ok?'Accepted':'Rejected';}
function node(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;}
function download(name,data,type){
  const bytes=data instanceof Uint8Array?data:new TextEncoder().encode(data);
  const url=URL.createObjectURL(new Blob([bytes],{type})),link=node('a');
  link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function fileBytes(input){
  const f=input.files[0];input.value='';
  if(!f)return null;
  return {name:f.name,bytes:new Uint8Array(await f.arrayBuffer())};
}
function renderSnapshot(){
  if(!state.lastAccepted){set('snapshot-state','Nothing accepted yet.');return;}
  set('snapshot-state',`Held: local source ${state.lastAccepted.sourceId} · received WAV · clock book — verified ${state.lastAccepted.verdict.bits} with deviation ${state.lastAccepted.verdict.deviation} and change ${state.lastAccepted.verdict.change.toLocaleString()}.`,'Accepted');
}

$('local-file').onchange=async()=>{
  try{
    const f=await fileBytes($('local-file'));if(!f)return;
    const parsed=await readWav(f.bytes);
    state.localWaves=splitSourceWav(parsed.samples);
    state.localName=f.name;
    set('local-state',`Installed real local original ${f.name}: ${parsed.samples.length} samples · identity ${sourceIdentity(state.localWaves)}.`,'Accepted');
  }catch(err){state.localWaves=null;set('local-state','Rejected: '+err.message,false);}
};

$('disk-file').onchange=async()=>{
  try{
    const f=await fileBytes($('disk-file'));if(!f)return;
    const parsed=await readWav(f.bytes);
    state.candidate={name:f.name,samples:parsed.samples};
    set('candidate-state',`Read candidate WAV ${f.name}: ${parsed.samples.length} actual samples.`);
  }catch(err){state.candidate=null;set('candidate-state','Rejected WAV: '+err.message,false);}
};
$('clock-file').onchange=async()=>{
  try{
    const f=await fileBytes($('clock-file'));if(!f)return;
    state.clock=JSON.parse(new TextDecoder().decode(f.bytes));
    $('candidate-state').textContent+=` Clock book ${f.name} loaded (not trusted until verified).`;
  }catch(err){state.clock=null;set('candidate-state','Rejected clock book: '+err.message,false);}
};

$('verify').onclick=()=>{
  try{
    if(!state.localWaves)throw new RangeError('Install the local original WAV first.');
    if(!state.candidate)throw new RangeError('Read the received quick disk WAV first.');
    if(!state.clock)throw new RangeError('Read the actual clock book JSON first.');
    const verdict=verifyInbox({localWaves:state.localWaves,receivedSamples:state.candidate.samples,clock:state.clock});
    // Full acceptance replaces the held snapshot; any throw above leaves it untouched.
    state.lastAccepted={
      sourceId:verdict.sourceId,
      sourceWav:(()=>{const merged=new Int16Array(state.localWaves.length*state.localWaves[0].length);state.localWaves.forEach((w,s)=>merged.set(w,s*w.length));return b64(pcm16Wav(merged));})(),
      receivedWav:b64(pcm16Wav(state.candidate.samples)),
      clock:state.clock,
      verdict
    };
    set('verdict',`ACCEPTED ${verdict.bits} · deviation ${verdict.deviation} · change ${verdict.change.toLocaleString()} · 16 heads sample-exact ±4000 · every non-head sample recomputed and matched.`,'Accepted');
    renderDetail(verdict);renderSnapshot();
    $('inbox-status').textContent='The held snapshot now holds this verified reception.';
  }catch(err){
    set('verdict','REJECTED: '+err.message,false);
    $('inbox-status').textContent='Rejected input discarded; the previous verified snapshot (if any) is retained.';
    renderSnapshot();
  }
};
function b64(bytes){let bin='';for(const b of bytes)bin+=String.fromCharCode(b);return btoa(bin);}
function renderDetail(v){
  const rows=[['Source identity',v.sourceId],['Recovered order',v.bits],['Max deviation',v.deviation],['Change SSD',v.change.toLocaleString()],
    ['Starts',v.starts.join(', ')],['Gaps',v.gaps.join(', ')]];
  $('verdict-detail').replaceChildren(...rows.map(([k,val])=>{const tr=node('tr');tr.append(node('td',k),node('td',String(val)));return tr;}));
}

$('play-candidate').onclick=async()=>{
  try{
    if(!state.candidate)throw new RangeError('Read a candidate WAV first.');
    if(state.player)state.player.pause();
    const url=URL.createObjectURL(new Blob([pcm16Wav(state.candidate.samples)],{type:'audio/wav'}));
    const audio=new Audio(url);
    audio.addEventListener('timeupdate',()=>{
      const t=Math.round(audio.currentTime*rate);
      const starts=state.clock?.starts;
      const slot=starts?starts.reduce((acc,p,s)=>t>=p?s:acc,0):'?';
      $('inbox-status').textContent=`Playing real PCM · sample clock ${t}/${state.candidate.samples.length}${starts?` · slot ${slot} (starts ${starts[slot]})`:''}`;
    });
    audio.addEventListener('ended',()=>URL.revokeObjectURL(url),{once:true});
    await audio.play();state.player=audio;
  }catch(err){$('inbox-status').textContent=err.message;}
};

$('save-inbox').onclick=()=>{
  try{
    if(!state.lastAccepted)throw new RangeError('Verify a reception before downloading the inbox archive.');
    download('loop-inbox-archive.json',JSON.stringify(inboxArchive(state.lastAccepted),null,2)+'\n','application/json');
    $('inbox-status').textContent='Downloaded the independent three-original inbox archive.';
  }catch(err){$('inbox-status').textContent=err.message;}
};

$('open-inbox').onchange=async()=>{
  const f=$('open-inbox').files[0];$('open-inbox').value='';if(!f)return;
  try{
    const record=JSON.parse(await f.text());
    if(record?.schema==='loop-cabinet/disk/1'){
      // A workshop project can also cold-open here: its stored pieces are
      // re-read and re-verified from raw PCM exactly like an inbox archive.
      const reopened=await openDiskProject(record);
      const wav=reopened.stored.adopted.samples;
      const verdict=verifyInbox({localWaves:reopened.waves,receivedSamples:Int16Array.from(wav),clock:reopened.stored.adopted.clock});
      state.localWaves=reopened.waves;
      state.candidate={name:'project-adopted.wav',samples:Int16Array.from(wav)};
      state.clock=reopened.stored.adopted.clock;
      state.lastAccepted={sourceId:verdict.sourceId,sourceWav:record.sourceWav,receivedWav:record.adopted.wav,clock:state.clock,verdict};
      set('local-state',`Recovered source from project: identity ${verdict.sourceId}.`,'Accepted');
      set('candidate-state','Recovered adopted disk WAV and clock book from project.','Accepted');
      set('verdict',`Cold project reopen ACCEPTED ${verdict.bits}.`,'Accepted');
      renderDetail(verdict);renderSnapshot();$('inbox-status').textContent='Project cold-open recomputed everything from actual PCM.';
      return;
    }
    const {verdict,snapshot}=await openInboxArchive(record);
    const local=await readWav(Uint8Array.from(atob(snapshot.sourceWav),c=>c.charCodeAt(0)));
    state.localWaves=splitSourceWav(local.samples);
    const got=await readWav(Uint8Array.from(atob(snapshot.receivedWav),c=>c.charCodeAt(0)));
    state.candidate={name:'cold-open.wav',samples:got.samples};
    state.clock=snapshot.clock;
    state.lastAccepted={...snapshot,verdict};
    set('local-state',`Cold-open local original reinstalled: identity ${verdict.sourceId}.`,'Accepted');
    set('candidate-state','Cold-open received WAV and clock book re-read from the three originals.','Accepted');
    set('verdict',`Cold reopen ACCEPTED ${verdict.bits} after full re-verification.`,'Accepted');
    renderDetail(verdict);renderSnapshot();$('inbox-status').textContent='No accepted cache was used; every sample was checked again.';
  }catch(err){
    $('inbox-status').textContent='Cold open rejected: '+err.message;
  }
};
renderSnapshot();
