import {bead,specFor} from './stock.mjs';
import {inspect} from './windows.mjs';
import {plan,score,validBounds} from './orders.mjs';

export const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const word=session=>session.events.map(e=>e.bit).join('');
function signature(record) {
  let hash=2166136261;
  for (const char of JSON.stringify(record)) hash=Math.imul(hash^char.charCodeAt(0),16777619)>>>0;
  return `LC-${hash.toString(16).toUpperCase().padStart(8,'0')}`;
}

export function newRing(lot=globalThis.crypto.randomUUID(),order=4) {
  if (typeof lot!=='string'||lot.length<8) throw new RangeError('Invalid actual ring lot.');
  const spec=specFor(order);
  return {lot,order:spec.order,events:[],limits:{...spec.bounds},chosen:null,seal:null};
}

export function setBounds(session,limits) {
  if (session.seal || !validBounds(limits,specFor(session.order))) throw new RangeError('Invalid current bounds or sealed ring.');
  return {...session,limits:{edits:limits.edits,gap:limits.gap},chosen:null};
}

export function choose(session,bits) {
  const spec=specFor(session.order);
  if (session.events.length<spec.order || session.events.length>=spec.size || session.seal) throw new RangeError(`Set a real first ${spec.order}-slot prefix before adopting.`);
  if (!plan(word(session),session.limits,spec).frontier.some(p=>p.bits===bits)) throw new RangeError('No matching feasible live frontier work order.');
  return {...session,chosen:{bits,prefix:session.events.length}};
}

export function release(session) {
  if (session.seal) throw new RangeError('A sealed ring cannot be changed.');
  return {...session,chosen:null};
}

export function append(session,bit) {
  if (session.seal) throw new RangeError('A sealed ring cannot be changed.');
  const next=bead(session.events.length,bit,specFor(session.order));
  if (session.chosen && String(bit)!==session.chosen.bits[next.slot]) throw new RangeError('Release the plan before placing a different actual pulse.');
  return {...session,events:[...session.events,next]};
}

export function sealRing(session) {
  const spec=specFor(session.order);
  if (session.events.length!==spec.size || session.seal) throw new RangeError('Mount the entire original ring before sealing.');
  const bits=word(session),truth=inspect(bits,spec.order),performance=score(bits,spec);
  if (!truth.universal || performance.edits>session.limits.edits || performance.gap===null || performance.gap>session.limits.gap) throw new RangeError('The real ring does not meet all current window, fee and gap limits.');
  const data={lot:session.lot,events:session.events,bits,truth,performance,limits:session.limits,chosen:session.chosen};
  return {...session,seal:{id:signature(data),...data}};
}

export function replay(saved) {
  const order=saved.order??4;
  const canonical={lot:saved.lot,order,events:saved.events,limits:saved.limits,chosen:saved.chosen??null,seal:saved.seal??null};
  let session=setBounds(newRing(saved.lot,order),saved.limits);
  if (!Array.isArray(saved.events) || (saved.chosen && (!Number.isInteger(saved.chosen.prefix)||saved.chosen.prefix<0||saved.chosen.prefix>saved.events.length))) throw new RangeError('Invalid physical prefix.');
  for (let i=0;i<=saved.events.length;i++) {
    if (saved.chosen?.prefix===i) session=choose(session,saved.chosen.bits);
    if (i<saved.events.length) session=append(session,saved.events[i].bit);
  }
  if (saved.seal) session=sealRing(session);
  if (!equal(session,canonical)) throw new RangeError('Physical rings and seals must replay exactly.');
  return session;
}
