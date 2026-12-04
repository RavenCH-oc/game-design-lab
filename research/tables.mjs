import { readFileSync,writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { output } from './match.mjs';
import { CTF_CONFIG,createInitialState } from '../games/ctf/core/index.ts';

const lines=['# 分組數據與成對比較',''];
const line=(...cells)=>lines.push('| '+cells.join(' | ')+' |');
const table=(headers)=>{ lines.push(''); line(...headers); line(...headers.map(()=> '---')); };
const variants=['A','B','C','D'];
const labels=['Codex 自我','Codex × 攻擊','攻擊自我'];
const group = r=>r.botA!==r.botB ? 1 : r.botA==='codex' ? 0 : 2;
const sum=(rows,f)=>rows.reduce((n,r)=>n+Number(f(r)),0);
const mean=(rows,f)=>sum(rows,f)/rows.length;
const pct=(a,b)=>(100*a/b).toFixed(1)+'%';
const w=(r,side)=>r.winner===side;
const cap=r=>r.rounds>=200;
const zero=r=>r.scores.A+r.scores.B===0;
const gathered={};
function pairedInterval(deltas) {
  let s=197773;
  const next=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);
  const sample=Array.from({length:5000},()=>mean(deltas,()=>deltas[Math.floor(next()*deltas.length)]));
  sample.sort((a,b)=>a-b);
  return [mean(deltas,x=>x),sample[124],sample[4874]].map(x=>x.toFixed(1));
}
for(const split of ['dev','validation']){
  const count=split==='dev'?16:128;
  lines.push('',split==='dev'?'## 探索組':'## 保留驗證組','');
  const groups=variants.flatMap(v=>{
    const data=readFileSync(output+v+'-'+split+'.jsonl','utf8').trim().split('\n').map(JSON.parse);
    assert.equal(data.length,count*4);
    return labels.map((label,i)=>({v,label,rows:data.filter(r=>group(r)===i)}));
  });
  const tables=[
    { headers:['案','對局','場','平手','0:0','平均回合','≥200','進延長','滿250','A勝','B勝'], cells:rs=>[
      rs.length,...[r=>r.winner===null,zero].map(f=>pct(sum(rs,f),rs.length)),mean(rs,r=>r.rounds).toFixed(1),
      ...[cap,r=>r.rounds>200,r=>r.rounds===250,r=>w(r,'A'),r=>w(r,'B')].map(f=>pct(sum(rs,f),rs.length))]},
    { headers:['案','對局','無分段','無倒段','兩者皆無段','有兩者皆無長段的場','重複局面回合','每百回合重複','射擊','命中','命中率','原地追加射擊','擊倒'],cells:rs=>[
      ...['noScore','noKO','quiet'].map(k=>sum(rs,r=>r[k].episodes)),sum(rs,r=>r.quiet.episodes>0),sum(rs,r=>r.repeats),
      (100*sum(rs,r=>r.repeats)/sum(rs,r=>r.rounds)).toFixed(1),
      sum(rs,r=>r.shots),sum(rs,r=>r.hits),pct(sum(rs,r=>r.hits),sum(rs,r=>r.shots)),sum(rs,r=>r.repeatedFire),sum(rs,r=>r.kos.A+r.kos.B)]},
    {headers:['案','對局','撿旗','被擊落旗','得分','持旗回合','未縮短','未縮短率','連5回未進段','僅一條前進方向','前進格全在射線','斜射／命中','成功斜移'],cells:rs=>[
      ...['pickups','lostToHit'].map(k=>sum(rs,r=>r[k])),sum(rs,r=>r.scores.A+r.scores.B),sum(rs,r=>r.carry),sum(rs,r=>r.noAdvance),
      pct(sum(rs,r=>r.noAdvance),sum(rs,r=>r.carry)),sum(rs,r=>r.stuck.episodes),sum(rs,r=>r.narrow),sum(rs,r=>r.exposed),
      sum(rs,r=>r.diagonal)+'／'+sum(rs,r=>r.diagHit),sum(rs,r=>r.diagonalMoves)]},
  ];
  for(const t of tables){table(t.headers);for(const {v,label,rows} of groups)line(v,label,...t.cells(rows));}
  lines.push('','### 同一地圖、同一對陣相對 A 的差值','');
  table(['案','對局','≥200 改短／變長場','≥200 差（百分點）[95% 區間]','平均回合差 [95% 區間]']);
  for(const {v,label,rows} of groups.filter(g=>g.v!=='A')){
    const base=groups.find(g=>g.label===label&&g.v==='A').rows;
    let improved=0,worse=0;
    const deltas=new Map();
    for(const [i,r] of rows.entries()){
      const a=base[i]; assert.deepEqual([a.seed,a.botA,a.botB],[r.seed,r.botA,r.botB]);
      const d=Number(cap(r))-Number(cap(a));
      if(d<0) improved++; if(d>0) worse++;
      if(!deltas.has(r.seed)) deltas.set(r.seed,[]);
      deltas.get(r.seed).push([100*d,r.rounds-a.rounds]);
    }
    const ci=column=>{
      const [m,lo,hi]=pairedInterval([...deltas.values()].map(arr=>mean(arr,v=>v[column])));
      return m+' ['+lo+', '+hi+']';
    };
    line(v,label,improved+'／'+worse,ci(0),ci(1));
  }
  lines.push('','### 混合對局的換邊結果','');
  table(['案','Codex 在 A 勝／負／平','Codex 在 B 勝／負／平','每邊場數']);
  for(const {v,rows} of groups.filter(g=>g.label===labels[1])){
    const rec=side=>{
      const rs=rows.filter(r=>r['bot'+side]==='codex');
      return [sum(rs,r=>r.winner===side),sum(rs,r=>r.winner&&r.winner!==side),sum(rs,r=>!r.winner)].join('／');
    };
    line(v,rec('A'),rec('B'),count);
  }
  gathered[split]=groups.flatMap(g=>g.rows);
}
const self = variant => gathered.validation.filter(r=>r.variant===variant && group(r)===0);
const b = self('B'), c = self('C');
lines.push('','## 保留組補充檢查','');
table(['Codex 自我，C 減 B','差值','95% 區間']);
for (const [label,fn] of [['滿 200 比例（百分點）',r=>100*cap(r)],['平均回合',r=>r.rounds]]) {
  const delta=c.map((row,i)=>{assert.equal(row.seed,b[i].seed);return fn(row)-fn(b[i]);});
  const [m,lo,hi]=pairedInterval(delta);
  line(label,m,lo+' 至 '+hi);
}
const bands=[[],[],[]];
for(const r of self('A')){
  const {map}=createInitialState(CTF_CONFIG,r.seed);
  const gates=Array.from({length:map.height},(_,y)=>!map.walls.some(p=>p.y===y && p.x>=4 && p.x<=6)).filter(Boolean).length;
  bands[gates<=5?0:gates<=7?1:2].push(r);
}
table(['原版中線橫向通道數','地圖','Codex 自我滿 200 場','平手場']);
bands.forEach((rs,i)=>line(['≤5','6–7','≥8'][i],rs.length,sum(rs,cap),sum(rs,r=>!r.winner)));
writeFileSync(output+'tables.md',lines.join('\n')+'\n');
for(const [key,rows] of Object.entries(gathered)){
 console.log(key,'games',rows.length,'action count',sum(rows,r=>r.actions),'invalid',sum(rows,r=>r.invalid),'terrain',sum(rows,r=>r.terrainBlocked));
}
