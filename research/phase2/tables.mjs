import {writeFileSync} from 'node:fs';
import {design,folder,dirs} from './game.mjs';
import {read,sum,fmt,mean,median,rawPct,pct,measurements,aggregate,group,contrast} from './metrics.mjs';
const variants=design.variants, groups=['CC','CT','TT'];
const lines=['# 第二輪詳細數據','', '驗證種子 271001–271128。CC 為 Codex 自我、CT 為混合換邊、TT 為攻擊型自我。AP、CP、EP 分別為 A+P、C+P、E+P。原始數據以「分子/分母（%）」或總次數呈現。時間單位為回合，耗時為毫秒。'];
const h=t=>lines.push('','## '+t,'');
const table=(cols)=>{lines.push('','| '+cols.join(' | ')+' |','| '+cols.map(()=> '---').join(' | ')+' |');};
const line=(...xs)=>lines.push('| '+xs.join(' | ')+' |');
const main=Object.fromEntries(variants.map(v=>[v,read('formal-'+v+'-original')]));
for(const rows of Object.values(main))for(const r of rows)r.metric=measurements(r);
function each(fn){for(const g of groups)for(const v of variants){const rows=main[v].filter(r=>group(r)===g);fn(g,v,rows,aggregate(rows));}}
const ci=x=>fmt(x[0])+' ['+fmt(x[1])+', '+fmt(x[2])+']';
h('勝負與回合');
table(['組','案','場','平手','0:0','總回合','平均／中位','≥200','250','A勝','B勝']);
each((g,v,rs,m)=>line(g,v,m.games,rawPct(m.draw,m.games),rawPct(m.zero,m.games),m.rounds,fmt(m.rounds/m.games)+'／'+median(rs.map(r=>r.rounds)),rawPct(m.cap,m.games),rawPct(m.full,m.games),rawPct(m.sideA,m.games),rawPct(m.sideB,m.games)));
h('冷場與衝突');
lines.push('10／20／30 各自統計完整連續段，含起點至終點所有回合。三個門檻彼此重疊。每列同格是衝突回合，受阻是個別角色動作。');
table(['組','案','冷場段 10／20／30','涉及場數 10／20／30','冷場回合 10／20／30','占總回合 % 10／20／30','局面重訪 總／每百回','互殺／30回內再次互殺','同格／受阻','受阻每百回']);
const triple=(m,k)=>[10,20,30].map(n=>m[k+n]).join('／');
each((g,v,rs,m)=>line(g,v,triple(m,'q'),triple(m,'qg'),triple(m,'qr'),[10,20,30].map(n=>pct(m['qr'+n],m.rounds)).join('／'),m.repeats+'／'+pct(m.repeats,m.rounds),m.mutual+'／'+m.mutualRepeat,m.sameTarget/2+'／'+m.blocked,pct(m.blocked,m.rounds)));
h('其他事件的標準化頻率');
table(['組','案','每百回冷場段 10／20／30','每百回同格碰撞','每百回互殺／短期重複互殺','每百回拾旗／得分','每百回首次暴露後立即中彈掉旗']);
each((g,v,rs,m)=>line(g,v,[10,20,30].map(n=>pct(m['q'+n],m.rounds)).join('／'),pct(m.sameTarget/2,m.rounds),
  pct(m.mutual,m.rounds)+'／'+pct(m.mutualRepeat,m.rounds),pct(m.first+m.later,m.rounds)+'／'+pct(m.points,m.rounds),pct(m.instant,m.rounds)));
h('交戰');
table(['組','案','槍／每場／每百回','命中／射擊（%）','傷害／每百回','擊倒／每場／每百回','斜射／總射','斜中／斜射','連空≥3 段／槍','連空槍每百回']);
each((g,v,rs,m)=>line(g,v,[m.shots,fmt(m.shots/m.games),pct(m.shots,m.rounds)].join('／'),rawPct(m.hits,m.shots),m.damage+'／'+pct(m.damage,m.rounds),[m.ko,fmt(m.ko/m.games),pct(m.ko,m.rounds)].join('／'),rawPct(m.diagonal,m.shots),rawPct(m.diagHits,m.diagonal),m.missRuns+'／'+m.missShots,pct(m.missShots,m.rounds)));
h('動作分布及決策耗時');
lines.push('角度依上、下、左、右、左上、右上、左下、右下排列。移動方向依上下左右排列。按 AI 加總兩側決策總耗時／次數，最大值取單次觀察。計時排除複製公開視野，在多個 worker 並行時量測。');
table(['組','案','移／射／等／放','移向次數','射向次數','Codex 平均／最大','攻擊型平均／最大','非法／地形違規']);
each((g,v,rs,m)=>{
  const hist={},timer={codex:[0,0,0],attacker:[0,0,0]};
  for(const r of rs){
    for(const [k,n] of Object.entries(r.actions))hist[k]=(hist[k]??0)+n;
    for(const [id,t] of Object.entries(r.timing)){const a=timer[id==='A1'?r.a:r.b];a[0]+=t.sum;a[1]+=t.n;a[2]=Math.max(a[2],t.max);}
  }
  const dist=(type,ds)=>ds.map(d=>hist[type+'/'+d]??0);
  const moves=dist('move',dirs.slice(0,4)),shots=dist('shoot',dirs);
  const time=([ms,n,max])=>n?fmt(ms/n,3)+'／'+fmt(max,2):'—';
  line(g,v,[sum(moves),sum(shots),hist.stay??0,hist.dropFlag??0].join('／'),moves.join('／'),shots.join('／'),time(timer.codex),time(timer.attacker),m.invalid+'／'+m.terrain);
});
h('全場首次撿旗與每面旗的歸屬');
table(['組','案','無人撿旗場','先搶者贏／有首搶場','先搶者平／有首搶場','生成週期／有人撿／未結束且已撿','首搶者最終送回／已撿週期','首搶者送回／所有生成','後來對手曾撿／已撿','後來重抽／已撿','兩者聯集／已撿']);
function turnover(rows){return sum(rows,r=>sum(r.cycles.filter(c=>c.legs.length),c=>c.result==='reroll'||c.legs.some(l=>l.id!==c.legs[0].id)));}
each((g,v,rs,m)=>line(g,v,m.games-m.pickedGame,rawPct(m.winFirst,m.pickedGame),rawPct(m.drawFirst,m.pickedGame),[m.cycles,m.first,m.open].join('／'),rawPct(m.firstGoal,m.first),rawPct(m.firstGoal,m.cycles),rawPct(m.other,m.first),rawPct(m.rerollFirst,m.first),rawPct(turnover(rs),m.first)));
h('每面旗初次持有的風險與轉換');
lines.push('風險窗從撿起當回合 0 算到 +1、+3、+5。含自放、被擊落或倒地；得分先結束該次持有。終場時仍持有且追蹤不足的觀察只從該窗分母移除。首持／續持轉換均以該次持有直接得分為分子，含終場未完成嘗試。');
table(['組','案','當回合中彈掉旗','≤1 回失去','≤3 回失去','≤5 回失去','首持直接得分','續持直接得分','全部撿取轉換','得分用時平均／中位','未前進／持旗','全前進格受封／持旗','重抽／每百回']);
each((g,v,rs,m)=>line(g,v,rawPct(m.instant,m.first),...[1,3,5].map(k=>rawPct(m['risk'+k],m['obs'+k])),rawPct(m.firstLegGoal,m.first),rawPct(m.laterGoal,m.later),rawPct(m.points,m.first+m.later),fmt(mean(m.times))+'／'+median(m.times),rawPct(m.stalled,m.carry),rawPct(m.covered,m.carry),m.rerolls+'／'+pct(m.rerolls,m.rounds)));
h('撿起當下的站位與血量');
const legs=(rs)=>rs.flatMap(r=>r.cycles.flatMap(c=>c.legs.map((l,i)=>({...l,ord:i,cycle:c,bot:l.id==='A1'?r.a:r.b}))));
table(['組','案','首持人／守方平均 HP','守方離場次數','回家／守方到旗平均步','有合法射線／首持','P 淘汰旗位／首持','領先／平分／落後首持']);
each((g,v,rs,m)=>{
  const ls=legs(rs).filter(l=>!l.ord);
  line(g,v,fmt(mean(ls.map(l=>l.hp)))+'／'+fmt(mean(ls.map(l=>l.dhp))),ls.filter(l=>!l.def).length,
    fmt(mean(ls.map(l=>l.home)))+'／'+fmt(mean(ls.filter(l=>l.def).map(l=>l.defDist))),rawPct(sum(ls,l=>l.threat),ls.length),
    rawPct(sum(ls,l=>!l.safe),ls.length),[1,0,-1].map(s=>sum(ls,l=>Math.sign(l.score)===s)).join('／'));
});
h('先搶收益的條件比較');
lines.push('A 原版，每一組各自分層。持旗血量／敵血取動作前；站位威脅是守方在回合開始能否瞄到撿旗落點。局部收益是該面旗最後由初拾者送回，包括自己再撿回。');
table(['組','分層','首拾者轉換','即中彈掉旗','首持直接得分','後續持有直接得分']);
for(const g of groups){
  const ls=legs(main.A.filter(r=>group(r)===g));
  const filters={'全體':()=>true,'Codex 拾':l=>l.bot==='codex','攻擊型拾':l=>l.bot==='attacker','血少於守方':l=>l.hp<l.dhp,'血量相同':l=>l.hp===l.dhp,'血多於守方':l=>l.hp>l.dhp,
   '比分領先':l=>l.score>0,'比分持平':l=>l.score===0,'比分落後':l=>l.score<0,'旗位通過 P':l=>l.safe,'旗位被 P 排除':l=>!l.safe,
   '可被預射':l=>l.threat,'不可被預射':l=>!l.threat,'守方距旗 ≤2':l=>l.defDist!==null&&l.defDist<=2,'守方距旗 ≥3':l=>l.defDist>=3,
   '守方離場':l=>l.defDist===null,'回家 ≤5':l=>l.home<=5,'回家 ≥6':l=>l.home>=6};
  for(const [name,test] of Object.entries(filters)){
    const first=ls.filter(l=>!l.ord&&test(l)),later=ls.filter(l=>l.ord&&test(l));
    if(!first.length&&!later.length)continue;
    line(g,name,rawPct(sum(first,l=>l.id===l.cycle.result),first.length),rawPct(sum(first,l=>l.end===l.r&&['hit','knockedDown'].includes(l.result)),first.length),
      rawPct(sum(first,l=>l.result==='score'),first.length),rawPct(sum(later,l=>l.result==='score'),later.length));
  }
}
lines.push('','共同條件標準化以 AI、比分領先／平／落後、血量差符號、旗點 y、P 資格、預射威脅、守方離旗 ≤2／較遠／離場分層。每層須同時觀察到首持與續持，以兩者較少的筆數為共同權重。');
table(['組','可比層數','共同權重','首／續總筆數','標準化直接得分率 首／續']);
for(const g of groups){
  const ls=legs(main.A.filter(r=>group(r)===g)),cells=new Map();
  for(const l of ls){
    const key=[l.bot,Math.sign(l.score),Math.sign(l.hp-l.dhp),l.cycle.y,l.safe,l.threat,l.def?Number(l.defDist<=2):2].join('/');
    const arr=cells.get(key)??[[0,0],[0,0]],v=arr[Number(l.ord>0)];v[0]++;v[1]+=l.result==='score';cells.set(key,arr);
  }
  const both=[...cells.values()].filter(([a,b])=>a[0]&&b[0]),weight=sum(both,([a,b])=>Math.min(a[0],b[0]));
  const rate=i=>pct(sum(both,cell=>Math.min(cell[0][0],cell[1][0])*cell[i][1]/cell[i][0]),weight);
  line(g,both.length,weight,ls.filter(l=>!l.ord).length+'／'+ls.filter(l=>l.ord).length,rate(0)+'／'+rate(1));
}
h('混合對戰的出生側、AI 與全場首先撿旗');
table(['方案','Codex 坐 A 勝／負／平','Codex 坐 B 勝／負／平','先搶為 Codex 勝／平／場','先搶為攻擊型 勝／平／場']);
for(const v of variants){
  const rs=main[v].filter(r=>group(r)==='CT');
  const record=side=>{const ss=rs.filter(r=>(side==='A'?r.a:r.b)==='codex');return [sum(ss,r=>r.winner===side),sum(ss,r=>!!r.winner&&r.winner!==side),sum(ss,r=>!r.winner)].join('／');};
  const first=bot=>{const ss=rs.filter(r=>{const l=r.cycles.find(c=>c.legs.length)?.legs[0];return l&&(l.id==='A1'?r.a:r.b)===bot;});const m=aggregate(ss);return [m.winFirst??0,m.drawFirst??0,ss.length].join('／');};
  line(v,record('A'),record('B'),first('codex'),first('attacker'));
}
h('正式成對差值與 95% 區間');
lines.push('以種子分群有放回重抽 2,000 次，同一種子的兩種座位共同抽出，保留分子與分母重新估計。僅用兩案皆適用地圖。除平均回合與每百回合射擊外，單位均為百分點。區間為探索性，未作多重檢定修正。');
table(['組','差值方向','種子數','到 200','平均回合','冷場 30 回合占比','首拾者送回','射擊／百回','命中率','全前進格受封','即撿即掉']);
for(const g of groups)for(const [v,b] of [['B','A'],['C','A'],['E','A'],['E','B'],['E','C'],['AP','A'],['CP','C'],['EP','E'],['EP','CP']]){
  const rows=[v,b].map(x=>main[x].filter(r=>group(r)===g));
  line(g,v+' − '+b,new Set(rows[0].filter(r=>rows[1].some(q=>q.seed===r.seed)).map(r=>r.seed)).size,...['cap','rounds','cold','goal','fire','hits','block','immediate'].map(k=>ci(contrast(rows,[1,-1],k))));
}
h('旗點與射擊幾何的交互作用');
table(['組','差中差','到 200','平均回合','冷場占比','首拾者送回','全前進格受封']);
for(const g of groups)for(const vs of [['EP','E','CP','C'],['CP','C','AP','A'],['EP','E','AP','A']]){
  const rows=vs.map(v=>main[v].filter(r=>group(r)===g));
  line(g,'('+vs[0]+'−'+vs[1]+')−('+vs[2]+'−'+vs[3]+')',...['cap','rounds','cold','goal','block'].map(k=>ci(contrast(rows,[1,-1,-1,1],k))));
}
h('過熱修正的獨立控制組');
table(['組','案','配對場／種子','原／修 到200場','原／修 未前進率','修減原 到200','修減原 未前進率','修減原 冷場','修減原 平均回合']);
for(const g of ['CC','CT'])for(const v of ['A','C','E']){
  const rows=['fixed','original'].map(t=>read('control-'+v+'-'+t).filter(r=>group(r)===g));
  for(const rs of rows)for(const r of rs)r.metric=measurements(r);
  const [f,o]=rows.map(aggregate);
  line(g,v,f.games+'／'+new Set(rows[0].map(r=>r.seed)).size,o.cap+'／'+f.cap,pct(o.stalled,o.carry)+'／'+pct(f.stalled,f.carry),...['cap','stall','cold','rounds'].map(k=>ci(contrast(rows,[1,-1],k))));
}
h('P 的地圖適用性與繞行距離');
const maps=read('formal-maps');
const good=maps.flatMap(m=>m.cells.filter(c=>c.allowed));
const routeLengths=good.flatMap(c=>[c.A,c.B].map(t=>({short:t.shortest,long:t.paths[1].length-1,pair:t.paths.map(p=>p.length-1)})));
const quant=(rs,p)=>[...rs].sort((a,b)=>a-b)[Math.ceil(rs.length*p)-1];
lines.push('共 '+maps.length+' 張地圖，候選 '+sum(maps,m=>m.cells.length)+' 格，保留 '+good.length+' 格。P 不適用 '+maps.filter(m=>m.available<2).length+' 張。兩隊合計 '+routeLengths.length+' 組合格路徑，最短總長解中較長一路的步數，平均／中位／P90／最大為 '+[fmt(mean(routeLengths.map(t=>t.long))),median(routeLengths.map(t=>t.long)),quant(routeLengths.map(t=>t.long),.9),Math.max(...routeLengths.map(t=>t.long))].join('／')+'。相對單獨最短路的額外步數（中位／P90／最大）為 '+[median(routeLengths.map(t=>t.long-t.short)),quant(routeLengths.map(t=>t.long-t.short),.9),Math.max(...routeLengths.map(t=>t.long-t.short))].join('／')+'。');
table(['種子','中線非牆','保留','排除','出口少於2','出口足夠但缺雙路','不適用']);
for(const m of maps)line(m.seed,m.cells.length,m.available,m.cells.length-m.available,m.cells.filter(c=>c.exits<2).length,m.cells.filter(c=>c.exits>=2&&!c.allowed).length,m.available<2?'是':'否');
h('探索組與第一輪逐回合紀錄');
table(['組','案','場','滿200','首拾者勝／有全場首次','首拾者送回／有拾取週期','槍／百回','冷場占比']);
for(const g of groups)for(const v of variants){
 const m=aggregate(read('explore-'+v+'-original').filter(r=>group(r)===g));
 line(g,v,m.games,m.cap,rawPct(m.winFirst,m.pickedGame),rawPct(m.firstGoal,m.first),pct(m.shots,m.rounds),pct(m.qr30,m.rounds));
}
lines.push('','第一輪保留的 A/B/C 事件重播逐回合核對後重建如下。這些是有意挑選的案例。');
table(['案','種子','場長','週期／曾撿','首拾者送回','即撿即掉','首／續直接得分']);
for(const r of read('archived-traces')){const m=measurements(r);line(r.v,r.seed,r.rounds,m.cycles+'／'+m.first,m.firstGoal,m.instant,m.firstLegGoal+'／'+m.laterGoal);}
h('原版先搶者勝率的不確定性');
table(['組','有撿旗場','勝率 [95%]','平手率 [95%]','取得同面旗或重抽的聯集（對方曾持有或該面重抽）']);
for(const g of groups){
  const rs=main.A.filter(r=>group(r)===g),m=aggregate(rs);
  const union=turnover(rs);
  line(g,m.pickedGame,ci(contrast([rs],[1],'firstWin')),ci(contrast([rs],[1],'firstDraw')),rawPct(union,m.first));
}
h('限定實際排除旗點的地圖');
const changed=new Set(maps.filter(m=>m.cells.length>m.available&&m.available>=2).map(m=>m.seed));
table(['組','差值方向','種子數','到 200 百分點','首拾者送回百分點','冷場占比百分點']);
for(const g of groups)for(const [v,b] of [['AP','A'],['CP','C'],['EP','E']]){
  const rs=[v,b].map(x=>main[x].filter(r=>group(r)===g&&changed.has(r.seed)));
  line(g,v+'−'+b,new Set(rs[0].map(r=>r.seed)).size,...['cap','goal','cold'].map(k=>ci(contrast(rs,[1,-1],k))));
}
h('候選方案跨種子複核');
lines.push('獨立種子 371001 起。每案、每個 AI 版本各 128 場 CC、128 場 CT、64 場 TT。比較值「修減原」僅使用此複核組。');
const confirm={};
for(const v of ['CP','EP'])for(const t of ['original','fixed']){
  confirm[v+t]=read('confirm-'+v+'-'+t);
  for(const r of confirm[v+t])r.metric=measurements(r);
}
table(['組','案','AI','場','平手','≥200','未前進率','冷場占比','首拾者送回','即撿即掉','槍／百回']);
for(const g of groups)for(const v of ['CP','EP'])for(const t of ['original','fixed']){
  const m=aggregate(confirm[v+t].filter(r=>group(r)===g));
  line(g,v,t==='original'?'原':'修',m.games,m.draw,rawPct(m.cap,m.games),pct(m.stalled,m.carry),pct(m.qr30,m.rounds),pct(m.firstGoal,m.first),pct(m.instant,m.first),pct(m.shots,m.rounds));
}
table(['組','同批種子差異','到 200','未前進率','冷場占比','首拾者送回']);
for(const g of groups)for(const [a,b,label] of [['CPfixed','CPoriginal','CP 修減原'],['EPfixed','EPoriginal','EP 修減原'],['EPfixed','CPfixed','修正版 EP 減 CP'],['EPoriginal','CPoriginal','原版 EP 減 CP']]){
  const rs=[a,b].map(k=>confirm[k].filter(r=>group(r)===g));
  line(g,label,...['cap','stall','cold','goal'].map(k=>ci(contrast(rs,[1,-1],k))));
}
writeFileSync(folder+'tables.md',lines.join('\n')+'\n');
