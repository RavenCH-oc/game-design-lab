export function getConfig(): CtfConfig;
export function createInitialState(seed:number): GameState;
export function resolveRound(state:GameState, actions:ActionMap): ResolveOutput;
export function toPublicState(state:GameState): PublicGameState;
export function getCharacterView(state:GameState,id:string): CharacterView;
export function legalActions(state:PublicGameState,id:string): Action[];
export function shootRange(character:Character): number;
export function createBot(kind:'easy'|'normal'|'hard'|'codex'|'attacker'|'runner'|'random',id:string): Bot;
export function verifyReplay(replay:unknown): PublicGameState;
