import { createBoard, findGrid } from './board';
import type { Board, GameState, PartyState } from './types';

/**
 * Builds a board from rows such as '.. a1 ##': '..' is empty and '##' is a gap. Otherwise
 * the letter is the owner (a = player 0) and the digit is the ball count.
 */
export function parseBoard(...rows: string[]): Board {
  const board = createBoard(rows.length);
  rows.forEach((row, y) =>
    row.split(' ').forEach((token, x) => {
      if (token === '..') return;
      board.cells[y][x] = token === '##' ? null : { owner: token.charCodeAt(0) - 97, count: Number(token[1]) };
    }),
  );
  // The gaps can be anywhere, whatever shapes there are in the game.
  return { ...board, grid: findGrid(board.cells, board.shape) };
}

export function formatBoard(board: Board): string[] {
  return board.cells.map((row) =>
    row
      .map((cell) => {
        if (cell === null) return '##';
        return cell.owner === null ? '..' : String.fromCharCode(97 + cell.owner) + cell.count;
      })
      .join(' '),
  );
}

/**
 * Everything about a game on one line, except for how it got there. It is the same for any version
 * of the game, whatever it is written in, so that they can be compared. See `docs/design/`.
 */
export function formatState({
  board,
  currentPlayerId,
  moverId,
  winnerId,
  party,
}: Pick<GameState, 'board' | 'currentPlayerId' | 'moverId' | 'winnerId' | 'party'>): string {
  const cells = formatBoard(board).map((row, y) =>
    row
      .split(' ')
      .map((text, x) => {
        const special = board.cells[y][x]?.special;
        return special ? `${text}${special.kind[0]}${special.left}` : text;
      })
      .join(' '),
  );
  const winner = winnerId ?? '-';
  return [cells.join('/'), currentPlayerId, moverId, winner, party ? formatParty(party) : '-'].join('|');
}

const SKIPPED = { due: 1, done: 2 };

function formatParty(party: PartyState): string {
  const { zone } = party;
  const list = (items: readonly unknown[], separator = ',') => items.join(separator) || '-';
  return [
    party.random >>> 0,
    party.round,
    party.turnsLeft,
    list(party.points),
    list(party.offers.map((offer) => list(offer ?? [], '+'))),
    list(party.saved.map((saved) => list(saved, '+'))),
    party.used,
    list(party.crates.map(({ x, y, isLocked }) => `${x}.${y}${isLocked ? 'L' : ''}`)),
    list(party.shields.map(({ x, y, playerId }) => `${x}.${y}.${playerId}`)),
    list(party.grounded),
    party.clearsLeft,
    zone
      ? [zone.kind, zone.x, zone.y, zone.width, zone.height, zone.closesAt, zone.opensAt].join('.')
      : '-',
    list(party.quietTurns),
    list(party.missed),
    list(party.skipped.map((skipped) => (skipped ? SKIPPED[skipped] : 0))),
  ].join(';');
}
