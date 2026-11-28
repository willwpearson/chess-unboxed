/**
 * Comprehensive Game Management System
 * Handles game initialization, turn management, move validation, and game state transitions
 */

import { Chess } from 'chess.js';
import { WraparoundChessEngine } from './chessEngine';
import { normalizeColor, normalizePieceType } from './utils';
import { 
  GameState, 
  GameMode, 
  GameVariant, 
  GameStatus, 
  GameResult, 
  GameEndReason,
  Player, 
  ChessMove, 
  GamePosition, 
  PieceColor, 
  Square, 
  ChessPiece,
  PieceType,
  TimeControl,
  BotConfig,
  BotDifficulty
} from '@/types/game';

export interface GameInitializationOptions {
  mode: GameMode;
  variant: GameVariant;
  players: {
    white: Player;
    black: Player;
  };
  timeControl?: TimeControl;
  fen?: string;
}

export interface MoveValidationResult {
  isValid: boolean;
  move?: ChessMove;
  error?: string;
  gameEnd?: {
    result: GameResult;
    reason: GameEndReason;
  };
}

export interface GameAnalysis {
  isCheck: boolean;
  isCheckmate: boolean;
  isDraw: boolean;
  isStalemate: boolean;
  gameResult: GameResult;
  endReason?: GameEndReason;
  legalMoves: number;
}

/**
 * Comprehensive game management class
 */
export class GameManager {
  private engine: Chess | WraparoundChessEngine;
  private gameState: GameState;
  private moveCount: number = 0;
  private positionHistory: string[] = [];

  constructor(options: GameInitializationOptions) {
    this.gameState = this.initializeGameState(options);
    this.engine = this.createEngine(options.variant, options.fen);
    if (this.engine instanceof WraparoundChessEngine) {
      // The wrap engine is the source of truth (castling rights, en passant,
      // clocks), and accepts positions chess.js would judge by standard rules.
      this.gameState.position = this.engine.getGamePosition();
    }
    this.positionHistory.push(this.engine.fen());
  }

  /**
   * Initialize a new game state
   */
  private initializeGameState(options: GameInitializationOptions): GameState {
    const now = Date.now();
    
    return {
      gameId: `${options.mode}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      mode: options.mode,
      variant: options.variant,
      status: 'active',
      result: 'ongoing',
      position: this.createInitialPosition(options.fen),
      moves: [],
      moveHistory: [],
      players: options.players,
      timeControl: options.timeControl,
      startedAt: now,
      createdAt: now,
      updatedAt: now
    };
  }

  /**
   * Create appropriate chess engine based on variant
   */
  private createEngine(variant: GameVariant, fen?: string): Chess | WraparoundChessEngine {
    const isWraparound = variant === 'unboxed' || variant === 'programming_unboxed';
    
    if (isWraparound) {
      return new WraparoundChessEngine(fen, true);
    } else {
      const chess = new Chess();
      if (fen) {
        try {
          chess.load(fen);
        } catch (error) {
          console.warn('Invalid FEN provided, using default position:', error);
        }
      }
      return chess;
    }
  }

  /**
   * Create initial chess position
   */
  private createInitialPosition(fen?: string): GamePosition {
    const chess = new Chess();
    if (fen) {
      try {
        chess.load(fen);
      } catch (error) {
        console.warn('Invalid FEN, using default position');
      }
    }

    const board = chess.board();
    const position: Record<Square, ChessPiece | null> = {};

    // Convert chess.js board to our format
    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const square = `${String.fromCharCode(97 + file)}${8 - rank}` as Square;
        const piece = board[rank][file];
        
        if (piece) {
          position[square] = {
            type: normalizePieceType(piece.type),
            color: normalizeColor(piece.color)
          };
        } else {
          position[square] = null;
        }
      }
    }

    return {
      board: position,
      turn: chess.turn() === 'w' ? 'white' : 'black',
      castling: {
        whiteKingside: chess.getCastlingRights('w').k,
        whiteQueenside: chess.getCastlingRights('w').q,
        blackKingside: chess.getCastlingRights('b').k,
        blackQueenside: chess.getCastlingRights('b').q,
      },
      enPassantTarget: undefined, // TODO: Extract from FEN when available
      halfmoveClock: 0, // TODO: Extract from FEN
      fullmoveNumber: chess.moveNumber()
    };
  }

  /**
   * Validate and make a move
   */
  public makeMove(from: Square, to: Square, promotion?: PieceType): MoveValidationResult {
    try {
      // Validate it's the correct player's turn
      const currentPlayer = this.getCurrentPlayer();
      const piece = this.gameState.position.board[from];

      if (!piece) {
        return { isValid: false, error: 'No piece at source square' };
      }

      if (normalizeColor(piece.color) !== currentPlayer) {
        return { isValid: false, error: 'Not your turn' };
      }

      // Attempt the move using appropriate engine
      let moveResult: ChessMove | null = null;
      let algebraicNotation = '';

      if (this.engine instanceof WraparoundChessEngine) {
        moveResult = this.engine.makeMove(from, to, promotion);
        if (moveResult) {
          algebraicNotation = this.generateAlgebraicNotation(moveResult);
        }
      } else {
        // Convert promotion piece type to chess.js format
        const chessPromotion = promotion ? this.convertToChessJSPromotion(promotion) : undefined;
        
        const chessMove = this.engine.move({
          from: from,
          to: to,
          promotion: chessPromotion
        });

        if (chessMove) {
          algebraicNotation = chessMove.san;
          moveResult = {
            from,
            to,
            piece: piece,
            captured: chessMove.captured ? {
              type: chessMove.captured as PieceType,
              color: chessMove.color === 'w' ? 'black' : 'white'
            } : undefined,
            promotion: chessMove.promotion as PieceType | undefined,
            castling: chessMove.flags.includes('k') ? 'kingside' : 
                     chessMove.flags.includes('q') ? 'queenside' : undefined,
            enPassant: chessMove.flags.includes('e'),
            timestamp: Date.now()
          };
        }
      }

      if (!moveResult) {
        return { isValid: false, error: 'Invalid move' };
      }


      // Update game state
      this.updateGameStateAfterMove(moveResult, algebraicNotation);

      // Analyze new position
      const analysis = this.analyzePosition();
      let gameEnd = undefined;

      if (analysis.gameResult !== 'ongoing') {
        gameEnd = {
          result: analysis.gameResult,
          reason: analysis.endReason!
        };
        this.endGame(analysis.gameResult, analysis.endReason!);
      }

      return {
        isValid: true,
        move: moveResult,
        gameEnd
      };

    } catch (error) {
      console.error('Move validation error:', error);
      return { isValid: false, error: 'Move validation failed' };
    }
  }

  /**
   * Update game state after a successful move
   */
  private updateGameStateAfterMove(move: ChessMove, algebraicNotation: string): void {
    const now = Date.now();

    // Add move to history
    this.gameState.moves.push(move);
    this.gameState.moveHistory.push(algebraicNotation);

    // Update position
    this.gameState.position = this.getCurrentPosition();
    
    // Update timestamps
    this.gameState.lastMoveAt = now;
    this.gameState.updatedAt = now;

    // Add to position history for draw detection
    this.positionHistory.push(this.engine.fen());
    this.moveCount++;
  }

  /**
   * Get current board position from engine
   */
  private getCurrentPosition(): GamePosition {
    if (this.engine instanceof WraparoundChessEngine) {
      return this.engine.getGamePosition();
    } else {
      const chess = this.engine;
      const board = chess.board();
      const position: Record<Square, ChessPiece | null> = {};

      // Convert chess.js board to our format
      for (let rank = 0; rank < 8; rank++) {
        for (let file = 0; file < 8; file++) {
          const square = `${String.fromCharCode(97 + file)}${8 - rank}` as Square;
          const piece = board[rank][file];
          
          if (piece) {
            position[square] = {
              type: normalizePieceType(piece.type),
              color: normalizeColor(piece.color)
            };
          } else {
            position[square] = null;
          }
        }
      }

      return {
        board: position,
        turn: chess.turn() === 'w' ? 'white' : 'black',
        castling: {
          whiteKingside: chess.getCastlingRights('w').k,
          whiteQueenside: chess.getCastlingRights('w').q,
          blackKingside: chess.getCastlingRights('b').k,
          blackQueenside: chess.getCastlingRights('b').q,
        },
        enPassantTarget: undefined, // TODO: Extract from FEN when available
        halfmoveClock: 0, // TODO: Extract from FEN
        fullmoveNumber: chess.moveNumber()
      };
    }
  }

  /**
   * Analyze current position for game end conditions
   */
  private analyzePosition(): GameAnalysis {
    const isCheck = this.engine.inCheck();
    const isCheckmate = this.engine.isCheckmate();
    const isDraw = this.engine.isDraw();
    
    // Additional draw detection
    const isStalemate = !isCheck && this.getLegalMoves().length === 0;
    const isThreefoldRepetition = this.checkThreefoldRepetition();
    const isFiftyMoveRule = this.checkFiftyMoveRule();
    const isInsufficientMaterial = this.checkInsufficientMaterial();

    let gameResult: GameResult = 'ongoing';
    let endReason: GameEndReason | undefined;

    if (isCheckmate) {
      gameResult = this.getCurrentPlayer() === 'white' ? 'black-wins' : 'white-wins';
      endReason = 'checkmate';
    } else if (isStalemate) {
      gameResult = 'draw';
      endReason = 'stalemate';
    } else if (isThreefoldRepetition) {
      gameResult = 'draw';
      endReason = 'threefold-repetition';
    } else if (isFiftyMoveRule) {
      gameResult = 'draw';
      endReason = 'fifty-move-rule';
    } else if (isInsufficientMaterial) {
      gameResult = 'draw';
      endReason = 'insufficient-material';
    } else if (isDraw) {
      gameResult = 'draw';
      endReason = 'stalemate'; // Default draw reason
    }

    return {
      isCheck,
      isCheckmate,
      isDraw: gameResult === 'draw',
      isStalemate,
      gameResult,
      endReason,
      legalMoves: this.getLegalMoves().length
    };
  }

  /**
   * Check for threefold repetition
   */
  private checkThreefoldRepetition(): boolean {
    if (this.engine instanceof WraparoundChessEngine) {
      return this.engine.isThreefoldRepetition();
    }
    
    const currentPosition = this.engine.fen().split(' ')[0]; // Board position only
    let count = 0;
    
    for (const position of this.positionHistory) {
      if (position.split(' ')[0] === currentPosition) {
        count++;
        if (count >= 3) return true;
      }
    }
    
    return false;
  }

  /**
   * Check for fifty-move rule
   */
  private checkFiftyMoveRule(): boolean {
    return this.engine instanceof WraparoundChessEngine
      ? this.engine.isFiftyMoveRule()
      : this.engine.isDrawByFiftyMoves();
  }

  /**
   * Check for insufficient material
   */
  private checkInsufficientMaterial(): boolean {
    return this.engine.isInsufficientMaterial();
  }

  /**
   * Get all legal moves for current position
   */
  private getLegalMoves(): string[] {
    if (this.engine instanceof WraparoundChessEngine) {
      return this.engine.allLegalMoves().map((m) => `${m.from}${m.to}`);
    } else {
      return this.engine.moves();
    }
  }

  /**
   * Convert our promotion piece type to chess.js format
   */
  private convertToChessJSPromotion(piece: PieceType): string {
    switch (piece) {
      case 'queen': return 'q';
      case 'rook': return 'r';
      case 'bishop': return 'b';
      case 'knight': return 'n';
      default: return 'q'; // Default to queen
    }
  }

  /**
   * Generate algebraic notation for a move (for wraparound moves)
   */
  private generateAlgebraicNotation(move: ChessMove): string {
    // Simplified algebraic notation generation
    const pieceSymbol = move.piece.type === 'pawn' ? '' : 
                       move.piece.type.charAt(0).toUpperCase();
    
    let notation = pieceSymbol;
    
    if (move.captured) {
      if (move.piece.type === 'pawn') {
        notation += move.from.charAt(0); // File of capturing pawn
      }
      notation += 'x';
    }
    
    notation += move.to;
    
    if (move.promotion) {
      notation += '=' + move.promotion.charAt(0).toUpperCase();
    }
    
    if (move.castling) {
      notation = move.castling === 'kingside' ? 'O-O' : 'O-O-O';
    }

    // TODO: Add check/checkmate indicators

    return notation;
  }

  /**
   * End the game with a result and reason
   */
  private endGame(result: GameResult, reason: GameEndReason): void {
    const now = Date.now();
    
    this.gameState.status = 'finished';
    this.gameState.result = result;
    this.gameState.endReason = reason;
    this.gameState.endedAt = now;
    this.gameState.updatedAt = now;
  }

  /**
   * Resign the game
   */
  public resign(player: PieceColor): void {
    const result: GameResult = player === 'white' ? 'black-wins' : 'white-wins';
    this.endGame(result, 'resignation');
  }

  /**
   * Forfeit the game on behalf of a player who has gone unresponsive
   * (heartbeat-based abandonment detection, see src/lib/server/abandonment.ts)
   */
  public forfeitByAbandonment(abandoningPlayer: PieceColor): void {
    const result: GameResult = abandoningPlayer === 'white' ? 'black-wins' : 'white-wins';
    this.endGame(result, 'abandoned');
  }

  /**
   * Forfeit as a mutual/rated draw when BOTH players are detected as
   * abandoned (no surviving participant to credit a win to — see
   * src/lib/server/abandonment.ts's sweepGloballyAbandonedGames)
   */
  public forfeitByMutualAbandonment(): void {
    this.endGame('draw', 'abandoned');
  }

  /**
   * Offer/accept draw
   */
  public offerDraw(): void {
    this.endGame('draw', 'draw-agreement');
  }

  /**
   * Get current player to move
   */
  public getCurrentPlayer(): PieceColor {
    return this.gameState.position.turn;
  }

  /**
   * Get legal moves for a specific square
   */
  public getLegalMovesForSquare(square: Square): Square[] {
    if (this.engine instanceof WraparoundChessEngine) {
      return this.engine.getLegalMoves(square);
    } else {
      const moves = this.engine.moves({ square: square as any, verbose: true });
      return moves.map(move => move.to as Square);
    }
  }

  /**
   * Get current game state
   */
  public getGameState(): GameState {
    return { ...this.gameState };
  }

  /**
   * Get current FEN string
   */
  public getFEN(): string {
    return this.engine.fen();
  }

  /**
   * Check if game is over
   */
  public isGameOver(): boolean {
    return this.gameState.status === 'finished';
  }

  /**
   * Get game analysis
   */
  public getAnalysis(): GameAnalysis {
    return this.analyzePosition();
  }
}

/**
 * Bot move generation utilities
 */
export class BotManager {
  private difficulty: BotDifficulty;
  private gameManager: GameManager;

  constructor(gameManager: GameManager, difficulty: BotDifficulty) {
    this.gameManager = gameManager;
    this.difficulty = difficulty;
  }

  /**
   * Generate bot move based on difficulty
   */
  public async generateMove(): Promise<ChessMove | null> {
    if (this.gameManager.isGameOver()) {
      return null;
    }

    // Add thinking delay based on difficulty
    const thinkingTime = this.getThinkingTime();
    await new Promise(resolve => setTimeout(resolve, thinkingTime));

    const legalMoves = this.getAllLegalMoves();
    if (legalMoves.length === 0) {
      return null;
    }

    switch (this.difficulty) {
      case 'Beginner':
        return this.generateRandomMove(legalMoves);
      case 'Intermediate':
        return this.generateBasicMove(legalMoves);
      case 'Advanced':
        return this.generateTacticalMove(legalMoves);
      case 'Grandmaster':
        return this.generateStrategicMove(legalMoves);
      default:
        return this.generateRandomMove(legalMoves);
    }
  }

  private getThinkingTime(): number {
    switch (this.difficulty) {
      case 'Beginner': return 500;
      case 'Intermediate': return 1000;
      case 'Advanced': return 1500;
      case 'Grandmaster': return 2000;
      default: return 500;
    }
  }

  private getAllLegalMoves(): { from: Square; to: Square; piece: ChessPiece }[] {
    const moves: { from: Square; to: Square; piece: ChessPiece }[] = [];
    const gameState = this.gameManager.getGameState();
    
    for (const square in gameState.position.board) {
      const piece = gameState.position.board[square as Square];
      if (piece && normalizeColor(piece.color) === gameState.position.turn) {
        const legalMoves = this.gameManager.getLegalMovesForSquare(square as Square);
        for (const to of legalMoves) {
          moves.push({ from: square as Square, to, piece });
        }
      }
    }
    
    return moves;
  }

  private generateRandomMove(legalMoves: { from: Square; to: Square; piece: ChessPiece }[]): ChessMove | null {
    if (legalMoves.length === 0) return null;
    
    const randomMove = legalMoves[Math.floor(Math.random() * legalMoves.length)];
    return {
      from: randomMove.from,
      to: randomMove.to,
      piece: randomMove.piece,
      timestamp: Date.now()
    };
  }

  private generateBasicMove(legalMoves: { from: Square; to: Square; piece: ChessPiece }[]): ChessMove | null {
    // Prefer captures, then random
    const gameState = this.gameManager.getGameState();
    const captures = legalMoves.filter(move => 
      gameState.position.board[move.to] !== null
    );
    
    if (captures.length > 0) {
      const randomCapture = captures[Math.floor(Math.random() * captures.length)];
      return {
        from: randomCapture.from,
        to: randomCapture.to,
        piece: randomCapture.piece,
        captured: gameState.position.board[randomCapture.to] || undefined,
        timestamp: Date.now()
      };
    }
    
    return this.generateRandomMove(legalMoves);
  }

  private generateTacticalMove(legalMoves: { from: Square; to: Square; piece: ChessPiece }[]): ChessMove | null {
    // TODO: Implement basic tactical evaluation
    return this.generateBasicMove(legalMoves);
  }

  private generateStrategicMove(legalMoves: { from: Square; to: Square; piece: ChessPiece }[]): ChessMove | null {
    // TODO: Implement strategic evaluation
    return this.generateTacticalMove(legalMoves);
  }
}

/**
 * Factory function to create a new game
 */
export function createGame(options: GameInitializationOptions): GameManager {
  return new GameManager(options);
}

/**
 * Factory function to create bot player
 */
export function createBotPlayer(name: string, color: PieceColor, difficulty: BotDifficulty): Player {
  const rating: Record<BotDifficulty, number> = {
    Beginner: 800,
    Intermediate: 1200,
    Advanced: 1600,
    Grandmaster: 2000,
  };

  return {
    id: `bot-${difficulty}-${Date.now()}`,
    name: `${name} (${difficulty})`,
    color,
    isBot: true,
    rating: rating[difficulty],
  };
}

/**
 * Factory function to create human player
 */
export function createHumanPlayer(name: string, color: PieceColor, rating: number = 1200): Player {
  return {
    id: `human-${Date.now()}`,
    name,
    color,
    isBot: false,
    rating
  };
}