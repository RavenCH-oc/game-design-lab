import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { loadRules, output, match } from './match.mjs';

const straight = ['up','down','left','right'];
const diagonal = ['upLeft','upRight','downLeft','downRight'];
const directions = [...straight,...diagonal];
const vectors = [[0,-1],[0,1],[-1,0],[1,0],[-1,-1],[1,-1],[-1,1],[1,1]];
const same = (a,b) => a.x === b.x && a.y === b.y;
const shifted = (p,v,n=1) => ({x:p.x+v[0]*n,y:p.y+v[1]*n});
let rayChecks = 0, moveChecks = 0;
for (const variant of ['A','B','C','D']) {
  const rules = await loadRules(variant);
  const {core, geometry, config} = rules;
  const dir = ['B','D'].includes(variant) ? './dist/'+variant+'/' : '../games/ctf/';
  const { shootingDirection, shorteningDirections } = await import(dir+'bots/pathfinding.ts');
  const { legalActions } = await import(dir+'bots/codex/index.ts');
  const initial = core.createInitialState(config,71001);
  const openMap = {...initial.map,walls:[]};
  const scenario = (a,b,map=openMap) => {
    const s = core.createInitialState(config,71001,map);
    s.characters[0].position = a; s.characters[1].position = b;
    return s;
  };
  const shoot = (direction) => ({type:'shoot',direction});
  const move = (direction) => ({type:'move',direction});
  const invalid = result => result.events.some(e=>e.type==='invalidAction');
  const resolve = (s,a,b) => core.resolveRound(s,{A1:a,B1:b},config);
  const from = {x:4,y:4};
  for (const map of [openMap,initial.map,core.createInitialState(config,71002).map]) {
    const geo = geometry.createGeometry(map,config.shootRange);
    const wall = p => map.walls.some(w=>same(w,p));
    const inside = p => p.x>=0 && p.x<map.width && p.y>=0 && p.y<map.height;
    for (const p of geo.cells.filter(p=>!wall(p))) {
      for (const [d,direction] of directions.entries()) {
        const v = vectors[d];
        for (const team of ['A','B']) {
          const foe = map.spawnPoints[core.otherTeam(team)];
          if (same(p,foe)) continue;
          const q = shifted(p,v);
          const pass = cell=>inside(cell)&&!wall(cell)&&!same(cell,foe);
          const can = pass(q) && (d<4 || variant==='D' &&
            pass({x:p.x,y:q.y}) && pass({x:q.x,y:p.y}));
          assert.equal(geo.canMove(p,d,team),can);
          if (inside(q)&&pass(q)) assert.equal(shorteningDirections(p,q,team,map).includes(direction),can);
          moveChecks++;
        }
        if (d>=4 && variant!=='B') continue;
        for (const heat of [0,1,2]) {
          const full = d>=4 || variant==='C' ? 2 : 3;
          const expected = Math.max(1,full-heat);
          const r = core.shootRangeOf({stationaryShots:heat},config);
          let blocked = false;
          for(let n=1;n<=3;n++) {
            const q = shifted(p,v,n);
            if(!inside(q)) break;
            blocked ||= wall(q);
            const visible = !blocked && n<=expected;
            assert.equal(geo.shotsFor(r)[geo.key(p)][geo.key(q)]===d,visible);
            assert.equal(shootingDirection(p,q,map,r)===direction,visible);
            if(!wall(q)){
              const s=scenario(p,q,map);
              s.characters[0].stationaryShots=heat;
              const shot=resolve(s,shoot(direction)).events.find(e=>e.type==='shot');
              assert.equal(shot.range,expected);
              assert.equal(Boolean(shot.hitId),visible);
            }
            rayChecks++;
          }
        }
      }
    }
  }
  // 斜角只檢查斜格、同目的地與交換位置、計分先於受傷。
  const q={x:5,y:5};
  const testMap={...openMap,walls:[{x:5,y:4}]};
  let s=scenario(from,q,testMap);
  const diagonalShot=resolve(s,shoot('downRight'));
  assert.equal(invalid(diagonalShot),variant!=='B');
  if(variant==='B') {
    assert(diagonalShot.events.some(e=>e.type==='damaged'));
    const geo=geometry.createGeometry(testMap,config.shootRange);
    assert(legalActions(s,s.characters[0],geo,config).some(a=>a.type==='shoot'&&a.direction==='downRight'));
    s.characters[0].overheated=true;
    assert(invalid(resolve(s,shoot('downRight'))));
    s.characters[0].overheated=false;
    s.flag={status:'carried',carrierId:'A1'};
    assert(invalid(resolve(s,shoot('downRight'))));
  }
  s=scenario(from,{x:8,y:8},testMap);
  const corner=resolve(s,move('downRight'));
  assert.equal(invalid(corner),variant!=='D');
  assert.deepEqual(corner.state.characters[0].position,from);
  if(variant==='D') {
    s=scenario(from,{x:6,y:4});
    assert(resolve(s,move('downRight'),move('downLeft')).events.filter(e=>e.reason==='sameTarget').length===2);
    s=scenario(from,q);
    assert(resolve(s,move('downRight'),move('upLeft')).events.filter(e=>e.reason==='swap').length===2);
    assert(legalActions(s,s.characters[0],geometry.createGeometry(s.map,3),config).some(a=>a.type==='move'&&a.direction==='downRight'));
    s=scenario(from,{x:5,y:4});
    assert.equal(resolve(s,move('downRight'),move('downLeft')).events.filter(e=>e.type==='moved').length,2);
  }
  s=scenario({x:1,y:4},{x:0,y:3});
  s.flag={status:'carried',carrierId:'A1'};
  const scored=resolve(s,move('left'),shoot('down'));
  assert.equal(scored.state.scores.A,1);
  assert(scored.events.some(e=>e.type==='damaged'));
}
console.log({rayChecks,moveChecks});
const rows = readdirSync(output).filter(f=>/^[ABCD]-(dev|validation)\.jsonl$/.test(f))
  .flatMap(f=>readFileSync(output+f,'utf8').trim().split('\n').map(JSON.parse));
for (const row of rows) {
  assert.equal(row.invalid+row.terrainBlocked,0);
  if(row.botA===row.botB) assert(row.swapReplayVerified);
}
const stock=await loadRules('A');
for (const row of rows.filter(r=>r.variant==='A' && r.seed===71001)) {
  const final=stock.runner.playMatch(row.botA,row.botB,row.seed);
  assert.deepEqual([final.round,final.scores,final.knockdowns,final.result],
    [row.rounds,row.scores,row.kos,{winner:row.winner,reason:row.reason}]);
}
for(const file of readdirSync(output).filter(f=>f.startsWith('trace-'))) {
  const [header,...rounds]=readFileSync(output+file,'utf8').trim().split('\n').map(JSON.parse);
  const row=rows.find(r=>['variant','seed','botA','botB'].every(k=>r[k]===header[k]));
  assert.equal(rounds.length,row.rounds);
  const rules=await loadRules(header.variant);
  assert.equal(match(rules,header.variant,header.seed,header.botA,header.botB).hash,row.hash);
}
console.log('已核對逐場合法性、自我換隊重播及案例重跑',rows.length);
