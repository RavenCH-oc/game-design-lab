import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {rules,play,folder,design} from './game.mjs';
import {read,group,measurements,sum} from './metrics.mjs';
const api=await rules('A');
let routeChecks=0, identical=0, actions=0, games=0;
const maps=read('formal-maps');
for(const record of maps){
  const map=api.core.createInitialState(api.config,record.seed).map;
  const {width,height}=map,key=p=>p.y*width+p.x;
  for(const site of record.cells)for(const team of ['A','B']){
    const start=key(site),goalX=map.spawnPoints[team].x;
    const blocked=new Set([...map.walls.map(key),key(map.spawnPoints[team==='A'?'B':'A'])]);
    const neighbors=p=>[[p%width-1,Math.floor(p/width)],[p%width+1,Math.floor(p/width)],[p%width,Math.floor(p/width)-1],[p%width,Math.floor(p/width)+1]]
      .filter(([x,y])=>x>=0&&x<width&&y>=0&&y<height&&!blocked.has(y*width+x)).map(([x,y])=>y*width+x);
    function bfs(omit){
      const q=[start],parent=new Map([[start,-1]]);
      for(let i=0;i<q.length;i++){
        let at=q[i];
        if(at%width===goalX){
          const path=[];while(at!==-1){path.push(at);at=parent.get(at);}return path.reverse();
        }
        for(const n of neighbors(at))if(n!==omit&&!parent.has(n)){parent.set(n,at);q.push(n);}
      }
      return [];
    }
    const shortest=bfs(-1),pair=site[team].paths;
    assert.equal(shortest.length-1,site[team].shortest);
    // 任何單一必經中途格都會落在這一條最短路上，逐格刪除作獨立可達性檢查。
    assert.equal(pair.length===2,shortest.slice(1,-1).every(p=>bfs(p).length>0));
    for(const path of pair){
      assert.equal(path[0],start);assert.equal(path.at(-1)%width,goalX);
      assert.equal(new Set(path).size,path.length);
      for(let j=1;j<path.length;j++)assert(neighbors(path[j-1]).includes(path[j]));
    }
    if(pair.length===2)assert(!pair[0].slice(1,-1).some(n=>pair[1].includes(n)));
    routeChecks++;
  }
}
const mapBySeed=new Map(maps.map(m=>[m.seed,m]));
const lookup=new Map();
for(const v of design.variants){
  const rows=read('formal-'+v+'-original');lookup.set(v,rows);
  const expected=maps.filter(m=>!v.endsWith('P')||m.available>=2);
  assert.equal(rows.length,sum(expected,m=>m.seed<271065?4:1));
  assert.equal(new Set(rows.map(r=>[r.seed,r.a,r.b].join())).size,rows.length);
  for(const r of rows){
    let prev=null;
    for(const c of r.cycles){
      assert(c.y!==prev);prev=c.y;
      if(v.endsWith('P'))assert(mapBySeed.get(r.seed).cells.some(site=>site.y===c.y&&site.allowed));
      for(const [i,l] of c.legs.entries()){
        assert(l.r>=c.start && (c.end===null||l.r<=c.end));
        if(i)assert(c.legs[i-1].end<=l.r);
      }
    }
    const m=measurements(r);assert(m.instant<=m.risk1&&m.risk1<=m.risk3&&m.risk3<=m.risk5);
    assert.equal(m.firstLegGoal+m.laterGoal,m.points);
    if(m.instant)assert(m.instant<=r.cycles.filter(c=>c.legs[0]?.threat).length);
    assert.equal(r.invalid+r.terrain,0);games++;actions+=sum(Object.values(r.actions));
    if(v.endsWith('P')&&mapBySeed.get(r.seed).cells.every(c=>c.allowed)){
      const original=lookup.get(v[0]).find(z=>z.seed===r.seed&&z.a===r.a&&z.b===r.b);
      const strip=({hash,v,timing,...rest})=>rest;
      assert.deepEqual(strip(r),strip(original));identical++;
    }
  }
}
const samples=[['A',271040],['AP',271040],['B',271008],['C',271002],['CP',271002],['E',271075],['EP',271075],['CP',271084],['EP',271072],['AP',91023]];
for(const [v,seed] of samples){
  const r=play(await rules(v),v,false,seed,'codex','codex',null,{trace:true});
  const prior=lookup.get(v).find(z=>z.seed===seed&&group(z)==='CC');
  if(prior)assert.equal(prior.hash,r.hash);
}
let batchGames=0,allActions=0,unchangedAttacker=0;
for(const split of ['explore','control','formal','confirm']){
  const variants=split==='control'?['A','C','E']:split==='confirm'?['CP','EP']:design.variants;
  const settings=design[split],maps=read(split+'-maps');
  assert.deepEqual(maps.map(m=>m.seed),Array.from({length:settings.self},(_,i)=>settings.start+i));
  for(const v of variants){
    const originals=new Map();
    for(const fixed of ['control','confirm'].includes(split)?[false,true]:[false]){
      const data=read(split+'-'+v+'-'+(fixed?'fixed':'original'));
      const samples=new Set(data.map(r=>[r.seed,r.a,r.b].join('/')));
      for(const m of maps){
        const pairs=['codex/codex'];
        if(m.seed-settings.start<settings.others){pairs.push('codex/attacker','attacker/codex');if(split!=='control')pairs.push('attacker/attacker');}
        if(v.endsWith('P')&&m.available<2)continue;
        for(const p of pairs)assert(samples.delete(m.seed+'/'+p));
      }
      assert.equal(samples.size,0);
      for(const r of data){
        batchGames++;allActions+=sum(Object.values(r.actions));assert.equal(r.terrain+r.invalid,0);
        if(r.a==='attacker'&&r.b==='attacker'){
          if(fixed){assert.equal(originals.get(r.seed),r.hash);unchangedAttacker++;}
          else originals.set(r.seed,r.hash);
        }
      }
    }
  }
}
const result={formalGames:games,formalActions:actions,batchGames,allActions,routeChecks,identical,unchangedAttacker,representativeReplays:samples.length};
writeFileSync(folder+'raw/audit.json',JSON.stringify(result,null,2)+'\n');console.log(result);
