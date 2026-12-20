import { fnv1a, samePosition, shootRangeOf, SHOT_DIRECTIONS, step } from '../../games/ctf/phase4/engine.ts';
import { createGeometry, type Geometry } from '../../games/ctf/playtest/dist/eight/bots/codex/geometry.ts';
import { legalActions } from '../../games/ctf/phase4/bots.ts';
import { productionBot } from '../../games/ctf/phase61/production.ts';
import type { Bot, CtfConfig } from '../../games/ctf/playtest/rules.ts';

// 未加入訓練的反例對手。利用守旗者習慣先開槍，先留在兩格外伏擊，對方未移動時再換角度。
export function lure(id: string, config: CtfConfig): Bot {
  const hard = productionBot('hard', id, config);
  let geo: Geometry;
  let last = '', repeats = 0;
  return view => {
    const fallback = hard(view), s = view.state, f = s.flag;
    const me = s.characters.find(c => c.id === id)!, enemy = s.characters.find(c => c.id !== id)!;
    const x = me.position, y = enemy.position;
    if (!x || !y || f.status !== 'onGround' || me.overheated || me.moveShootCooling) return fallback;
    geo ??= createGeometry(s.map, config.shootRange);
    const key = [geo.key(x),geo.key(y),geo.key(f.position)].join('/');
    repeats = key === last ? repeats+1 : 0;
    last = key;
    const d = geo.distance(x,f.position,me.team), e = geo.distance(y,f.position,enemy.team);
    if (e > 2 || enemy.invulnerableRoundsLeft || enemy.overheated || enemy.moveShootCooling) return fallback;
    const line = geo.shotsFor(shootRangeOf(me, config))[geo.key(x)]!;
    const toFlag = SHOT_DIRECTIONS[line[geo.key(f.position)]!];
    const direct = SHOT_DIRECTIONS[line[geo.key(y)]!];
    const chance = fnv1a(key + ':' + s.round) / 2 ** 32;
    if (direct && chance < 0.62) return { type: 'shoot', direction: direct };
    if (d === 2 && toFlag && e === 2 && !repeats) return { type: 'stay' };
    if (toFlag && e === 1 && (repeats < 2 || chance < 0.4)) return { type: 'shoot', direction: toFlag };
    if (d <= 2 && (repeats || me.stationaryShots)) {
      const candidates = legalActions(s, me, config, geo).filter(a => {
        if (a.type !== 'move') return false;
        const to = step(x,a.direction);
        return !samePosition(to,y) && !samePosition(to,f.position) && geo.shots[geo.key(to)]![geo.key(f.position)]! >= 0;
      });
      if (candidates.length) return candidates[Math.floor(chance * candidates.length)]!;
    }
    return fallback;
  };
}
