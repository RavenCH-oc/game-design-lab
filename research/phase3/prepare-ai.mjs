export function applyAi(edit) {
  const codex='bots/codex/index.ts';
  edit('core/types.ts',"{ status: 'onGround'; position: Position }","{ status: 'onGround'; position: Position; thrownBy?: string }");
  edit('core/resolve.ts',"next.flag = { status: 'onGround', position };\n      events.push({ type: 'flagThrown'","next.flag = { status: 'onGround', position, thrownBy: character.id };\n      events.push({ type: 'flagThrown'");
  edit(codex,"import { createRoundRandom }","import { wallTarget, tacticalFlags, mapVersion } from '../../../ai.ts';\nimport { throwLanding } from '../../../mechanics.ts';\nimport { createRoundRandom }");
  edit(codex,"if (state.flag.status === 'carried' && state.flag.carrierId === who.id) actions.push({ type: 'dropFlag' });",`if (state.flag.status === 'carried' && state.flag.carrierId === who.id) {
    actions.push({ type: 'dropFlag' });
    if (config.throwFlag) for (const d of directions) {
      const direction = DIRECTIONS[d]!;
      if (throwLanding(state, who.position, direction)) actions.push({ type: 'throwFlag', direction });
    }
  }`);
  edit(codex,"if (possible) actions.push", "if (possible || wallTarget(state, who, SHOT_DIRECTIONS[d]!, config)) actions.push");
  edit(codex,"  return value;\n}","  return value + tacticalFlags(state, me, enemy, geo, config);\n}");
  edit(codex,"  let geo: Geometry | undefined;",`  let rootGeo: Geometry | undefined;
  let rootVersion: string | undefined;
  let previousGeo: Geometry | undefined;
  const hypothetical = new Map<string, Geometry>();
  const geometryFor = (state: PublicGameState): Geometry => {
    if (!state.map.breakable) return rootGeo ??= createGeometry(state.map, config.shootRange);
    const version = mapVersion(state.map);
    if (version === rootVersion && rootGeo) return rootGeo;
    let geometry = hypothetical.get(version);
    if (!geometry) {
      geometry = createGeometry(state.map, config.shootRange);
      hypothetical.set(version, geometry);
    }
    return geometry;
  };`);
  edit(codex,"    geo ??= createGeometry(state.map, config.shootRange);",`    const geo = geometryFor(state);
    rootGeo = geo;
    rootVersion = state.map.breakable ? mapVersion(state.map) : undefined;
    hypothetical.clear();`);
  edit(codex,"else if (geo.shotsFor(shootRangeOf(previous.enemy", "else if ((previousGeo ?? geo).shotsFor(shootRangeOf(previous.enemy");
  edit(codex,"    previous = { round: state.round","    previousGeo = geo;\n    previous = { round: state.round");
  edit(codex,"s.knockdowns.A - s.knockdowns.B]);","s.knockdowns.A - s.knockdowns.B, ...(s.map.breakable ? [mapVersion(s.map)] : [])]);");
  edit(codex,"evaluate(s, selfId, geo!, config, options.future)","evaluate(s, selfId, geometryFor(s), config, options.future)");
  edit(codex,"      const responses = legalActions(node, opponent, geo!, config);","      const nodeGeo = geometryFor(node);\n      const responses = legalActions(node, opponent, nodeGeo, config);");
  edit(codex,"responses, geo!, aggression","responses, nodeGeo, aggression");
  edit(codex,"legalActions(node, self, geo!, config)","legalActions(node, self, nodeGeo, config)");
  const attacker='bots/attacker.ts';
  edit(attacker,"import { createRoundRandom,","import { attackerThrow, attackerWall } from '../../ai.ts';\nimport { createRoundRandom,");
  edit(attacker,"      return moveTowards(position, homeTarget(position, self.team, map, config), self.team, map, random);","      return attackerThrow(state, self, config) ?? moveTowards(position, homeTarget(position, self.team, map, config), self.team, map, random);");
  edit(attacker,"    // 3. 旗子在對手手上", "    const opening = skipShooting ? null : attackerWall(state, self, config);\n    if (opening) return opening;\n\n    // 3. 旗子在對手手上");
}
