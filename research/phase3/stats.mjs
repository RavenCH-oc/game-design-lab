import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {measurements,aggregate,contrast,signatures,fmt,pct,mean,median,sum,group} from '../phase2/metrics.mjs';
import {dir,variants} from './game.mjs';
export function read(name){return gunzipSync(readFileSync(dir+'raw/'+name+'.jsonl.gz')).toString().trim().split('\n').map(JSON.parse);}
const labels={CC:'Codex 自我',CT:'Codex × 攻擊型',TT:'攻擊型自我'};
const lines=['# 第三輪逐組統計','',
  'CC 為 Codex 自我，CT 為混合換邊，TT 為攻擊型自我。EP 即 E+P。區間使用同種子叢集重抽 2,000 次，混合兩座位一起重抽。'];
const section=x=>lines.push('','## '+x,'');
const row=(...x)=>lines.push('| '+x.join(' | ')+' |');
const table=(...x)=>{lines.push('');row(...x);row(...x.map(()=> '---'));};
const nrate=(n,d)=>n+'/'+d+'（'+(d?pct(n,d)+'%':'—')+'）';
const rr=(n,m)=>n+'／'+fmt(n/m.games)+'／'+pct(n,m.rounds);
const range=x=>fmt(x[0])+' ['+fmt(x[1])+', '+fmt(x[2])+']';
const formal=Object.fromEntries(variants.map(v=>[v,read('formal-'+v)]));
function subsets(fn){
  for(const g of Object.keys(labels))for(const v of variants){
    const rows=formal[v].filter(r=>group(r)===g);fn(g,v,rows,aggregate(rows));
  }
}
section('對局長度、勝負與持旗');
table('組','案','場','平手','0:0','回合總數','平均／中位','≥200','250','A／B 勝數','首拾者送回','即撿即掉','未前進／持旗','封鎖／持旗');
subsets((g,v,rs,m)=>row(g,v,m.games,nrate(m.draw,m.games),nrate(m.zero,m.games),m.rounds,fmt(m.rounds/m.games)+'／'+median(rs.map(x=>x.rounds)),
  nrate(m.cap,m.games),nrate(m.full,m.games),m.sideA+'／'+m.sideB,nrate(m.firstGoal,m.first),nrate(m.instant,m.first),nrate(m.stalled,m.carry),nrate(m.covered,m.carry)));
section('冷場、碰撞與交火');
lines.push('冷場以整個達門檻的無分、無擊倒區段計算。各門檻分別計，彼此可重疊。以下「總／場／百回」是總數、每場及每百回。');
table('組','案','冷場段 10/20/30','每場冷場段','每百回冷場段','冷場總回 10/20/30','冷場占比%','重訪 總／場／百回','射擊 總／場／百回','命中／槍','傷害 總／場／百回','擊倒 總／場／百回','互殺／30回內再發','連空段／槍','受阻／同格回合');
subsets((g,v,rs,m)=>{
  const vals=p=>[10,20,30].map(k=>m[p+k]), counts=vals('q');
  row(g,v,counts.join('/'),counts.map(x=>fmt(x/m.games)).join('/'),counts.map(x=>pct(x,m.rounds)).join('/'),vals('qr').join('/'),
    vals('qr').map(n=>pct(n,m.rounds)).join('/'),rr(m.repeats,m),rr(m.shots,m),nrate(m.hits,m.shots),rr(m.damage,m),rr(m.ko,m),
    m.mutual+'／'+m.mutualRepeat,m.missRuns+'／'+m.missShots,m.blocked+'／'+m.sameTarget/2);
});
section('投擲與原地放旗');
lines.push('投後交戰追蹤最多五回合，遇同旗再投、得分或重抽結束。長時間未撿指十回合內未撿且有完整觀察；快速重抽另算。己／敵路程以投擲者視角表示，正值是縮短。');
table('組','案','投擲總／場／百回','投／持旗','上／下／左／右','1格／2格','己／敵平均縮短','自撿／敵撿／即被撿','重抽／未完成','十回未撿','交火／命中／擊倒','擲後破牆','首擲者／對手最後送回週期','有投旗週期／重投週期／最大','投／原地放');
subsets((g,v,rs,m)=>{
  const ts=rs.flatMap(r=>r.throws);
  const cycle=rs.flatMap(r=>r.cycles.filter(c=>c.throws).map(c=>[c,r.throws.find(t=>r.cycles[t.cycle]===c)]));
  const delta=(t,self)=>{const i=t.id[0]==='A'?0:1,j=self?i:1-i;return t.before[j]-t.after[j];};
  row(g,v,rr(ts.length,m),nrate(ts.length,m.carry),['up','down','left','right'].map(d=>ts.filter(t=>t.d===d).length).join('/'),
    [1,2].map(k=>ts.filter(t=>t.steps===k).length).join('/'),[true,false].map(x=>fmt(mean(ts.map(t=>delta(t,x))))).join('/'),
    [t=>t.next===t.id,t=>!!t.next?.endsWith('1')&&t.next!==t.id,t=>t.nextRound===t.r&&t.next!==t.id&&!!t.next?.endsWith('1')].map(f=>nrate(sum(ts,f),ts.length)).join('／'),
    [t=>t.next==='reroll',t=>!t.next].map(f=>sum(ts,f)).join('/'),
    sum(rs,r=>r.throws.filter(t=>(t.nextRound??r.rounds)-t.r>=10 && !(t.next?.endsWith('1')&&t.nextRound-t.r===10)).length),
    ['fire','hit','ko'].map(k=>sum(ts,t=>t[k])).join('/'),sum(ts,t=>t.breaks),
    [sum(cycle,([c,t])=>c.result===t.id),sum(cycle,([c,t])=>c.result.endsWith('1')&&c.result!==t.id)].join('/'),
    [cycle.length,sum(cycle,([c])=>c.throws>1),Math.max(0,...cycle.map(([c])=>c.throws))].join('/'),
    ts.length+'／'+sum(rs,r=>r.drops));
});
section('破牆後的路線、利用及射擊');
lines.push('純破牆指移除此格後也不會打中對手的實際牆命中。射線使用量取後續射出的子彈曾走過破牆格，每發只歸到第一個經過的破牆格。路程收益以破牆回合開始位置計算。雙破同回視為同一個差值，故事件層彙總有重疊。');
table('組','案','選牆／初牆','破壞／可破','破壞每場','純破牆／另可打人','隱藏／預告／落地／持旗','任一方回家縮短／增最短第一步','射手方／對手方平均回家縮短','有走過牆格／破壞','進格次數','經新射線的槍／命中','無經過且無新射線');
subsets((g,v,rs,m)=>{
  const walls=rs.flatMap(r=>r.walls), was=sum(rs,r=>r.wallShots),miss=sum(rs,r=>r.collateralWallShots);
  const delta=own=>fmt(mean(walls.flatMap(w=>w.gains.filter(x=>w.by.includes(x.id)===own).map(x=>x.home))));
  row(g,v,nrate(sum(rs,r=>r.initialBreakable),sum(rs,r=>r.totalWalls)),nrate(walls.length,sum(rs,r=>r.initialBreakable)),fmt(walls.length/m.games),
    (was-miss)+'／'+miss,['hidden','announced','onGround','carried'].map(p=>sum(walls,w=>w.phase===p)).join('/'),
    sum(walls,w=>w.gains.some(x=>x.home>0))+'／'+sum(walls,w=>w.forwardGain.some(x=>x>0)),
    delta(true)+'／'+delta(false),nrate(sum(walls,w=>w.walks>0),walls.length),sum(rs,r=>r.wallMoves),
    sum(rs,r=>r.newLines)+'／'+sum(rs,r=>r.newHits),sum(walls,w=>!w.walks&&!w.rays));
});
section('首分、後續站位與翻盤');
table('組','案','首得分者勝／有得分場','首拾者勝／有撿旗場','領先方獲下一分','1:0翻盤','2:0翻盤','2:1翻盤','得分後候選距離 得分方／對方','公布旗位距離 得分方／對方','公布時HP 得分方／對方','追擊遠離中線／有追擊分','滯後追擊回合');
subsets((g,v,rs,m)=>{
  const withGoals=rs.filter(r=>r.points.length);
  const points=rs.flatMap(r=>r.points), next=points.filter(p=>p.next);
  const leading=p=>p.before.A===p.before.B?null:p.before.A>p.before.B?'A':'B';
  const lead=points.filter(p=>leading(p));
  const flip=k=>{const xs=rs.filter(r=>r.milestones[k]);return nrate(sum(xs,r=>r.winner===r.milestones[k]),xs.length);};
  const average=(xs,field)=>[0,1].map(i=>fmt(mean(xs.map(x=>field(x)[i]).filter(x=>x!==null)))).join('／');
  const chased=points.filter(p=>p.chase.length);
  row(g,v,nrate(sum(withGoals,r=>r.points[0].team===r.winner),withGoals.length),nrate(m.winFirst,m.pickedGame),
    nrate(sum(lead,p=>leading(p)===p.team),lead.length),...['1:0','2:0','2:1'].map(flip),
    average(points,p=>p.candidate),average(next,p=>p.next.distance),average(next,p=>p.next.hp),
    nrate(sum(chased,p=>p.chase.some(x=>x.away&&x.forward)),chased.length),
    sum(chased,p=>sum(p.chase,x=>x.late&&x.forward)));
});
table('混合案','首分 Codex 勝／場','首分攻擊型 勝／場');
for(const v of variants){
  const mixed=formal[v].filter(r=>group(r)==='CT'&&r.points.length);
  const stats=who=>{
    const rs=mixed.filter(r=>r[r.points[0].team==='A'?'a':'b']===who);
    return nrate(sum(rs,r=>r.winner===r.points[0].team),rs.length);
  };
  row(v,stats('codex'),stats('attacker'));
}
section('換邊、合法性與耗時');
table('組','案','Codex 坐 A 勝／負／平','Codex 坐 B 勝／負／平','非法／地形受阻','Codex 平均／最大 ms','攻擊型 平均／最大 ms');
subsets((g,v,rs,m)=>{
  const side=t=>g==='CT'?[sum(rs,r=>r[t==='A'?'a':'b']==='codex'&&r.winner===t),sum(rs,r=>r[t==='A'?'a':'b']==='codex'&&r.winner&&r.winner!==t),sum(rs,r=>r[t==='A'?'a':'b']==='codex'&&!r.winner)].join('/'):'—';
  const time=(a,b,c)=>fmt(sum(rs,r=>r.timing[a])/sum(rs,r=>r.timing[b]),2)+'／'+fmt(Math.max(...rs.map(r=>r.timing[c])),2);
  row(g,v,side('A'),side('B'),m.invalid+'／'+m.terrain,time('sum','n','max'),time('attackerSum','attackerN','attackerMax'));
});
section('成對差值與因子交互作用');
Object.assign(signatures,{draw:['draw','games',100],ko:['ko','rounds',100]});
const tests=[['T','EP'],['W','EP'],['TW','EP'],['TW','T'],['TW','W'],['TW','T','W','EP']];
const cols=['rounds','cap','draw','cold','goal','stall','block','fire','ko'];
table('組','差值','回合','≥200 百分點','平手百分點','冷場百分點','首拾轉換百分點','未前進百分點','全封鎖百分點','每百回射擊','每百回擊倒');
for(const g of Object.keys(labels)) for(const labels of tests){
  const rs=labels.map(v=>formal[v].filter(r=>group(r)===g).map(r=>({...r,metric:measurements(r)})));
  row(g,labels.length===4?'TW−T−W+EP':labels.join('−'),...cols.map(k=>range(contrast(rs,labels.length===4?[1,-1,-1,1]:[1,-1],k))));
}
section('機制採用者與地圖保留程度');
table('組','案','Codex／攻擊型投擲','有破牆局','全可破牆皆拆局','全牆剩餘比例','任一方離目標更近（破牆事件）','投→破→原人撿→同旗得分次數');
subsets((g,v,rs,m)=>{
  const actor=(r,id)=>id==='A1'?r.a:r.b;
  const ts=id=>sum(rs,r=>sum(r.throws,t=>actor(r,t.id)===id));
  const combos=sum(rs,r=>sum(r.throws,t=>t.next===t.id&&r.cycles[t.cycle].result===t.id&&
    r.walls.some(w=>w.r>t.r&&w.r<t.nextRound&&w.by.includes(t.id))));
  row(g,v,ts('codex')+'／'+ts('attacker'),sum(rs,r=>r.walls.length>0),
    sum(rs,r=>r.initialBreakable>0&&r.walls.length===r.initialBreakable),
    nrate(sum(rs,r=>r.totalWalls-r.walls.length),sum(rs,r=>r.totalWalls)),
    sum(rs,r=>sum(r.walls,w=>w.gains.some(x=>x.approach>0))),combos);
});
section('探索組');
table('案','場','≥200','投擲','破牆','非法');
for(const v of variants){const xs=read('explore-'+v);row(v,xs.length,sum(xs,r=>r.rounds>=200),sum(xs,r=>r.throws.length),sum(xs,r=>r.walls.length),sum(xs,r=>r.invalid));}
writeFileSync(dir+'tables.md',lines.join('\n')+'\n');
