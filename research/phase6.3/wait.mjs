import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { make } from './run.mjs';
import { trace, masterBot } from './dist/trace.ts';
import { actionOf, arena } from '../../games/ctf/phase62/arena.ts';
import { plans } from '../../games/ctf/phase62/tactics.ts';
import { finish } from '../../games/ctf/phase62/route.ts';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const config = gs.getConfig();
const gap = (a,b) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
const act = (bot,s,c) => c.position ? bot(gs.getCharacterView(s,c.id)) : undefined;
const mean = (a,p) => a.reduce((v,x,i)=>v+x*p[i],0);
function describe(g,t) {
  const {n,stage,otherStage,base,pay} = t;
  const ours = plans(g,g.us,g.them);
  const actions = t.moves.map((m,i)=>{
    const parts = t.replies.map(r=>{
      const z = g.resolve(n,m,r);
      const d = g.them.path[z.foe.pos].dist[n.flag] - (g.us.path[z.me.pos].dist[n.flag] || 2);
      const safe = ours.escape(z.me,z.foe);
      return z.owner ? [safe,-2.4*g.us.path[z.me.pos].home,safe>75 ? 1.3*(otherStage[z.foe.pos]-stage[z.me.pos]) : 0] :
        [7*d,11*Math.min(2,d),+(!z.delay && gap(g.cells[z.me.pos],g.cells[n.flag])===1)*28];
    });
    const avg = mean(pay[i],base);
    return {action:actionOf(m),parts:[0,1,2].map(k=>mean(parts.map(v=>v[k]),base)),
      avg, floor:0.6*avg+0.4*Math.min(...pay[i]), p:t.p[i]};
  });
  return {n,near:t.near,expand:t.expand,actions,replies:t.replies.map((r,i)=>[actionOf(r),base[i]])};
}

// 從同一局面強制第一步，後續兩方一律用新記憶，觀察到任一方首次得分或 40 回合。
function follow(begin,i,first,kind) {
  const bots = begin.characters.map((c,k)=>make(k===i?'original':kind,c.id));
  const team = begin.characters[i].team;
  let s=begin, stolen=false, ko=false;
  for (let r=1;r<=40 && !s.result;r++) {
    const actions = {};
    for (const [k,c] of s.characters.entries()) if (c.position)
      actions[c.id] = k===i && r===1 ? first : act(bots[k],s,c);
    const {state,events} = gs.resolveRound(s,actions);
    s=state;
    assert(!events.some(e=>e.type==='invalidAction'));
    stolen ||= events.some(e=>e.type==='flagDropped' && e.characterId[0]===team && e.reason!=='dropped');
    ko ||= !s.characters[i].position;
    const point = events.find(e=>e.type==='scored');
    if (point) return {point:point.characterId[0]===team ? 1 : -1,r,stolen,ko};
  }
  return {point:0,r:null,stolen,ko};
}

const rows = [];
const start = Number(process.argv[6] ?? 890001);
let examples = 0;
const [out='wait.json',bot='original',count='32'] = process.argv.slice(2);
for (const kind of ['direct','cover','armed','hard']) for (let seed=start;seed<start+Number(count);seed++) for (const i of [0,1]) {
  let s=gs.createInitialState(seed);
  const mine = s.characters[i];
  const g=arena(s.map,config,mine.team);
  const bots=s.characters.map((c,k)=>k!==i ? make(kind,c.id) : bot==='original' ? masterBot(c.id,config) : make(bot,c.id));
  let prev;
  while (!s.result) {
    const n=g.read(s), f=s.flag.position;
    const actions={};
    for (const [k,c] of s.characters.entries()) if (c.position) actions[c.id]=act(bots[k],s,c);
    const claim = f && !n.me.down && g.us.path[n.me.pos].moves.find(m=>m.to===n.flag);
    const far = claim && (process.argv[5] !== 'live' || !n.foe.down) && gap(f,g.cells[n.foe.pos])>=4 && gap(g.cells[n.me.pos],g.cells[n.foe.pos])>4;
    const {state,events}=gs.resolveRound(s,actions);
    if (far) {
      const safe = !!finish(g,{...n,me:{...n.me,pos:n.flag}},[],0,1);
      const wait = !events.some(e=>e.type==='flagPickedUp' && e.characterId===mine.id);
      if (prev?.wait && prev.round+prev.streak===s.round+1) { if (wait) prev.streak++; }
      else {
        prev={seed,kind,i,round:s.round+1,down:n.foe.down,wait,safe,streak:0};
        rows.push(prev);
      }
      if (prev.round===s.round+1 && wait) {
        prev.streak=1;
        if (bot==='original') {
          const side = g.us.path[n.me.pos].moves.find(m=>m.to!==n.flag);
          prev.results = {};
          for (const [k,a] of Object.entries({take:actionOf(claim),stay:{type:'stay'},move:side && actionOf(side),
            shoot: !n.me.cold && {type:'shoot',direction:g.cells[n.foe.pos].x>=f.x?'right':'left'}}))
            if (a) prev.results[k]=follow(s,i,a,kind);
          if (safe && !n.foe.down && examples++<3) prev.trace=describe(g,trace);
        }
      }
    }
    if (!far || !prev?.wait || events.some(e=>e.type==='flagPickedUp')) prev=undefined;
    s=state;
  }
}
writeFileSync(out,JSON.stringify(rows)+'\n');
for (const safe of [true,false]) {
  const cases=rows.filter(r=>r.safe===safe);
  const delayed=cases.filter(r=>r.wait);
  console.log({safe,n:cases.length,delayed:delayed.length,multi:delayed.filter(r=>r.streak>=2).length});
  for (const k of ['take','stay','move','shoot']) {
    const a=delayed.map(r=>r.results?.[k]).filter(Boolean), win=a.filter(x=>x.point===1);
    if (a.length) console.log(k,a.length,win.length,win.reduce((v,x)=>v+x.r,0)/win.length,a.filter(x=>x.stolen).length,a.filter(x=>x.ko).length);
  }
}
