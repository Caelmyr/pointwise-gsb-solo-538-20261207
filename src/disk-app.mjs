import {rate,size} from './stock.mjs';
import {construct,equalExperiment,sourceWaves} from './ring.mjs';
import {pcm16Wav} from './audio.mjs';
import {makeClock} from './inbox.mjs';
import {diskProject} from './archive.mjs';

const $=id=>document.getElementById(id);
function node(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;}
function download(name,data,type){
  const bytes=data instanceof Uint8Array?data:new TextEncoder().encode(data);
  const url=URL.createObjectURL(new Blob([bytes],{type})),link=node('a');
  link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function table(id,rows){
  $(id).replaceChildren(...rows.map(row=>{
    const tr=node('tr');tr.append(...row.map(cell=>{const td=node('td');td.append(cell instanceof Node?cell:document.createTextNode(cell??'—'));return td;}));return tr;
  }));
}
function play(samples,onTime){
  const url=URL.createObjectURL(new Blob([pcm16Wav(samples)],{type:'audio/wav'}));
  const audio=new Audio(url);
  audio.addEventListener('timeupdate',()=>onTime?.(Math.round(audio.currentTime*rate)));
  audio.addEventListener('ended',()=>URL.revokeObjectURL(url),{once:true});
  return audio.play().then(()=>audio).catch(err=>{URL.revokeObjectURL(url);throw err;});
}

export function mountDisk(getSession,setStatus){
  let result=null,experiment=null,player=null;
  const waves=()=>{
    const session=getSession();
    if(session.events.length!==size)throw new RangeError('Mount all sixteen actual slots on the physical ring first.');
    return sourceWaves(session);
  };
  const refresh=()=>{
    const ready=getSession().events.length===size;
    for(const id of ['disk-experiment','disk-build','disk-dev','disk-cost','disk-equal'])$(id).disabled=!ready;
    $('disk-save').disabled=!(ready&&result?.adopted);
  };
  $('disk-experiment').onclick=()=>{
    try{
      const w=waves();
      experiment=equalExperiment(w);
      $('disk-experiment-state').textContent=`All-88 naive ring head 0..7 = [${experiment.headSamples.join(',')}]. Head-0 calibration rewrites only ring samples 0..7 to eight −4000 values; every other sample stays identical.`;
      setStatus('Built the real all-88 naive ring and the head-0 calibration.');
    }catch(err){setStatus(err.message);}
  };
  $('disk-play-naive').onclick=async()=>{
    try{
      if(!experiment)throw new RangeError('Run the equal 88 experiment first.');
      if(player)player.pause();
      player=await play(experiment.naive);
      setStatus('Playing the actual naive equal-beat ring.');
    }catch(err){setStatus(err.message);}
  };
  $('disk-play-head0').onclick=async()=>{
    try{
      if(!experiment)throw new RangeError('Run the equal 88 experiment first.');
      if(player)player.pause();
      player=await play(experiment.head0);
      setStatus('Playing the head-0 calibrated ring; only samples 0..7 changed.');
    }catch(err){setStatus(err.message);}
  };
  $('disk-limits').onsubmit=e=>{
    e.preventDefault();
    try{
      const w=waves();
      const maxDeviation=Number($('disk-dev').value),maxChange=Number($('disk-cost').value);
      if(!Number.isInteger(maxDeviation)||maxDeviation<0)throw new RangeError('Deviation limit must be a non-negative integer sample count.');
      if(!Number.isInteger(maxChange)||maxChange<0)throw new RangeError('Change limit must be a non-negative integer squared-sample budget.');
      const candidate=construct(w,{maxDeviation,maxChange,equalOnly:$('disk-equal').checked});
      if(!candidate.adopted){
        // Tightened to an infeasible work order: keep the previous real sounds.
        setStatus(result?'Tightened limits admit no legal disk: previous adopted sounds retained.':'No legal disk for these limits; nothing adopted.');
        return;
      }
      result=candidate;
      setStatus('Constructed and adopted a nondominated legal quick disk.');
      render();
    }catch(err){setStatus(err.message);}
  };
  const pieceRow=(label,piece,hint)=>{
    const playBtn=node('button','Play');playBtn.className='alt';
    playBtn.onclick=async()=>{try{if(player)player.pause();player=await play(piece.piece,t=>{
      const slot=piece.starts.findIndex((p,s)=>s===piece.starts.length-1||t<piece.starts[s+1]);
      setStatus(`Real sample clock ${t}/${piece.piece.length} · slot ${slot} starts at ${piece.starts[slot]}`);
    });}catch(err){setStatus(err.message);}};
    const wavBtn=node('button','WAV');wavBtn.className='alt';
    wavBtn.onclick=()=>{download(`quick-disk-${label}.wav`,pcm16Wav(piece.piece),'audio/wav');setStatus('Downloaded the real 1408-sample 8 kHz PCM16 mono WAV.');};
    const clockBtn=node('button','Clock');clockBtn.className='alt';
    clockBtn.onclick=()=>{const clock=makeClock(piece.piece,waves(),piece.starts,piece.gaps);download(`quick-disk-${label}-clock.json`,JSON.stringify(clock,null,2)+'\n','application/json');};
    return [label,piece.deviation,piece.cost,(()=>{const span=node('span');span.append(playBtn,wavBtn,clockBtn,node('small',' '+hint));return span;})()];
  };
  const render=()=>{
    refresh();
    if(!result){$('disk-state').textContent='Mount the full ring to construct a quick disk.';table('disk-pieces',[]);table('disk-clock',[]);$('disk-tradeoff').textContent='';return;}
    if(result.conflict&&!result.adopted){$('disk-state').textContent=result.conflict;}
    else $('disk-state').textContent=`Limits: deviation ≤ ${result.limits.maxDeviation} samples · change ≤ ${result.limits.maxChange.toLocaleString()} SSD. ${result.feasible.length} nondominated feasible point(s).`;
    const rows=[];
    if(result.adopted)rows.push(pieceRow('adopted',result.adopted,'keeps tightest beat'));
    if(result.reverse)rows.push(pieceRow('reverse',result.reverse,'keeps truest overlap tails'));
    table('disk-pieces',rows);
    if(result.adopted){
      table('disk-clock',result.adopted.starts.map((p,s)=>[s,p,result.adopted.gaps[s],result.adopted.drives[s]>0?'+4000':'−4000']));
      const same=result.adopted.starts.join()===result.reverse.starts.join();
      $('disk-tradeoff').textContent=same
        ?'Only one legal timing exists on this line: both pieces are the same real WAV.'
        :`Adopted keeps the smallest beat deviation (${result.adopted.deviation} samples) at change ${result.adopted.cost.toLocaleString()}; the reverse piece sacrifices beat accuracy (${result.reverse.deviation} samples) to protect the real overlap tails (change ${result.reverse.cost.toLocaleString()}).`;
    }
  };
  $('disk-save').onclick=()=>{
    try{
      if(!result?.adopted)throw new RangeError('Adopt a legal quick disk before saving the project.');
      download('loop-disk-project.json',JSON.stringify(diskProject(getSession(),result),null,2)+'\n','application/json');
      setStatus('Saved the workshop project with source, both real WAV pieces and clock books.');
    }catch(err){setStatus(err.message);}
  };
  render();
  return {render,reset(){result=null;experiment=null;if(player)player.pause();player=null;render();},get result(){return result;}};
}
