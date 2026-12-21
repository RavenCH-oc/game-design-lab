// 只檢查終點旁的局部困境。沿用開發圖原有的牆，雙方從同一組公開站位接手。
import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { writeFileSync } from 'node:fs';
import { masterBot } from './dist/corner.ts';
const cases = [];
const seeds = { open:[], blocked:[] };
const mode = process.argv[3] || '';
const top = process.argv[4] === 'top';
const extra = process.argv[5] === 'extra';
const y = (n)=>top?10-n:n;
const start = extra?864401:862801;
for (let seed = start; seed < start+350; seed++) {
  const {map} = gs.createInitialState(seed);
  if (map.walls.some(p=>p.x<=1 && y(p.y)>=9)) continue;
  const list = map.walls.some(p=>p.x===1 && p.y===y(8)) ? seeds.blocked : seeds.open;
  if(list.length < 12) list.push(seed);
}
for (const [shape,list] of Object.entries(seeds)) for (const seed of list) for (const seat of [0,1])
for (const lead of [0,1]) for (const kind of ['hard','normal','master']) {
  let state = gs.createInitialState(seed);
  const runner = state.characters[seat], guard = state.characters[1-seat];
  const round = extra?120:66;
  state.round = round;
  state.scores = {A:1,B:1};
  state.scores[runner.team] += lead;
  if (extra) state.scores[guard.team] = 2;
  runner.position = {x:seat ? 9 : 1,y:y(10)};
  guard.position = {x:seat ? 10 : 0,y:y(9)};
  guard.stationaryShots = extra ? 0 : 1;
  runner.hp = extra ? 1 : 2;
  guard.hp = extra ? 3 : 2;
  state.flag = {status:'carried',carrierId:runner.id};
  state.flagIdleRounds = 1;
  state.lastFlagSpawn = state.map.safeFlagCells[0];
  const bot = mode === 'release' ? gs.createBot('master',runner.id) : masterBot(runner.id,gs.getConfig(),0,mode);
  const other = kind === 'master' ? masterBot(guard.id,gs.getConfig()) : gs.createBot(kind,guard.id);
  let result = 'unresolved', collisions = 0, turns = 50, goal = 'none';
  for (let i=0; i<80 && !state.result; i++) {
    const actions = {};
    if (state.characters[seat].position) actions[runner.id]=bot(gs.getCharacterView(state,runner.id));
    if (state.characters[1-seat].position) actions[guard.id]=other(gs.getCharacterView(state,guard.id));
    const next = gs.resolveRound(state,actions);
    state = next.state;
    const score = next.events.find(e=>e.type==='scored');
    if (i<50 && result==='unresolved') {
      if (next.events.some(e=>e.type==='moveBlocked' && e.characterId===runner.id)) collisions++;
      if (score) result='scored';
      else if(state.flag.status!=='carried') result='dropped';
      else if(state.flag.carrierId!==runner.id) result='stolen';
      if (result!=='unresolved') turns=i+1;
    }
    if (score) {
      goal = score.characterId === runner.id ? 'ours' : 'theirs';
      break;
    }
  }
  cases.push({shape,top,seed,seat,lead,kind,result,collisions,turns,goal,time:state.round-round});
}
for(const [key,v] of Object.entries(Object.groupBy(cases,x=>x.shape+'/'+x.kind))) {
  console.log(key,v.length,...['scored','dropped','stolen','unresolved'].map(k=>v.filter(x=>x.result===k).length),'goal',...['ours','theirs','none'].map(k=>v.filter(x=>x.goal===k).length));
}
writeFileSync(process.argv[2],cases.map(x=>JSON.stringify(x)).join('\n')+'\n');
