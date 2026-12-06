export const width=320;
export const pulseLength=8;
export const rate=8000;
export const level=4000;
export const docks=Object.freeze(['Direct','Offset','Hood']);
export const specs=Object.freeze({
  4:Object.freeze({order:4,size:16,guide:'0000001000111010',triggers:Object.freeze(['0101','1010','1100']),bounds:Object.freeze({edits:7,gap:10}),flip:Object.freeze([9,13]),hood:13,testRings:Object.freeze(['0000101111010011','0000101110010111'])}),
  5:Object.freeze({order:5,size:32,guide:'00000110010111001011000101011001',triggers:Object.freeze(['01111','01110','11000','10101']),bounds:Object.freeze({edits:10,gap:16}),flip:Object.freeze([23,24]),hood:24,testRings:Object.freeze(['00000110010101101110100010011111','00000110010101101110100100011111'])}),
});
export function specFor(order){const spec=specs[order];if(!spec)throw new RangeError('Unknown physical ring order.');return spec;}
export function specForSize(size){const spec=Object.values(specs).find(candidate=>candidate.size===size);if(!spec)throw new RangeError('Unknown physical ring size.');return spec;}
export const order=specs[4].order;
export const size=specs[4].size;
export const guide=specs[4].guide;
export const triggers=specs[4].triggers;
export const testRings=specs[4].testRings;

export function bead(slot,bit,spec=specs[4]) {
  if (!Number.isInteger(slot) || slot<0 || slot>=spec.size || ![0,1].includes(bit)) throw new RangeError('Invalid physical slot or signed bead.');
  return {slot,kind:bit?'positive':'negative',bit,drive:(bit?1:-1)*level};
}

export function wave(drive) {
  if (![level,-level].includes(drive)) throw new RangeError('Uncalibrated drive.');
  return Array.from({length:width},(_,index)=>{
    if (index<pulseLength) return drive;
    if (index>=240) return 0;
    const phase=(index-pulseLength)%24;
    const decay=(240-index)/240;
    return Math.round(drive*decay*(phase<12?0.7:-0.7));
  });
}

export function infer(raw) {
  if (!Array.isArray(raw) || raw.length!==width || ![level,-level].includes(raw[0]) || raw.slice(0,pulseLength).some(n=>n!==raw[0])) throw new RangeError('No calibrated signed pulse at this slot.');
  if (raw.some(n=>!Number.isInteger(n)||Math.abs(n)>32767)) throw new RangeError('Invalid physical PCM sample.');
  return raw[0]>0?1:0;
}

export function microphone(seal,dock,slot) {
  if (!docks.includes(dock)) throw new RangeError('Unknown receiving head.');
  const spec=specForSize(seal.events.length);
  const physical=seal.events[slot];
  if (!physical || physical.slot!==slot) throw new RangeError('Misaligned physical slot.');
  if (dock==='Hood' && slot===spec.hood) return {slot,samples:null};
  const flip=dock==='Offset' && spec.flip.includes(slot);
  return {slot,samples:wave(physical.drive*(flip?-1:1))};
}

export function wav(samples) {
  if (!Array.isArray(samples) || samples.length%width || samples.some(n=>!Number.isInteger(n)||n<-32768||n>32767)) throw new RangeError('Incomplete signed sample frames.');
  const out=new Uint8Array(44+samples.length*2), data=new DataView(out.buffer);
  for (const [offset,tag] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']]) out.set([...tag].map(c=>c.charCodeAt(0)),offset);
  data.setUint32(4,out.length-8,true); data.setUint32(16,16,true);
  data.setUint16(20,1,true);data.setUint16(22,1,true);data.setUint32(24,rate,true);
  data.setUint32(28,rate*2,true);data.setUint16(32,2,true);data.setUint16(34,16,true);
  data.setUint32(40,samples.length*2,true);
  samples.forEach((sample,i)=>data.setInt16(44+2*i,sample,true));
  return out;
}
