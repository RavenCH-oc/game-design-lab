import type { GameMap, Position, Team } from '../../games/ctf/core/types.ts';

interface Edge { to:number; reverse:number; capacity:number; cost:number; original:number }
interface RoutePair { shortest:number | null; paths:number[][] }
export function survey(map:GameMap) {
  const {width,height}=map, size=width*height;
  const key=(p:Position)=>p.y*width+p.x;
  const walls=new Set(map.walls.map(key));
  const neighbors=Array.from({length:size},(_,i)=>{
    const x=i%width, y=Math.floor(i/width);
    return [[x-1,y],[x+1,y],[x,y-1],[x,y+1]].flatMap(([a,b])=>
      a!>=0 && a!<width && b!>=0 && b!<height && !walls.has(b!*width+a!) ? [b!*width+a!] : []);
  });
  // 拆點限流。每條移動邊成本為一步，第二次增廣允許撤銷第一次選的邊。
  function solve(start:number,team:Team):RoutePair {
    const sink=2*size, source=2*start+1;
    const graph:Edge[][]=Array.from({length:sink+1},()=>[]);
    const add=(a:number,b:number,capacity:number,cost:number)=>{
      const i=graph[a]!.length, j=graph[b]!.length;
      graph[a]!.push({to:b,reverse:j,capacity,cost,original:capacity});
      graph[b]!.push({to:a,reverse:i,capacity:0,cost:-cost,original:0});
    };
    const forbidden=key(map.spawnPoints[team==='A'?'B':'A']);
    const goalX=map.spawnPoints[team].x;
    for(let i=0;i<size;i++){
      if(walls.has(i)||i===forbidden)continue;
      if(i%width===goalX){add(2*i,sink,2,0);continue;}
      add(2*i,2*i+1,i===start?2:1,0);
      for(const j of neighbors[i]!)if(j!==forbidden&&j!==start)add(2*i+1,2*j,1,1);
    }
    let shortest:number|null=null, flow=0;
    for(;flow<2;flow++){
      const distance=Array(sink+1).fill(Infinity), parent=Array(sink+1).fill(-1);
      const predecessor=new Int32Array(sink+1);
      const queue=[source], queued=new Set(queue); distance[source]=0;
      for(let h=0;h<queue.length;h++){
        const u=queue[h]!;queued.delete(u);
        graph[u]!.forEach((e,index)=>{
          if(e.capacity && distance[u]+e.cost<distance[e.to]){
            distance[e.to]=distance[u]+e.cost;parent[e.to]=index;predecessor[e.to]=u;
            if(!queued.has(e.to)){queued.add(e.to);queue.push(e.to);}
          }
        });
      }
      if(!Number.isFinite(distance[sink]))break;
      if(flow===0)shortest=distance[sink];
      for(let v=sink;v!==source;){
        const forwardIndex=parent[v];
        const u=predecessor[v]!;
        const edge=graph[u]![forwardIndex]!;
        edge.capacity--;graph[v]![edge.reverse]!.capacity++;v=u;
      }
    }
    const paths:number[][]=[];
    for(let k=0;k<flow;k++){
      const path=[start];let u=source;
      while(u!==sink){
        const e=graph[u]!.find(edge=>edge.original>edge.capacity);
        if(!e || path.length>size)throw Error('無法還原兩條路線');
        e.capacity++;if(e.cost===1)path.push(e.to/2);u=e.to;
      }
      paths.push(path);
    }
    return {shortest,paths:paths.sort((a,b)=>a.length-b.length)};
  }
  const cells=[];
  for(let y=0;y<height;y++){
    const x=Math.floor(width/2), i=y*width+x;
    if(walls.has(i))continue;
    const A=solve(i,'A'),B=solve(i,'B'),exits=neighbors[i]!.length;
    cells.push({x,y,exits,A,B,allowed:exits>=2 && A.paths.length===2 && B.paths.length===2});
  }
  return cells;
}
