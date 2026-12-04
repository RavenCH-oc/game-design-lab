import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspect,isDeepStrictEqual} from 'node:util';
import {core,configFor} from './game.mjs';
const [file,which]=process.argv.slice(2);
if(!file)throw Error('用法 node research/phase3/replay.mjs <對局.jsonl> [回合]');
const [header,...frames]=readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
let state=header.initial;
for(const frame of frames){
  const output=core.resolveRound(state,frame.actions,configFor(header.v));
  assert.equal(output.state.round,frame.r);
  assert(isDeepStrictEqual(output.events,frame.events)&&isDeepStrictEqual(output.state,frame.state),'無法重播第 '+frame.r+' 回合');
  state=output.state;
}
assert(state.result);
console.log(header.v,header.seed,header.a,header.b,'核對回合',frames.length);
if(which!==undefined){
  const frame=frames.find(x=>x.r===+which);assert(frame,'找不到所選回合');
  console.log(inspect({actions:frame.actions,events:frame.events,positions:frame.state.characters,flag:frame.state.flag,map:frame.state.map},{depth:null}));
}
console.log(state.scores,state.result);
