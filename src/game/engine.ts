import type { GameState, MoveRecord } from './types';
import { cloneBoard, createBoard, placeBall, getValidMoves, getCellCounts, getActivePlayers, checkWinner, getThreshold, getCell } from './board';

export function createGame(playerCount: number, aiCount: number, boardSize: number): GameState {
  // AI players are the LAST players in the list
  const players = Array.from({ length: playerCount }, (_, i) => ({
    id: i,
    color: (['cyan', 'magenta', 'yellow', 'green', 'orange', 'blue'] as const)[i],
    isAI: i >= (playerCount - aiCount),
    name: i >= (playerCount - aiCount) ? `AI ${i - (playerCount - aiCount) + 1}` : `Player ${i + 1}`,
  }));

  return {
    board: createBoard(boardSize),
    players,
    currentPlayerIndex: 0,
    phase: 'playing',
    moveHistory: [],
    winner: null,
    playersWhoHavePlayed: new Set(),
  };
}

export function makeMove(state: GameState, x: number, y: number): { newState: GameState; captured: { x: number; y: number }[]; exploded: boolean } {
  if (state.phase !== 'playing') {
    return { newState: state, captured: [], exploded: false };
  }

  const player = state.players[state.currentPlayerIndex];
  const newState: GameState = {
    ...state,
    board: cloneBoard(state.board),
    moveHistory: [...state.moveHistory],
    playersWhoHavePlayed: new Set(state.playersWhoHavePlayed),
  };

  const cell = getCell(newState.board, x, y);
  if (!cell) {
    return { newState: state, captured: [], exploded: false };
  }

  if (cell.owner !== null && cell.owner !== player.id) {
    return { newState: state, captured: [], exploded: false };
  }

  const boardBefore = cloneBoard(newState.board);
  const result = placeBall(newState.board, x, y, player.id);

  if (result === -1) {
    return { newState: state, captured: [], exploded: false };
  }

  const exploded = result > 1;

  // Find captured cells (cells that changed ownership or were cleared)
  const captured: { x: number; y: number }[] = [];
  for (let cy = 0; cy < newState.board.size; cy++) {
    for (let cx = 0; cx < newState.board.size; cx++) {
      const before = boardBefore.cells[cy][cx];
      const after = newState.board.cells[cy][cx];
      if (before && after) {
        if (before.owner !== after.owner || before.count !== after.count) {
          captured.push({ x: cx, y: cy });
        }
      }
    }
  }

  // Record move
  const move: MoveRecord = {
    x,
    y,
    playerId: player.id,
    capturedCells: captured,
  };
  newState.moveHistory.push(move);
  newState.playersWhoHavePlayed.add(player.id);

  // Check winner
  const winner = checkWinner(newState.board, newState.playersWhoHavePlayed);
  if (winner !== null) {
    newState.phase = 'gameover';
    newState.winner = winner === -1 ? null : winner; // -1 = draw, set winner to null
    return { newState, captured, exploded };
  }

  // Next player
  newState.currentPlayerIndex = (newState.currentPlayerIndex + 1) % newState.players.length;

  return { newState, captured, exploded };
}

export function undoMove(state: GameState): GameState {
  if (state.moveHistory.length === 0) return state;

  const lastMove = state.moveHistory[state.moveHistory.length - 1];
  const newHistory = state.moveHistory.slice(0, -1);

  // Rebuild board from scratch up to the move before last
  let board = createBoard(state.board.size);
  const playedSet = new Set<number>();
  for (let i = 0; i < newHistory.length; i++) {
    const move = newHistory[i];
    placeBoard(board, move.x, move.y, move.playerId);
    playedSet.add(move.playerId);
  }

  return {
    ...state,
    board,
    moveHistory: newHistory,
    currentPlayerIndex: lastMove.playerId,
    phase: 'playing',
    winner: null,
    playersWhoHavePlayed: playedSet,
  };
}

function placeBoard(board: ReturnType<typeof createBoard>, x: number, y: number, playerId: number) {
  placeBall(board, x, y, playerId);
}

export function getAIMove(state: GameState): { x: number; y: number } | null {
  const validMoves = getValidMoves(state.board, state.currentPlayerIndex);
  if (validMoves.length === 0) return null;

  // Simple AI: prefer moves that trigger explosions, then moves near own balls
  let bestMove = validMoves[0];
  let bestScore = -Infinity;

  for (const move of validMoves) {
    let score = 0;
    const cell = getCell(state.board, move.x, move.y);
    if (!cell) continue;

    const threshold = getThreshold(state.board.size, move.x, move.y);

    // Bonus for completing a detonation
    if (cell.owner === state.currentPlayerIndex && cell.count + 1 >= threshold) {
      score += 100;
    }

    // Bonus for placing near own balls
    const neighbors = [
      [move.x - 1, move.y], [move.x + 1, move.y],
      [move.x, move.y - 1], [move.x, move.y + 1],
    ];
    for (const [nx, ny] of neighbors) {
      const n = getCell(state.board, nx, ny);
      if (n && n.owner === state.currentPlayerIndex) {
        score += 10;
      }
    }

    // Penalty for placing near opponent's balls (they might capture)
    for (const [nx, ny] of neighbors) {
      const n = getCell(state.board, nx, ny);
      if (n && n.owner !== null && n.owner !== state.currentPlayerIndex) {
        score -= 5;
      }
    }

    // Prefer center
    const center = Math.floor(state.board.size / 2);
    const distToCenter = Math.abs(move.x - center) + Math.abs(move.y - center);
    score += (state.board.size - distToCenter);

    // Add small random factor
    score += Math.random() * 2;

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  return bestMove;
}