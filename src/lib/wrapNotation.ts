/**
 * Wrap-aware move notation (SAN) and PGN for Chess Unboxed. Implements
 * docs/WRAP_RULES.md §6.
 *
 * A move is fully identified by its from/to squares (plus promotion): a rook
 * reaching a square the short or the long way round lands in the same
 * position, so standard SAN is unambiguous once disambiguation is worked out
 * against the *wrap* legal moves. The wrap marker (⟲) is display-only — it is
 * never needed to read a move back, and the parser ignores it.
 *
 * Pure: built on ./wrapBoard, no logging, no mutation of inputs.
 */

import type { GameResult, GameState, PieceType } from '@/types/game';
import {
  STARTING_FEN,
  FenError,
  applyMove,
  fileOf,
  generateLegalMoves,
  hasLegalMoves,
  isInCheck,
  legalMovesFrom,
  parseFen,
  rankOf,
  squareIndex,
  squareName,
  toFen,
  type PromotionType,
  type WrapMove,
  type WrapPosition,
} from './wrapBoard';

export const WRAP_MARKER = '⟲';
export const PGN_VARIANT = 'Chess Unboxed';
/** Upper bound on PGN text accepted by parsePgn (it may come from users). */
export const MAX_PGN_LENGTH = 100_000;

export type PgnResult = '1-0' | '0-1' | '1/2-1/2' | '*';
const RESULTS: readonly PgnResult[] = ['1-0', '0-1', '1/2-1/2', '*'];

const RESULT_TO_PGN: Record<GameResult, PgnResult> = {
  'white-wins': '1-0', 'black-wins': '0-1', draw: '1/2-1/2', ongoing: '*',
};
export const toPgnResult = (result: GameResult | undefined): PgnResult =>
  (result && RESULT_TO_PGN[result]) || '*';

export class NotationError extends Error {}

const LETTER: Record<PieceType, string> = {
  king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: '',
};
const LETTER_TO_TYPE: Record<string, PieceType> = {
  K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight',
};
const fileChar = (sq: number) => String.fromCharCode(97 + fileOf(sq));

// ---------------------------------------------------------------------------
// SAN
// ---------------------------------------------------------------------------

/** File/rank prefix needed to tell `move` apart from same-type rivals. */
function disambiguation(pos: WrapPosition, move: WrapMove): string {
  const rivals: number[] = [];
  for (let sq = 0; sq < 64; sq++) {
    const p = pos.board[sq];
    if (sq === move.from || p?.type !== move.piece.type || p.color !== move.piece.color) continue;
    if (legalMovesFrom(pos, sq).some((m) => m.to === move.to)) rivals.push(sq);
  }
  if (rivals.length === 0) return '';
  if (!rivals.some((sq) => fileOf(sq) === fileOf(move.from))) return fileChar(move.from);
  if (!rivals.some((sq) => rankOf(sq) === rankOf(move.from))) return String(rankOf(move.from) + 1);
  return squareName(move.from);
}

/**
 * SAN for a legal `move` in `pos`, e.g. "Rxa1+", "hxa6", "e8=Q#", "O-O".
 * With `wrapMarker`, moves that cross the a/h seam get ⟲ before any +/#.
 */
export function moveToSan(pos: WrapPosition, move: WrapMove, opts: { wrapMarker?: boolean } = {}): string {
  let san: string;
  if (move.castling) {
    san = move.castling === 'kingside' ? 'O-O' : 'O-O-O';
  } else {
    const capture = move.captured ? 'x' : '';
    const to = squareName(move.to);
    san = move.piece.type === 'pawn'
      ? `${capture ? fileChar(move.from) : ''}${capture}${to}${move.promotion ? `=${LETTER[move.promotion]}` : ''}`
      : `${LETTER[move.piece.type]}${disambiguation(pos, move)}${capture}${to}`;
  }
  if (opts.wrapMarker && move.wrapped) san += WRAP_MARKER;
  const next = applyMove(pos, move);
  if (isInCheck(next)) san += hasLegalMoves(next) ? '+' : '#';
  return san;
}

const SAN_RE = /^([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=?([QRBN]))?$/;

/**
 * Finds the legal move `san` names in `pos`. Accepts the wrap marker, check
 * and annotation suffixes, "e.p.", 0-0 castling and over-disambiguation
 * ("Nb1c3"). Throws NotationError if the move is unreadable, illegal or
 * ambiguous.
 */
export function sanToMove(pos: WrapPosition, san: string): WrapMove {
  const core = san
    .replace(/e\.p\./g, '')
    .replace(/[⟲↺↔↕↗⤴]/g, '')
    .replace(/[+#!?]+$/, '')
    .trim();
  const legal = generateLegalMoves(pos);

  let candidates: WrapMove[];
  const castle = /^[O0]-[O0](-[O0])?$/.exec(core);
  if (castle) {
    const side = castle[1] ? 'queenside' : 'kingside';
    candidates = legal.filter((m) => m.castling === side);
  } else {
    const match = SAN_RE.exec(core);
    if (!match) throw new NotationError(`Unreadable move "${san}"`);
    const [, letter, file, rank, capture, to, promo] = match;
    const type: PieceType = letter ? LETTER_TO_TYPE[letter] : 'pawn';
    const toSq = squareIndex(to);
    candidates = legal.filter((m) =>
      m.piece.type === type &&
      m.to === toSq &&
      !m.castling &&
      (!file || fileOf(m.from) === file.charCodeAt(0) - 97) &&
      (!rank || rankOf(m.from) === Number(rank) - 1) &&
      (promo ? m.promotion === LETTER_TO_TYPE[promo] : !m.promotion) &&
      // Pawns: "x" decides push vs capture. Pieces: "x" is optional.
      (type === 'pawn' ? !!capture === !!m.captured : !capture || !!m.captured),
    );
  }

  if (candidates.length === 0) throw new NotationError(`Illegal move "${san}"`);
  if (candidates.length > 1) throw new NotationError(`Ambiguous move "${san}"`);
  return candidates[0];
}

// ---------------------------------------------------------------------------
// Replaying move lists
// ---------------------------------------------------------------------------

export interface MoveInput {
  from: string;
  to: string;
  promotion?: PieceType | PromotionType;
}

export interface Replay {
  startFen: string;
  moves: WrapMove[];
  sans: string[];
  /** Position before each move, plus the final position (length = moves + 1). */
  positions: WrapPosition[];
}

/** Ply label for errors: "12." for White, "12..." for Black. */
const plyLabel = (pos: WrapPosition) => `${pos.fullmove}${pos.turn === 'white' ? '.' : '...'}`;

function parseStartFen(fen: string): WrapPosition {
  try {
    return parseFen(fen);
  } catch (err) {
    if (err instanceof FenError) throw new NotationError(`Invalid FEN: ${err.message}`);
    throw err;
  }
}

/**
 * Replays from/to moves (the shape games are stored in) and returns their
 * SAN. Like the engine, a promotion with no piece given becomes a queen.
 */
export function replayMoves(moves: readonly MoveInput[], startFen: string = STARTING_FEN): Replay {
  let pos = parseStartFen(startFen);
  const out: Replay = { startFen, moves: [], sans: [], positions: [pos] };
  for (const input of moves) {
    const from = squareIndex(input.from);
    const to = squareIndex(input.to);
    const piece = from >= 0 ? pos.board[from] : null;
    const candidates = piece?.color === pos.turn
      ? legalMovesFrom(pos, from).filter((m) => m.to === to)
      : [];
    const move = candidates[0]?.promotion
      ? candidates.find((m) => m.promotion === (input.promotion ?? 'queen'))
      : candidates[0];
    if (!move) throw new NotationError(`${plyLabel(pos)} ${input.from}-${input.to} is not legal`);
    out.sans.push(moveToSan(pos, move));
    out.moves.push(move);
    pos = applyMove(pos, move);
    out.positions.push(pos);
  }
  return out;
}

// ---------------------------------------------------------------------------
// PGN
// ---------------------------------------------------------------------------

export interface PgnInfo {
  white: string;
  black: string;
  result?: PgnResult;
  event?: string;
  site?: string;
  /** Any Date-parsable value or a PGN "YYYY.MM.DD" string. Defaults to today. */
  date?: string | Date;
  round?: string;
  startFen?: string;
}

/** PGN tag values for a stored game (players, result, start date). */
export function pgnInfoForGame(game: Pick<GameState, 'players' | 'result' | 'createdAt'>): Omit<PgnInfo, 'startFen'> {
  return {
    white: game.players.white.name,
    black: game.players.black.name,
    result: toPgnResult(game.result),
    date: new Date(game.createdAt),
  };
}

const escapeTag = (value: string) =>
  value.replace(/[\r\n]+/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

function pgnDate(date: string | Date | undefined): string {
  if (typeof date === 'string' && /^[\d?]{4}\.[\d?]{2}\.[\d?]{2}$/.test(date)) return date;
  const d = date === undefined ? new Date() : new Date(date);
  if (Number.isNaN(d.getTime())) return '????.??.??';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`;
}

function wrapLines(tokens: string[], width = 80): string {
  const lines: string[] = [];
  let line = '';
  for (const token of tokens) {
    if (line && line.length + 1 + token.length > width) {
      lines.push(line);
      line = token;
    } else {
      line = line ? `${line} ${token}` : token;
    }
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

/**
 * PGN for a game stored as from/to moves. Movetext is plain SAN (no wrap
 * marker); the Variant tag says which rules to replay it under. Throws
 * NotationError if a move is illegal.
 */
export function generatePgn(moves: readonly MoveInput[], info: PgnInfo): string {
  const startFen = info.startFen ?? STARTING_FEN;
  const replay = replayMoves(moves, startFen);
  const result = info.result ?? '*';

  const tags: [string, string][] = [
    ['Event', info.event ?? 'Chess Unboxed Game'],
    ['Site', info.site ?? 'Chess Unboxed'],
    ['Date', pgnDate(info.date)],
    ['Round', info.round ?? '-'],
    ['White', info.white],
    ['Black', info.black],
    ['Result', result],
    ['Variant', PGN_VARIANT],
  ];
  if (toFen(replay.positions[0]) !== STARTING_FEN) {
    tags.push(['SetUp', '1'], ['FEN', toFen(replay.positions[0])]);
  }

  const tokens: string[] = [];
  replay.sans.forEach((san, i) => {
    const pos = replay.positions[i];
    if (pos.turn === 'white') tokens.push(`${pos.fullmove}.`);
    else if (i === 0) tokens.push(`${pos.fullmove}...`);
    tokens.push(san);
  });
  tokens.push(result);

  const header = tags.map(([k, v]) => `[${k} "${escapeTag(v)}"]`).join('\n');
  return `${header}\n\n${wrapLines(tokens)}\n`;
}

export interface PgnGame extends Replay {
  headers: Record<string, string>;
  result: PgnResult;
  finalFen: string;
}

/** Removes {comments}, ;comments, (variations) and $NAGs from movetext. */
function stripMovetext(text: string): string {
  let out = '';
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') {
      const end = text.indexOf('}', i);
      if (end < 0) throw new NotationError('Unclosed { comment');
      i = end;
      out += ' ';
    } else if (ch === ';') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
      out += ' ';
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      if (depth === 0) throw new NotationError('Unbalanced ) in movetext');
      depth--;
      out += ' ';
    } else if (depth === 0) {
      out += ch;
    }
  }
  if (depth !== 0) throw new NotationError('Unclosed ( variation');
  return out.replace(/\$\d+/g, ' ');
}

/**
 * Parses one PGN game and replays it under the wrap rules. Throws
 * NotationError on oversized input, a non-Unboxed Variant tag, a bad FEN or
 * any illegal/ambiguous move.
 */
export function parsePgn(text: string): PgnGame {
  if (typeof text !== 'string') throw new NotationError('PGN must be a string');
  if (text.length > MAX_PGN_LENGTH) throw new NotationError('PGN is too long');

  const headers: Record<string, string> = {};
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === '') continue;
    if (!line.startsWith('[')) break;
    const tag = /^\[([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\]$/.exec(line);
    if (!tag) throw new NotationError(`Malformed tag: ${line.slice(0, 80)}`);
    headers[tag[1]] = tag[2].replace(/\\(.)/g, '$1');
  }

  const variant = headers.Variant;
  if (variant !== undefined && variant.trim().toLowerCase() !== PGN_VARIANT.toLowerCase()) {
    throw new NotationError(`Unsupported variant "${variant}"`);
  }

  const tokens = stripMovetext(lines.slice(i).join('\n'))
    .replace(/\d+\.(\.\.)?/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let result: PgnResult = RESULTS.includes(headers.Result as PgnResult) ? (headers.Result as PgnResult) : '*';
  const last = tokens[tokens.length - 1];
  if (RESULTS.includes(last as PgnResult)) {
    result = last as PgnResult;
    tokens.pop();
  }

  const startFen = headers.FEN ?? STARTING_FEN;
  let pos = parseStartFen(startFen);
  const game: PgnGame = {
    headers, result, startFen, finalFen: '', moves: [], sans: [], positions: [pos],
  };
  for (const token of tokens) {
    let move: WrapMove;
    try {
      move = sanToMove(pos, token);
    } catch (err) {
      if (err instanceof NotationError) throw new NotationError(`${plyLabel(pos)} ${err.message}`);
      throw err;
    }
    game.sans.push(moveToSan(pos, move));
    game.moves.push(move);
    pos = applyMove(pos, move);
    game.positions.push(pos);
  }
  game.finalFen = toFen(pos);
  return game;
}
