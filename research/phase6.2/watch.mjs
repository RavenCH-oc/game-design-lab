import { play } from './match.mjs';

const [game, from = 1, to = 250] = process.argv.slice(2);
const [seed, a, b] = game.split('-');
const { replay: r } = play(+seed, a, b, true);
console.log(game, r.scores, r.knockdowns, r.result, r.roundCount);
const pos = p => p ? p.x + ',' + p.y : '-';
const dir = d => ({ up: '↑', down: '↓', left: '←', right: '→', upLeft: '↖', upRight: '↗', downLeft: '↙', downRight: '↘' })[d];
const move = a => !a ? '-' : a.type === 'moveShoot' ? dir(a.moveDirection) + '*' + dir(a.shootDirection) :
  a.type === 'move' ? dir(a.direction) : a.type === 'shoot' ? '*' + dir(a.direction) : a.type === 'stay' ? '.' : 'F';
let s = r.initial;
for (const f of r.rounds) {
  const g = s.flag;
  if (f.round >= +from && f.round <= +to) {
    console.log(f.round, g.carrierId ?? (g.status === 'announced' ? '?' + pos(g.nextPosition) : pos(g.position)),
      ...s.characters.map(c => pos(c.position) + '[' + c.hp + (c.overheated || c.moveShootCooling ? 'x' : c.stationaryShots ? 's' + c.stationaryShots : '') + '] ' + move(f.actions[c.id])),
      f.events.filter(e => ['flagPickedUp','damaged','scored','moveBlocked','flagDropped'].includes(e.type)).map(e => e.characterId + ':' + e.type).join(' '));
  }
  s = f.state;
}
