import { Gate } from '../app/gate';
import { AI_THINK_MS, countHintsLeft, thinkAndChoose } from '../app/session';
import type { GameSession } from '../app/session';
import type { GameOptions } from '../app/settings';
import { TurnClock } from '../app/turnClock';
import { chooseMove, playAction } from '../engines/current';
import { EMOTE_COOLDOWN_MS } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { MAX_PLAYERS, MIN_PLAYERS, getMover, isTurnGoingOn } from '../game/engine';
import { MAX_NAME_LENGTH, generateNames } from '../game/names';
import { chooseTimeUpAction } from '../game/timeUp';
import type { Action, GameState } from '../game/types';
import { BREAK_MS, Contest, findHintSeats, findTrailing } from '../match/contest';
import { arrange, isOrder } from '../match/order';
import type { Entrant, Owner } from '../match/scoreKeeper';
import { Ballot } from '../match/vote';
import { keepAlive } from './connection';
import type { Connection } from './connection';
import type { Inheritance } from './guestRoom';
import {
  MAX_PAUSE_MS,
  PAUSES_PER_PLAYER,
  PROTOCOL_VERSION,
  SEEDS,
  cleanName,
  fromWire,
  openGame,
  parseGuestMessage,
  restoreGame,
  toWire,
} from './protocol';
import type {
  GameSnapshot,
  HostMessage,
  Lobby,
  Member,
  PauseStatus,
  RejectReason,
  Succession,
  WireAction,
} from './protocol';

/** How long a disconnected player has to return before the AI plays for them. */
export const RETURN_GRACE_MS = 20_000;
/**
 * A guest's own device acts when their time is up. This is how much longer to wait
 * to hear from it, in case their device is behind or has stopped responding.
 */
export const LATE_MOVE_MS = 5000;
/** How long a new connection has to introduce itself. */
const HELLO_TIMEOUT_MS = 10_000;

/** Less than the real cooldown, because messages can bunch up on the way. */
const MIN_EMOTE_GAP_MS = EMOTE_COOLDOWN_MS * 0.7;

/** More than anyone can do in a row while the host is still showing the first of them. */
const MAX_SENT = 8;

/** How long people have to follow to a new host before they lose their place in the room. */
const FOLLOW_MS = 15_000;

interface Guest extends Member {
  /** Null while disconnected. */
  connection: Connection | null;
  /** Whether that was on purpose. */
  hasLeft: boolean;
  /** When the AI may play for them; only meaningful while disconnected. */
  aiTakesOverAt: number;
  /** What they did, by position in the game, held until the game gets to it. */
  sent: Map<number, WireAction>;
  /** How many times they have been sent a whole game. */
  sync: number;
  lastEmoteAt: number;
}

interface RunningGame {
  snapshot: Omit<GameSnapshot, 'sync' | 'you' | 'away' | 'turnMsLeft' | keyof PauseStatus>;
  /** Stopped when the turn is not timed or has yet to begin. */
  clock: TurnClock;
  /** Who the points of each seat belong to. */
  owners: Owner[];
  /** Guests by seat, with null for the host and AI players. */
  seats: (Guest | null)[];
  hostSeat: number;
  /** Live view of who is disconnected, shared with the session. */
  away: Set<number>;
  /** Re-examines whether the awaited player can move now. */
  recheck: (() => void) | null;
  /** A connected guest who was just too late, whose device does not know that yet. */
  overruled: Guest | null;
  pause: { by: number; endsAt: number; timer: ReturnType<typeof setTimeout> } | null;
  isShowingPowerUp: boolean;
  /** By seat. */
  pausesUsed: number[];
  /** Keeps AI players waiting during a pause. */
  gate: Gate;
}

interface HostRoomEvents {
  onLobby(lobby: Lobby): void;
  /** Who is away, or whether the game is paused, has changed. */
  onStatus(): void;
  onEmote(playerId: number, emote: Emote): void;
  /** The break or vote is over, so the host's device has to start the next game. */
  onNextGame(): void;
}

/**
 * The host's side of a room. The host decides who is in which seat, checks every
 * move, passes moves on to the other guests, and runs the AI players.
 */
export class HostRoom {
  private guests: Guest[] = [];
  private options: GameOptions;
  /** Enough for every seat, so that an AI player who is removed and added again keeps its name. */
  private aiNames: string[] = [];
  private game: RunningGame | null = null;
  /** Stays after the game ends, so that people can still talk over the result. */
  private latestGame: RunningGame | null = null;
  private lastGameId = 0;
  private closed = false;
  private contest = new Contest();
  /** The order of turns that the host chose. Whoever is not in it comes last. */
  private order: Owner[] = [];
  /** The countdown to the next game of a series. `endsAt` is null while it is on hold. */
  private nextGame: {
    endsAt: number | null;
    timer: ReturnType<typeof setTimeout> | undefined;
  } | null = null;
  /** The vote on the next game, if there is one right now. */
  private ballot: Ballot | null = null;
  private lastVoteId = 0;
  /** Whether the host would rather choose the next game without a vote. */
  private isVoteSkipped = false;
  /** Secrets of everyone who is done with the result of the last game. */
  private ready = new Set<string>();
  private coHost: Guest | null = null;
  /** Who has been told how to take over. */
  private heir: Guest | null = null;

  constructor(
    private readonly host: Member,
    options: GameOptions,
    private readonly events: HostRoomEvents,
  ) {
    this.options = this.fitOptions(options);
    this.nameAIs();
    this.contest.setPresent(this.entrants);
  }

  /** Carries on a room whose host is gone. Everyone else has yet to connect. */
  static takeOver(
    { token, options, aiNames, succession, hasHostLeft, game }: Inheritance,
    events: HostRoomEvents,
  ): HostRoom {
    const { members, order, seats, pausesUsed, lastGameId } = succession;
    const host = members.find((member) => member.token === token)!;
    const room = new HostRoom(host, options, events);
    const graceEndsAt = Date.now() + RETURN_GRACE_MS;
    const [oldHost, ...others] = members.map(
      (member): Guest => ({
        ...member,
        connection: null,
        aiTakesOverAt: graceEndsAt,
        sent: new Map(),
        sync: 0,
        lastEmoteAt: 0,
      }),
    );
    if (hasHostLeft) Object.assign(oldHost, { aiTakesOverAt: 0, hasLeft: true });
    // The old host now counts as the last to have joined.
    room.guests = [...others, oldHost].filter((guest) => guest.token !== token);
    room.lastGameId = lastGameId;
    room.order = order;
    room.contest = new Contest(succession);
    room.aiNames = aiNames;
    room.nameAIs();

    if (game && seats) {
      const {
        sync: _sync,
        you: _you,
        away: _away,
        turnMsLeft: _turnMsLeft,
        ...snapshot
      } = game.snapshot;
      const running = room.beginGame(snapshot, seats);
      const people = running.seats;
      game.snapshot.away.forEach((seat) => people[seat] && (people[seat].aiTakesOverAt = 0));
      running.pausesUsed = [...pausesUsed];
      const { pause } = game;
      const isPauserGone = pause !== null && hasHostLeft && people[pause.by!] === oldHost;
      if (pause && !isPauserGone) room.pause(running, pause.by!, pause.endsAt! - Date.now());
      room.updateAway(running);
    } else {
      room.guests = room.guests.filter((guest) => !guest.hasLeft);
      setTimeout(() => room.forgetAbsent(), FOLLOW_MS);
    }
    room.contest.setPresent(room.entrants);
    room.startBreak();
    return room;
  }

  get lobby(): Lobby {
    return this.lobbyFor(0);
  }

  get canStart(): boolean {
    return (
      this.game === null &&
      // During a series, the AI plays for anyone who is missing.
      (this.contest.isSeriesOn || this.guests.every((guest) => guest.connection)) &&
      this.entrants.length >= MIN_PLAYERS
    );
  }

  /** Everyone who is in the next game, by seat. */
  private get entrants(): Entrant[] {
    const everyone: Entrant[] = [
      ...this.people.map(({ token, name }) => ({ owner: token, name })),
      ...this.aiNames.slice(0, this.options.aiCount).map((name, i) => ({ owner: i, name })),
    ];
    return arrange(everyone, this.order);
  }

  private get people(): Member[] {
    return [this.host, ...this.guests];
  }

  /** Whether the guest at this index in the lobby's list can be reached right now. */
  isConnected(index: number): boolean {
    return Boolean(this.guests[index - 1]?.connection);
  }

  /** Chooses who takes over if the host goes, by index in the lobby's list, or nobody. */
  setCoHost(index: number | null) {
    this.coHost = index === null ? null : (this.guests[index - 1] ?? null);
    this.announceLobby();
  }

  /** Has everyone take turns in another order, given as the seats they have now. */
  setOrder(seats: readonly number[]) {
    const { entrants } = this;
    if (this.game || !isOrder(seats, entrants.length)) return;
    this.order = seats.map((seat) => entrants[seat].owner);
    this.contest.restartTurns();
    this.announceLobby();
  }

  setOptions(options: GameOptions) {
    if (options.hasVotes !== this.options.hasVotes) {
      this.isVoteSkipped = false;
      this.stopVote();
    }
    this.options = this.fitOptions(options);
    this.announceLobby();
  }

  /** Whether everyone should vote before the next game. */
  get needsVote(): boolean {
    return this.options.hasVotes && !this.isVoteSkipped;
  }

  /** Has everyone vote on the next game, which then starts unless the host turns it down. */
  openVote() {
    if (!this.canStart || this.ballot) return;
    this.isVoteSkipped = false;
    this.endBreak();
    if (this.contest.isSeriesOn) this.nextGame = { endsAt: null, timer: undefined };
    const choices = this.contest.drawChoices(this.options, this.entrants.length);
    this.ballot = new Ballot(++this.lastVoteId, choices, {
      onDecided: () => this.announceLobby(),
      onApproved: () => this.approveVote(),
    });
    this.announceLobby();
  }

  castVote(voteId: number, choice: number) {
    this.handleVote(this.host, voteId, choice);
  }

  /** Starts the game that won the vote, without waiting any longer. */
  approveVote() {
    const winner = this.ballot?.winner ?? null;
    if (winner === null) return;
    this.options = this.fitOptions({ ...this.options, ...this.ballot!.choices[winner] });
    this.stopVote();
    this.goOn();
  }

  /** Ends the vote, or turns down its result. The host then chooses the next game. */
  cancelVote() {
    if (!this.ballot) return;
    this.stopVote();
    this.isVoteSkipped = true;
    this.announceLobby();
  }

  private stopVote() {
    this.ballot?.stop();
    this.ballot = null;
  }

  private handleVote({ token }: Member, voteId: number, choice: number) {
    if (voteId !== this.ballot?.id || !this.ballot.cast(token, choice)) return;
    if (!this.decideIfDone()) this.announceLobby();
  }

  /** Ends the vote early if everyone is done. Returns whether it did. */
  private decideIfDone(): boolean {
    const { ballot } = this;
    if (!ballot || ballot.winner !== null) return false;
    if (!this.isEveryone((token) => ballot.hasVoted(token))) return false;
    ballot.decide();
    return true;
  }

  /** Whether something is true of everyone who is here, or may be back any moment. */
  private isEveryone(isTrue: (token: string) => boolean): boolean {
    const isGone = (guest: Guest) => !guest.connection && guest.aiTakesOverAt <= Date.now();
    return (
      isTrue(this.host.token) && this.guests.every((guest) => isTrue(guest.token) || isGone(guest))
    );
  }

  /** Handles someone connecting, whether new or returning. */
  accept(link: Connection) {
    const connection = keepAlive(link);
    if (this.closed) {
      connection.close();
      return;
    }
    const timeout = setTimeout(() => connection.close(), HELLO_TIMEOUT_MS);
    connection.onClose = () => clearTimeout(timeout);
    connection.onMessage = (data) => {
      const message = parseGuestMessage(data);
      if (message?.type !== 'hello') return;
      clearTimeout(timeout);
      if (message.version !== PROTOCOL_VERSION) reject(connection, 'version');
      else this.seat(connection, message.token, message.name);
    };
  }

  /** The host is done with the result of the last game. */
  setReady() {
    this.markReady(this.host);
  }

  /** Keeps the next game of a series from starting by itself. */
  hold() {
    if (!this.nextGame) return;
    clearTimeout(this.nextGame.timer);
    this.nextGame.endsAt = null;
    this.announceLobby();
  }

  /** Ends a series before its last game, without a winner. */
  endSeries() {
    if (this.game || !this.contest.isSeriesOn) return;
    this.contest.endSeries();
    this.endBreak();
    this.stopVote();
    this.removeAbsent();
    this.announceLobby();
  }

  /** Takes everyone back to 0, and a series back to its first game. */
  clearScore() {
    if (this.game) return;
    this.contest.clear();
    this.broadcast({ type: 'scoreCleared' });
    this.announceLobby();
  }

  /** Begins a game with everyone in the room, and a series if that is what the host chose. */
  start(): { state: GameState; session: GameSession } {
    if (!this.canStart) throw new Error('Not ready to start');
    this.endBreak();
    this.stopVote();
    this.isVoteSkipped = false;
    this.ready.clear();
    const { entrants } = this;
    const first = this.contest.startGame(entrants, this.options.gameCount);
    const standing = {
      ...this.options,
      scores: this.contest.listScores(entrants),
      series: this.contest.series,
    };
    const snapshot = {
      ...this.options,
      gameId: ++this.lastGameId,
      first,
      hintSeats: findHintSeats(standing),
      trailing: findTrailing(standing),
      seed: this.options.mode === 'party' ? Math.floor(Math.random() * SEEDS) : null,
      names: entrants.map(({ name }) => name),
      aiSeats: entrants.flatMap(({ owner }, seat) => (typeof owner === 'number' ? [seat] : [])),
      actions: [],
    };
    const game = this.beginGame(snapshot, entrants.map(({ owner }) => owner));
    findAway(game);
    this.announceLobby();
    this.guests.forEach((guest) => this.sendGame(guest, game));
    return this.resume()!;
  }

  /** The running game, if any, ready to be played from where it is. */
  resume(): { state: GameState; session: GameSession } | null {
    const { game } = this;
    return game && { state: restoreGame(game.snapshot)!, session: this.createSession(game) };
  }

  private beginGame(snapshot: RunningGame['snapshot'], owners: Owner[]): RunningGame {
    const game: RunningGame = {
      snapshot,
      // Only keeps time. `waitForGuest` decides what happens when it runs out.
      clock: new TurnClock(() => {}),
      owners,
      seats: owners.map((owner) => this.guests.find(({ token }) => token === owner) ?? null),
      hostSeat: owners.indexOf(this.host.token),
      away: new Set(),
      recheck: null,
      overruled: null,
      pause: null,
      isShowingPowerUp: false,
      pausesUsed: snapshot.names.map(() => 0),
      gate: new Gate(),
    };
    this.game = game;
    this.latestGame = game;
    return game;
  }

  /** Stops hosting. If there are guests, one of them takes over. */
  close(isLeaving: boolean) {
    this.closed = true;
    this.broadcast({ type: 'handOff', isLeaving });
    for (const { connection } of this.guests) {
      // Give the message a moment to go out before hanging up.
      if (connection) setTimeout(() => connection.close(), 500);
    }
    this.guests = [];
    this.endBreak();
    this.stopVote();
    this.endGame();
  }

  private createSession(game: RunningGame): GameSession {
    const { snapshot, hostSeat } = game;
    const { turnSeconds, timeUp } = snapshot;
    return {
      online: true,
      you: hostSeat,
      runsAI: true,
      away: game.away,
      timeUp,
      hidesPowerUps: snapshot.hidePowerUps,
      hintLimit: snapshot.hintLimit,
      hintSeats: snapshot.hintSeats,
      get pause() {
        return game.pause && { by: game.pause.by, endsAt: game.pause.endsAt, canResume: true };
      },
      get pausesLeft() {
        return PAUSES_PER_PLAYER - game.pausesUsed[hostSeat];
      },
      setPaused: (paused) => this.setPaused(game, hostSeat, paused),
      startTurn: () => {
        const endsAt = turnSeconds ? Date.now() + turnSeconds * 1000 : null;
        game.clock.start(endsAt);
        return endsAt;
      },
      setShowingPowerUp: (isShowing) => {
        game.isShowingPowerUp = isShowing;
        updateClock(game);
      },
      isLocalTurn: (state) => state.moverId === hostSeat,
      nextAction: async (state, signal) => {
        if (!getMover(state).isAI) return this.waitForGuest(game, state, signal);
        const action = await thinkAndChoose(state, snapshot.difficulty);
        await game.gate.pass();
        return action;
      },
      canUndo: () => false,
      actionPlayed: (action, _before, after) => this.recordAction(game, action, after),
      gameEnded: () => this.startBreak(),
      sendEmote: (playerId, emote) => this.passOnEmote(game, playerId, emote),
    };
  }

  private waitForGuest(game: RunningGame, state: GameState, signal: AbortSignal): Promise<Action> {
    const guest = game.seats[state.moverId]!;
    return new Promise((resolve) => {
      let takeover: ReturnType<typeof setTimeout> | undefined;
      const finish = (action: Action) => {
        clearTimeout(takeover);
        game.recheck = null;
        resolve(action);
      };
      game.recheck = () => {
        clearTimeout(takeover);
        const index = state.actions.length;
        const sent = guest.sent.get(index);
        if (sent !== undefined) {
          const action = fromWire(sent, state.board.size);
          if (isAllowed(state, action, game.snapshot)) {
            guest.sent.delete(index);
            finish(action);
            return;
          }
        }
        // What they did does not fit the game, so their board is out of step.
        if (guest.sent.size > 0) this.sendGame(guest, game);

        // Nobody is late during a pause. This is called again when it ends.
        if (game.pause) return;

        const { msLeft } = game.clock;
        const lateIn = msLeft === null ? Infinity : msLeft + LATE_MOVE_MS;
        const goneIn = guest.connection
          ? Infinity
          : Math.max(AI_THINK_MS, guest.aiTakesOverAt - Date.now());
        if (lateIn < goneIn) {
          takeover = setTimeout(() => {
            if (guest.connection) game.overruled = guest;
            finish(chooseTimeUpAction(state, game.snapshot.timeUp, chooseMove));
          }, lateIn);
        } else if (goneIn < Infinity) {
          takeover = setTimeout(() => finish(chooseMove(state)!), goneIn);
        }
      };
      signal.addEventListener('abort', () => clearTimeout(takeover), { once: true });
      game.recheck();
    });
  }

  private recordAction(game: RunningGame, played: Action, after: GameState) {
    if (this.game !== game) return;
    const { gameId, boardSize, actions } = game.snapshot;
    const action = toWire(played, boardSize);
    const index = actions.length;
    actions.push(action);
    if (!isTurnGoingOn(played, after)) game.clock.stop();
    for (const guest of getGuests(game)) {
      // Their device still shows it as their turn, so it needs the whole game again.
      if (guest === game.overruled) this.sendGame(guest, game);
      else guest.connection?.send({ type: 'action', gameId, index, action });
    }
    game.overruled = null;
    if (after.phase === 'gameover') this.finishGame(game);
  }

  /** Adds up the score and reopens the room. */
  private finishGame({ snapshot, owners }: RunningGame) {
    const { names, boardSize, actions } = snapshot;
    const entrants = names.map((name, seat): Entrant => ({ name, owner: owners[seat] }));
    const played = actions.map((action) => fromWire(action, boardSize));
    const { scoring } = this.options;
    this.contest.finishGame(entrants, openGame(snapshot), played, { ...snapshot, scoring });
    this.endGame();
    this.removeAbsent();
    // The host can still change this.
    if (!this.options.hasVotes) {
      const next = this.contest.pickNext(this.options, this.entrants.length);
      this.options = { ...this.options, ...next };
    }
    this.announceLobby();
  }

  /** Anyone who never came back loses their place, but not until the end of a series. */
  private removeAbsent(absent = this.guests.filter((guest) => !guest.connection)) {
    const isKept = (guest: Guest) => this.contest.isSeriesOn && !this.game && !guest.hasLeft;
    this.guests = this.guests.filter((guest) => !absent.includes(guest) || isKept(guest));
    if (this.game) return;
    if (this.contest.isSeriesOn && this.entrants.length < MIN_PLAYERS) this.endSeries();
  }

  /** Starts counting down to the next game, if there is one. */
  private startBreak() {
    if (this.closed || this.game || !this.contest.isSeriesOn || this.nextGame) return;
    if (this.needsVote && this.canStart) {
      this.openVote();
      return;
    }
    this.nextGame = {
      endsAt: Date.now() + BREAK_MS,
      timer: setTimeout(() => this.goOn(), BREAK_MS),
    };
    this.announceLobby();
  }

  private endBreak() {
    clearTimeout(this.nextGame?.timer);
    this.nextGame = null;
  }

  private goOn() {
    if (this.canStart) this.events.onNextGame();
    else if (this.contest.isSeriesOn) this.endSeries();
    else this.announceLobby();
  }

  private markReady({ token }: Member) {
    if (this.game || !this.contest.isSeriesOn) return;
    this.ready.add(token);
    if (!this.goOnIfReady()) this.announceLobby();
  }

  /** Cuts the break short if nobody needs it. Returns whether it did. */
  private goOnIfReady(): boolean {
    if (!this.nextGame?.endsAt || !this.isEveryone((token) => this.ready.has(token))) return false;
    this.goOn();
    return true;
  }

  private handleEmote(guest: Guest, gameId: number, emote: Emote) {
    const game = this.latestGame;
    if (gameId !== game?.snapshot.gameId) return;
    if (Date.now() - guest.lastEmoteAt < MIN_EMOTE_GAP_MS) return;
    guest.lastEmoteAt = Date.now();
    const seat = game.seats.indexOf(guest);
    if (seat === -1) return;
    this.passOnEmote(game, seat, emote);
    this.events.onEmote(seat, emote);
  }

  /** Tells everyone else what the player in `seat` said. */
  private passOnEmote(game: RunningGame, seat: number, emote: Emote) {
    const { gameId } = game.snapshot;
    game.seats.forEach((guest, i) => {
      if (i === seat) return;
      guest?.connection?.send({ type: 'emote', gameId, player: seat, emote } satisfies HostMessage);
    });
  }

  private endGame() {
    if (this.game?.pause) clearTimeout(this.game.pause.timer);
    this.game = null;
  }

  /** Anyone may pause. Only they or the host may resume, until the time limit. */
  private setPaused(game: RunningGame, seat: number, paused: boolean) {
    if (this.game !== game || paused === (game.pause !== null)) return;
    if (paused) {
      if (game.pausesUsed[seat] >= PAUSES_PER_PLAYER) return;
      game.pausesUsed[seat]++;
      this.pause(game, seat, MAX_PAUSE_MS);
      this.updateHeir();
    } else {
      if (seat !== game.hostSeat && seat !== game.pause!.by) return;
      clearTimeout(game.pause!.timer);
      game.pause = null;
      updateClock(game);
      game.gate.setClosed(false);
    }
    const { gameId } = game.snapshot;
    for (const guest of getGuests(game)) {
      const status = pauseStatusFor(game, game.seats.indexOf(guest));
      guest.connection?.send({ type: 'pause', gameId, ...status } satisfies HostMessage);
    }
    this.events.onStatus();
    game.recheck?.();
  }

  private pause(game: RunningGame, by: number, ms: number) {
    const timer = setTimeout(() => this.setPaused(game, game.hostSeat, false), ms);
    game.pause = { by, endsAt: Date.now() + ms, timer };
    updateClock(game);
    game.gate.setClosed(true);
  }

  private seat(connection: Connection, token: string, name: string) {
    let guest = this.guests.find((known) => known.token === token);
    if (guest) {
      if (guest.connection) reject(guest.connection, 'replaced');
      guest.connection = connection;
      guest.hasLeft = false;
    } else if (1 + this.guests.length >= MAX_PLAYERS) {
      reject(connection, 'full');
      return;
    } else {
      guest = {
        token,
        name: this.uniqueName(cleanName(name, 'Guest')),
        connection,
        hasLeft: false,
        aiTakesOverAt: 0,
        sent: new Map(),
        sync: 0,
        lastEmoteAt: 0,
      };
      this.guests.push(guest);
      this.options = this.fitOptions(this.options);
      this.nameAIs();
      // There is no result for them to look at.
      this.ready.add(token);
    }

    const member = guest;
    connection.onMessage = (data) => this.handleMessage(member, data);
    connection.onClose = () => this.handleDisconnect(member, RETURN_GRACE_MS);
    this.announceLobby();
    // Anyone who joined since it started waits for the next one.
    if (this.game?.seats.includes(member)) {
      this.updateAway(this.game);
      this.sendGame(member, this.game);
    }
  }

  private handleMessage(guest: Guest, data: unknown) {
    const message = parseGuestMessage(data);
    const isPlaying = this.game !== null && this.game.seats.includes(guest);
    if (message?.type === 'ready') {
      this.markReady(guest);
    } else if (message?.type === 'vote') {
      this.handleVote(guest, message.voteId, message.choice);
    } else if (message?.type === 'leave') {
      guest.connection?.close();
      this.handleDisconnect(guest, 0);
      // Nobody should have to wait for someone who has gone for good.
      const { game } = this;
      if (game?.pause && game.seats[game.pause.by] === guest) {
        this.setPaused(game, game.hostSeat, false);
      }
    } else if (message?.type === 'emote') {
      this.handleEmote(guest, message.gameId, message.emote);
    } else if (!isPlaying) {
      // Nothing else makes sense from someone without a seat.
    } else if (message?.type === 'pause' && message.gameId === this.game?.snapshot.gameId) {
      this.setPaused(this.game, this.game.seats.indexOf(guest), message.paused);
    } else if (message?.type === 'action' && message.gameId === this.game?.snapshot.gameId) {
      // Done on a board that has been replaced since, or far more than is possible.
      if (message.sync !== guest.sync || guest.sent.size >= MAX_SENT) return;
      // Too late: this has been settled, and the guest has been sent the result.
      if (message.index < this.game.snapshot.actions.length) return;
      guest.sent.set(message.index, message.action);
      // If the game is not waiting for this guest yet, this keeps until it is.
      this.game.recheck?.();
    }
  }

  private handleDisconnect(guest: Guest, graceMs: number) {
    guest.connection = null;
    guest.sent.clear();
    guest.aiTakesOverAt = Date.now() + graceMs;
    guest.hasLeft = graceMs === 0;
    if (this.game?.seats.includes(guest)) {
      this.updateAway(this.game);
      return;
    }
    this.removeAbsent([guest]);
    if (!this.guests.includes(guest)) this.ballot?.withdraw(guest.token);
    if (this.ballot && !this.canStart) this.stopVote();
    if (!this.decideIfDone() && !this.goOnIfReady()) this.announceLobby();
  }

  private updateAway(game: RunningGame) {
    findAway(game);
    this.broadcast({ type: 'away', players: [...game.away] });
    this.updateHeir();
    this.events.onStatus();
    game.recheck?.();
  }

  private announceLobby() {
    if (this.closed) return;
    this.contest.setPresent(this.entrants);
    this.guests.forEach((guest, i) => {
      guest.connection?.send({ type: 'lobby', lobby: this.lobbyFor(i + 1) } satisfies HostMessage);
    });
    this.updateHeir();
    this.events.onLobby(this.lobby);
  }

  /** Keeps whoever is next in line ready, because the host can drop out at any moment. */
  private updateHeir() {
    const { game } = this;
    const connected = [this.coHost, ...this.guests].filter((guest) => guest?.connection);
    // Someone who is not in the game could not carry it on.
    const heir = connected.find((guest) => game?.seats.includes(guest)) ?? connected[0];
    if (this.heir && this.heir !== heir) tellHeir(this.heir, null);
    this.heir = heir ?? null;
    if (!heir) return;

    const members = [{ ...this.host, hasLeft: false }, ...this.guests].map(
      ({ name, token, hasLeft }) => ({ name, token, hasLeft }),
    );
    tellHeir(heir, {
      members,
      order: this.order,
      seats: game?.seats.includes(heir) ? game.owners : null,
      pausesUsed: game?.pausesUsed ?? [],
      lastGameId: this.lastGameId,
      ...this.contest.saved,
    });
  }

  private forgetAbsent() {
    if (this.closed || this.game) return;
    this.removeAbsent();
    this.announceLobby();
  }

  /** Leaves room for everyone who is here. */
  private fitOptions(options: GameOptions): GameOptions {
    const freeSeats = MAX_PLAYERS - 1 - this.guests.length;
    return { ...options, aiCount: Math.min(options.aiCount, freeSeats) };
  }

  /** `index` is that of the receiver in the list of people. */
  private lobbyFor(index: number): Lobby {
    const { ballot, contest, entrants, nextGame, people } = this;
    const indexOf = ({ owner }: Entrant) =>
      typeof owner === 'number'
        ? people.length + owner
        : people.findIndex(({ token }) => token === owner);
    const order = entrants.map(indexOf);
    const endsAt = nextGame?.endsAt ?? null;
    const coHost = this.coHost ? this.guests.indexOf(this.coHost) + 1 : 0;
    return {
      ...this.options,
      players: people.map(({ name }) => name),
      you: order.indexOf(index),
      first: contest.findFirst(entrants),
      startsVote: this.needsVote,
      inGame: this.game !== null,
      coHost: coHost || null,
      aiNames: this.aiNames.slice(0, this.options.aiCount),
      order,
      scores: contest.listScores(entrants),
      series: contest.series,
      break: nextGame && {
        msLeft: endsAt && Math.max(0, endsAt - Date.now()),
        ready: entrants.flatMap(({ owner }, seat) =>
          typeof owner === 'string' && this.ready.has(owner) ? [seat] : [],
        ),
      },
      vote: ballot && {
        id: ballot.id,
        choices: ballot.choices,
        votes: ballot.countVotes(entrants.map(({ owner }) => owner)),
        winner: ballot.winner,
        msLeft: ballot.msLeft,
      },
    };
  }

  /** Names every AI player, including anew if someone in the room has the same name. */
  private nameAIs() {
    const people = this.people.map(({ name }) => name.toLowerCase());
    const isFree = (name: string) => !people.includes(name.toLowerCase());
    const spare = generateNames(3 * MAX_PLAYERS).filter(
      (name) => isFree(name) && !this.aiNames.includes(name),
    );
    this.aiNames = Array.from({ length: MAX_PLAYERS }, (_, i) => {
      const current = this.aiNames[i];
      return current !== undefined && isFree(current) ? current : spare.pop()!;
    });
  }

  /** Has a guest start again from here. Whatever they did that is still on its way is void. */
  private sendGame(guest: Guest, game: RunningGame) {
    guest.sent.clear();
    const you = game.seats.indexOf(guest);
    const turnMs = game.snapshot.turnSeconds * 1000;
    const snapshot: GameSnapshot = {
      ...game.snapshot,
      ...pauseStatusFor(game, you),
      sync: ++guest.sync,
      you,
      away: [...game.away],
      turnMsLeft: Math.max(0, game.clock.msLeft ?? turnMs),
    };
    guest.connection?.send({ type: 'game', game: snapshot } satisfies HostMessage);
  }

  private broadcast(message: HostMessage) {
    this.guests.forEach((guest) => guest.connection?.send(message));
  }

  /** Two people called Joe become "Joe" and "Joe 2". */
  private uniqueName(name: string): string {
    const taken = this.lobby.players;
    let candidate = name;
    for (let n = 2; taken.includes(candidate); n++) {
      const suffix = ` ${n}`;
      candidate = name.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix;
    }
    return candidate;
  }
}

/** The time for a turn stands still during a pause, and while a power-up is shown. */
function updateClock({ clock, pause, isShowingPowerUp }: RunningGame) {
  clock.setPaused(pause !== null || isShowingPowerUp);
}

/** Brings up to date who is disconnected. */
function findAway({ seats, away }: RunningGame) {
  away.clear();
  seats.forEach((guest, seat) => {
    if (guest && !guest.connection) away.add(seat);
  });
}

/** The people in a game, besides the host. */
function getGuests({ seats }: RunningGame): Guest[] {
  return seats.filter((guest) => guest !== null);
}

function tellHeir(guest: Guest, succession: Succession | null) {
  guest.connection?.send({ type: 'succession', succession } satisfies HostMessage);
}

function pauseStatusFor({ pause, pausesUsed }: RunningGame, seat: number): PauseStatus {
  return {
    pausedBy: pause?.by ?? null,
    pauseMsLeft: pause ? Math.max(0, pause.endsAt - Date.now()) : 0,
    pausesLeft: PAUSES_PER_PLAYER - pausesUsed[seat],
  };
}

/**
 * Guests place balls, use power-ups and ask for hints. Anything else is only allowed as the
 * agreed result of running late.
 */
function isAllowed(
  state: GameState,
  action: Action,
  snapshot: Pick<GameSnapshot, 'timeUp' | 'hintLimit' | 'hintSeats'>,
): boolean {
  const { timeUp } = snapshot;
  const isAgreed =
    typeof action === 'object' ||
    (action === 'hint' && countHintsLeft(state, state.moverId, snapshot) > 0) ||
    (action === 'skip' && timeUp === 'skip') ||
    (action === 'handOver' && timeUp === 'next');
  return isAgreed && playAction(state, action) !== null;
}

function reject(connection: Connection, reason: RejectReason) {
  connection.onMessage = null;
  connection.onClose = null;
  connection.send({ type: 'rejected', reason } satisfies HostMessage);
  setTimeout(() => connection.close(), 500);
}
