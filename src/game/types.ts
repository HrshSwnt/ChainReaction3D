import type { BoardShape } from './shapes';

export interface Position {
  x: number;
  y: number;
}

/**
 * What makes a cell special for a while in Party games:
 * - unstable: explodes with one ball fewer, and still sends one to every neighbour
 * - sturdy: needs one ball more, and keeps it afterwards
 * - block: swallows every ball that reaches it, and nobody can place one there
 */
export const SPECIAL_KINDS = ['unstable', 'sturdy', 'block'] as const;
export type SpecialKind = (typeof SPECIAL_KINDS)[number];

export interface Special {
  readonly kind: SpecialKind;
  /** How many explosions, or swallowed balls for a block, until the cell is normal again. */
  readonly left: number;
}

export interface Cell {
  /** Id of the player whose balls are here, or null when the cell is empty. */
  owner: number | null;
  count: number;
  /** Only there while the cell is special. */
  special?: Special;
}

/** Where a board has cells and which of them touch. It never changes, so copies share it. */
export interface Grid {
  /** Where every cell is, row by row. */
  readonly positions: readonly Position[];
  /** Indexed as neighbors[y][x]. Empty for gaps. */
  readonly neighbors: readonly (readonly (readonly Position[])[])[];
}

export interface Board {
  size: number;
  shape: BoardShape;
  grid: Grid;
  /** Indexed as cells[y][x]. Null where the board has a gap. */
  cells: (Cell | null)[][];
}

export interface Player {
  /** Also the player's index in GameState.players. */
  id: number;
  name: string;
  isAI: boolean;
}

export interface Move extends Position {
  playerId: number;
}

export const POWER_UPS = ['double', 'fuse', 'steal', 'shield', 'grounded', 'scatter', 'skip'] as const;
export type PowerUp = (typeof POWER_UPS)[number];

/** Those that are aimed at an opponent, by pointing at any of their cells. */
export type PlayerPowerUp = 'grounded' | 'skip';

export function isAimedAtPlayer(powerUp: PowerUp): powerUp is PlayerPowerUp {
  return powerUp === 'grounded' || powerUp === 'skip';
}

/** Using a saved power-up, and what it is aimed at. */
export type PowerUpUse =
  /** An extra ball. */
  | { use: 'double'; at: Position }
  /** Enough balls in one of your cells to make it explode. */
  | { use: 'fuse'; at: Position }
  /** An opponent's cell next to one of yours becomes yours. */
  | { use: 'steal'; at: Position }
  /** Until your next turn, one of your cells destroys opponents' balls that reach it. */
  | { use: 'shield'; at: Position }
  /** On their next turn, an opponent can only add to cells they own. */
  | { use: 'grounded'; playerId: number }
  /** An opponent misses their next turn. */
  | { use: 'skip'; playerId: number }
  /** Balls on random empty cells. */
  | { use: 'scatter' };

/** Things to do in a Party game before placing a ball. They do not end the turn. */
export type PartyAction =
  | PowerUpUse
  /** Takes one of the two power-ups that a full bar offers. */
  | { pick: PowerUp };

/**
 * What can be done with a turn: place a ball, miss the turn, or leave the next
 * player to place the ball. In a Party game, power-ups can come first. Asking for a hint
 * changes nothing on the board. It is here so that every device counts the same hints.
 */
export type Action = Position | 'skip' | 'handOver' | 'hint' | PartyAction;

export interface PlayedAction {
  action: Action;
  moverId: number;
}

export interface Crate extends Position {
  /** For its first round, a crate waits for the cell's owner to be settled. */
  isLocked: boolean;
}

export interface Shield extends Position {
  playerId: number;
}

/**
 * What a zone does while it is closed:
 * - closed: nobody can place a ball inside, but reactions pass through
 * - clear: everything inside vanishes, and a wall that swallows balls takes its place
 * - freeze: balls inside cannot be touched, and it swallows balls as well
 */
export const ZONE_KINDS = ['closed', 'clear', 'freeze'] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];

/** The zones in a game: a random kind each time, always the same kind, or none. */
export const ZONE_CHOICES = ['mixed', ...ZONE_KINDS, 'none'] as const;
export type ZoneChoice = (typeof ZONE_CHOICES)[number];

/** A rectangle of the board where nobody can place a ball for some rounds. */
export interface Zone extends Position {
  kind: ZoneKind;
  width: number;
  height: number;
  /** The round it closes in. Until then it is only announced. */
  closesAt: number;
  /** The round it is gone in. */
  opensAt: number;
}

/** How many power-ups someone can save. With 0, they use each on their next turn or lose it. */
export const STACK_SIZES = [0, 1, 2, 3] as const;
export type StackSize = (typeof STACK_SIZES)[number];
/** How many power-ups someone can use per turn. */
export const USE_LIMITS = [1, 2, 3] as const;
export type UseLimit = (typeof USE_LIMITS)[number];

/** What is settled about a Party game before it starts. */
export interface PartyOptions {
  /** Where all the luck in the game comes from. */
  seed: number;
  /** Whether crates with power-ups land during the game. */
  hasCrates: boolean;
  zones: ZoneChoice;
  /** Whether cells change at random during the game. */
  hasSpecialCells: boolean;
  stackSize: StackSize;
  /** Never more than what someone can have. */
  usesPerTurn: UseLimit;
  /** Whether those far behind on the board get better power-ups, and more of them. */
  hasCatchUp: boolean;
  /**
   * Who is last in the score of a series, in order of id. If there is anyone, only they get help:
   * their reactions fill the bar faster all game. Helping others as well would undo most of it.
   */
  trailing: readonly number[];
}

/** What Party mode adds to a game. Lists with one entry per player are in order of id. */
export interface PartyState extends PartyOptions {
  /** How far along that luck is. */
  random: number;
  /** Rounds completed. */
  round: number;
  /** How many more turns this round takes, counting those of players who are out. */
  turnsLeft: number;
  /** How full each power bar is. */
  points: number[];
  /** The two power-ups to choose from while a bar is full. */
  offers: ([PowerUp, PowerUp] | null)[];
  saved: PowerUp[][];
  /** How many power-ups the current player has used this turn. */
  used: number;
  crates: Crate[];
  shields: Shield[];
  /** Players who can only add to their own cells on their next turn, without setting anything off. */
  grounded: number[];
  /**
   * For each player, whether someone made them skip a turn: it is still to come, or it was their
   * last one. Nobody can be made to skip two turns in a row.
   */
  skipped: ('due' | 'done' | null)[];
  /** How many more zones may clear part of the board. */
  clearsLeft: number;
  /** The zone that is closed or about to be, if any. */
  zone: Zone | null;
  /** How many turns in a row each player has gone without a reaction. */
  quietTurns: number[];
  /** Who missed their turn just before this one, because they had no move or had to skip it. */
  missed: number[];
}

export interface GameState {
  board: Board;
  players: Player[];
  /** Whose turn it is, and so whose ball is placed. */
  currentPlayerId: number;
  /** Who decides where: the current player, or the next one after a hand-over. */
  moverId: number;
  phase: 'playing' | 'gameover';
  /** Balls placed so far. */
  moves: Move[];
  /** Everything done so far. Replaying it from the start gives the same state. */
  actions: PlayedAction[];
  winnerId: number | null;
  /** Null in Classic games. */
  party: PartyState | null;
}

/** One cell bursting: a single ball travels from `from` to each cell in `to`. */
export interface Explosion {
  from: Position;
  to: readonly Position[];
}

/** Explosions that happen at the same moment of a chain reaction. */
export interface Wave {
  explosions: Explosion[];
  /** How many opponent cells changed hands. */
  captured: number;
  /** Shielded or walled cells and blocks that destroyed a ball, once for each. Only there if there were any. */
  destroyed?: Position[];
}

export interface MoveResult {
  move: Move;
  /** Empty when the move did not trigger an explosion. */
  waves: Wave[];
  state: GameState;
}

/** What using a power-up did to the board. */
export interface PowerUpEffect {
  action: PowerUpUse;
  playerId: number;
  /** Where balls appeared, once for each. */
  landed: Position[];
  waves: Wave[];
}

export interface ActionResult {
  /** Null when the turn did not end with a ball. */
  move: MoveResult | null;
  /** Only there when a power-up was used. */
  effect?: PowerUpEffect;
  state: GameState;
}
