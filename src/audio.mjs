import {rate,size,width} from './stock.mjs';
import {ringLength} from './ring.mjs';

// Real 8 kHz / mono / PCM16 WAV writer for any frame count. The stock wav()
// in stock.mjs keeps its original 320-sample alignment contract.
export function pcm16Wav(samples){
  const frames=[...samples];
  if(!frames.length||frames.some(v=>!Number.isInteger(v)||v<-32768||v>32767))throw new RangeError('WAV frames must be int16 PCM samples.');
  const out=new Uint8Array(44+frames.length*2),data=new DataView(out.buffer);
  for(const [offset,tag] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']])out.set([...tag].map(c=>c.charCodeAt(0)),offset);
  data.setUint32(4,out.length-8,true);data.setUint32(16,16,true);
  data.setUint16(20,1,true);data.setUint16(22,1,true);data.setUint32(24,rate,true);
  data.setUint32(28,rate*2,true);data.setUint16(32,2,true);data.setUint16(34,16,true);
  data.setUint32(40,frames.length*2,true);
  frames.forEach((v,i)=>data.setInt16(44+2*i,v,true));
  return out;
}

// Chunk-tolerant real WAV reader. Only actual 8kHz mono PCM16 is accepted.
export async function readWav(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const tag=o=>String.fromCharCode(bytes[o],bytes[o+1],bytes[o+2],bytes[o+3]);
  if(bytes.length<44||tag(0)!=='RIFF'||tag(8)!=='WAVE')throw new RangeError('Not a real RIFF/WAVE file.');
  let o=12,fmt=null,dataBytes=null;
  while(o+8<=bytes.length){
    const id=tag(o),len=view.getUint32(o+4,true),body=o+8;
    if(id==='fmt '){
      if(len<16)throw new RangeError('Malformed WAVE format chunk.');
      fmt={tag:view.getUint16(body,true),channels:view.getUint16(body+2,true),rate:view.getUint32(body+4,true),bits:view.getUint16(body+14,true)};
    }else if(id==='data')dataBytes=bytes.subarray(body,body+len);
    o=body+len+(len%2);
  }
  if(!fmt||!dataBytes)throw new RangeError('WAVE file is missing format or data chunks.');
  if(fmt.tag!==1||fmt.channels!==1||fmt.rate!==rate||fmt.bits!==16)throw new RangeError(`Only ${rate} Hz mono PCM16 WAV is accepted.`);
  if(dataBytes.length%2)throw new RangeError('PCM16 data must hold whole frames.');
  const samples=new Int16Array(dataBytes.length/2);
  for(let i=0;i<samples.length;i++)samples[i]=view.getInt16(dataBytes.byteOffset+2*i,true);
  return {format:fmt,samples};
}

export function splitSourceWav(samples){
  if(samples.length!==size*width)throw new RangeError(`A local source WAV must hold exactly ${size*width} samples, not ${samples.length}.`);
  return Array.from({length:size},(_,s)=>Int16Array.from(samples.slice(s*width,(s+1)*width)));
}

export function joinSourceWav(waves){
  const out=new Int16Array(size*width);
  waves.forEach((w,s)=>out.set(w,s*width));
  return out;
}

export function checkRingFrames(samples){
  if(samples.length!==ringLength)throw new RangeError(`A quick disk WAV must hold exactly ${ringLength} samples, not ${samples.length}.`);
  if([...samples].some(v=>!Number.isInteger(v)||v<-32768||v>32767))throw new RangeError('Quick disk contains invalid int16 samples.');
}

// Identity of real source PCM: FNV-1a over the actual 5120 int16 samples.
export function sourceIdentity(waves){
  let hash=2166136261;
  for(const w of waves)for(const v of w){
    hash^=v&255;hash=Math.imul(hash,16777619)>>>0;
    hash^=(v>>>8)&255;hash=Math.imul(hash,16777619)>>>0;
  }
  return `SRC-${hash.toString(16).toUpperCase().padStart(8,'0')}`;
}
