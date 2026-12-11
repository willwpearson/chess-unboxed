import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type { GameState, GameMode, UIState, Square, ChessPiece, ChessMove, GameVariant, BotConfig, PieceColor } from '@/types/game';
import { GameManager, BotManager, createGame, createBotPlayer, createHumanPlayer } from '@/lib/gameManager';
import { loadGameManager, type GameRow } from '@/lib/server/gameSession';
import { supabase } from '@/lib/supabase';
import { HEARTBEAT_INTERVAL_MS } from '@/lib/abandonmentConfig';
import { createLogger } from '@/lib/logger';
import { ratingResultFromRow, type RatingResult } from '@/lib/ratingResult';
import { declinedOffers, offerStateFromRow, type OfferState } from '@/lib/gameOffers';
import { RttEstimator } from '@/lib/lagCompensation';
import { clockStateFromRow, endedOnTime, ServerClockOffset, type GameClockState } from '@/lib/gameClock';

const log = createLogger('store/gameStore');

/** Round-trip samples for the active game, reported with each move. */
const moveRtt = new RttEstimator();

/** This client's offset from server time, sampled from heartbeat responses. */
const serverClock = new ServerClockOffset();

/** A timeout claim is on its way; don't send another until it answers. */
let claimInFlight = false;

const NO_OFFERS: OfferState & { drawDeclined: boolean; rematchDeclined: boolean } = {
  drawOfferedBy: null,
  rematchOfferedBy: null,
  rematchGameId: null,
  drawDeclined: false,
  rematchDeclined: false,
};

/**
 * POSTs a /api/games/[id]/<action> request. Returns the response's `data`
 * (or `{}`) on success, null on failure; failures are logged, not thrown.
 */
async function postGameAction(gameId: string, action: string): Promise<Record<string, any> | null> {
  try {
    const response = await fetch(`/api/games/${gameId}/${action}`, { method: 'POST', credentials: 'include' });
    const body = await response.json();
    if (!body.success) {
      log.warn(`Game action ${action} failed`, { err: body.error });
      return null;
    }
    return body.data ?? {};
  } catch (error) {
    log.error(`Game action ${action} failed`, { err: error });
    return null;
  }
}

interface GameStore {
  // Current game state
  currentGame: GameState | null;
  gameManager: GameManager | null;
  botManager: BotManager | null;
  gameHistory: GameState[];

  // Multiplayer (mode 'private'/'ranked'/'casual') state
  activeGameId: string | null;
  myColor: PieceColor | null;
  realtimeChannel: RealtimeChannel | null;
  drawOfferedBy: PieceColor | null;
  /** This player's rating change once the server has applied it (rated games only). */
  myRatingResult: RatingResult | null;
  rematchOfferedBy: PieceColor | null;
  /** Set once a rematch is accepted; the game page navigates to it. */
  rematchGameId: string | null;
  /** My last draw / rematch offer was declined (cleared when I offer again). */
  drawDeclined: boolean;
  rematchDeclined: boolean;
  heartbeatIntervalId: ReturnType<typeof setInterval> | null;
  /** The server's clock fields for the active game (null when untimed or offline). */
  clock: GameClockState | null;
  /** Add to Date.now() to estimate the server's time (see ServerClockOffset). */
  serverOffsetMs: number;

  // UI state
  ui: UIState;

  // Game management actions
  initializeGame: (mode: GameMode, variant: GameVariant, botConfig?: BotConfig) => Promise<boolean>;
  initializeMultiplayerGame: (gameId: string, userId: string) => Promise<boolean>;
  initPuzzle: (puzzle: { startingFen: string; sideToMove: PieceColor }) => void;
  subscribeToGame: (gameId: string) => void;
  unsubscribeFromGame: () => void;
  makeMove: (from: Square, to: Square, promotion?: string) => Promise<boolean>;
  resignGame: () => Promise<void>;
  offerDraw: () => Promise<void>;
  acceptDraw: () => Promise<void>;
  declineDraw: () => Promise<void>;
  offerRematch: () => Promise<void>;
  acceptRematch: () => Promise<void>;
  declineRematch: () => Promise<void>;
  /** Asks the server to end the game because the side to move ran out of time. */
  claimTimeout: () => Promise<void>;
  getLegalMoves: (square: Square) => Square[];
  getCurrentFEN: () => string | null;
  
  // Legacy actions (for backward compatibility)
  setCurrentGame: (game: GameState | null) => void;
  updateGameState: (updates: Partial<GameState>) => void;
  addToHistory: (game: GameState) => void;
  clearHistory: () => void;
  
  // UI actions
  setSelectedSquare: (square: Square | null) => void;
  setPossibleMoves: (moves: Square[]) => void;
  setDraggedPiece: (piece: { piece: ChessPiece; from: Square } | null) => void;
  showPromotionDialog: (square: Square) => void;
  hidePromotionDialog: () => void;
  clearUI: () => void;
  
}

const initialUIState: UIState = {
  selectedSquare: null,
  possibleMoves: [],
  draggedPiece: null,
  showPromotionDialog: false,
  promotionSquare: null,
};

export const useGameStore = create<GameStore>()(
  devtools(
    (set, get) => {
      // Applies an opponent-driven update (a new move, or a resign/draw-accept/
      // timeout that ends the game without one) to the local GameManager.
      // Reuses GameManager.makeMove()/resign()/offerDraw() as the single apply
      // mechanism instead of a second parallel state-mutation path — for the
      // no-new-move-but-status-changed case, the color passed to resign() is
      // derived explicitly from the row's winner_id (the loser), not from
      // "whichever local player is acting," so it's correctly attributed even
      // though the end came from the opponent's action, not ours.
      const handleRemoteGameUpdate = (row: Record<string, any>) => {
        const { gameManager } = get();
        if (!gameManager) return;

        const localMoveCount = gameManager.getGameState().moves.length;
        const remoteMoves: ChessMove[] = row.moves ?? [];

        if (remoteMoves.length > localMoveCount) {
          for (let i = localMoveCount; i < remoteMoves.length; i++) {
            const move = remoteMoves[i];
            const result = gameManager.makeMove(move.from as Square, move.to as Square, move.promotion as any);
            if (!result.isValid) {
              log.error('Failed to apply remote move', { err: result.error, move });
              break;
            }
          }
        } else if (row.status === 'abandoned' && !gameManager.isGameOver()) {
          if (row.winner_id === null) {
            // Both players abandoned — no one to credit a win to.
            gameManager.forfeitByMutualAbandonment();
          } else {
            const abandoningColor: PieceColor = row.winner_id === row.white_player_id ? 'black' : 'white';
            gameManager.forfeitByAbandonment(abandoningColor);
          }
        } else if (row.status === 'completed' && !gameManager.isGameOver()) {
          if (row.winner_id) {
            const loserColor: PieceColor = row.winner_id === row.white_player_id ? 'black' : 'white';
            if (endedOnTime(clockStateFromRow(row), loserColor)) {
              gameManager.loseOnTime(loserColor);
            } else {
              gameManager.resign(loserColor);
            }
          } else {
            gameManager.offerDraw();
          }
        }

        const updatedGameState = gameManager.getGameState();
        const previous = get();
        const offers = offerStateFromRow(row);
        const declined = declinedOffers(previous, offers, row, previous.myColor);
        set({
          currentGame: {
            ...updatedGameState,
            players: {
              white: { ...updatedGameState.players.white, timeRemaining: row.white_time_ms ?? updatedGameState.players.white.timeRemaining },
              black: { ...updatedGameState.players.black, timeRemaining: row.black_time_ms ?? updatedGameState.players.black.timeRemaining },
            },
          },
          clock: clockStateFromRow(row),
          ...offers,
          // Sticky until I offer again, so the notice survives later updates.
          drawDeclined: (declined.drawDeclined || previous.drawDeclined) && row.status === 'in_progress',
          rematchDeclined: declined.rematchDeclined || (previous.rematchDeclined && offers.rematchOfferedBy === null),
          myRatingResult: ratingResultFromRow(row, previous.myColor),
        });
        get().addToHistory(updatedGameState);
      };

      // Re-reads the game row and applies it: used when the server may have
      // ended the game (a heartbeat, a timeout claim, a refused move) and
      // Realtime might not deliver it (dev mode, or a dropped connection).
      const refreshGame = async (gameId: string) => {
        try {
          const response = await fetch(`/api/games?id=${gameId}`, { credentials: 'include' });
          const body = await response.json();
          if (body.game && get().activeGameId === gameId) handleRemoteGameUpdate(body.game);
        } catch (error) {
          log.error('Failed to refresh game', { err: error });
        }
      };

      return {
      currentGame: null,
      gameManager: null,
      botManager: null,
      gameHistory: [],
      activeGameId: null,
      myColor: null,
      realtimeChannel: null,
      myRatingResult: null,
      ...NO_OFFERS,
      heartbeatIntervalId: null,
      clock: null,
      serverOffsetMs: 0,
      ui: initialUIState,

      // Enhanced game management actions
      initializeGame: async (mode: GameMode, variant: GameVariant, botConfig?: BotConfig): Promise<boolean> => {
        try {
          // Create players
          const humanPlayer = createHumanPlayer('You', 'white', 1200);
          let botPlayer = null;
          
          if (mode === 'bot' && botConfig) {
            botPlayer = createBotPlayer('Bot', 'black', botConfig.difficulty);
          }

          // Create game manager
          const gameManager = createGame({
            mode,
            variant,
            players: {
              white: humanPlayer,
              black: botPlayer || humanPlayer // Fallback for non-bot modes
            }
          });

          // Create bot manager if needed
          let botManager = null;
          if (mode === 'bot' && botConfig) {
            botManager = new BotManager(gameManager, botConfig.difficulty);
          }

          // Update store
          set({ 
            gameManager, 
            botManager,
            currentGame: gameManager.getGameState()
          });

          get().addToHistory(gameManager.getGameState());
          return true;
        } catch (error) {
          log.error('Failed to initialize game', { err: error });
          return false;
        }
      },

      initializeMultiplayerGame: async (gameId: string, userId: string): Promise<boolean> => {
        try {
          const response = await fetch(`/api/games?id=${gameId}`, { credentials: 'include' });
          const body = await response.json();
          const row: GameRow & Record<string, any> = body.game;
          if (!row) {
            log.error('Failed to load game', { err: body.error });
            return false;
          }

          const gameManager = loadGameManager(row);
          const myColor: PieceColor = row.white_player_id === userId ? 'white' : 'black';

          // Close any stale channel/heartbeat directly (not via
          // unsubscribeFromGame — that also clears activeGameId/myColor/
          // drawOfferedBy, which would wipe out the values this same call is
          // about to set below).
          const { realtimeChannel: staleChannel, heartbeatIntervalId: staleHeartbeatId } = get();
          if (staleChannel) supabase.removeChannel(staleChannel);
          if (staleHeartbeatId) clearInterval(staleHeartbeatId);

          set({
            gameManager,
            botManager: null,
            currentGame: gameManager.getGameState(),
            activeGameId: gameId,
            myColor,
            ...NO_OFFERS,
            ...offerStateFromRow(row),
            myRatingResult: ratingResultFromRow(row, myColor),
            clock: clockStateFromRow(row),
          });

          // Replaying the moves can't tell a resignation, timeout or
          // abandonment happened, so apply the row's end state too.
          if (row.status !== 'in_progress') handleRemoteGameUpdate(row);

          get().addToHistory(gameManager.getGameState());
          get().subscribeToGame(gameId);
          return true;
        } catch (error) {
          log.error('Failed to initialize multiplayer game', { err: error });
          return false;
        }
      },

      // Puzzle mode: a local-only GameManager built from a puzzle's starting
      // FEN, no DB game/activeGameId. Reusing this store (rather than
      // forking ChessBoard) is deliberate — ChessBoard hard-depends on
      // useGameStore() for square-selection/drag UI state and legal-move
      // lookups with no prop escape hatch, so giving it a real gameManager
      // here is the lowest-effort way to get correct board interaction for
      // a puzzle position. Puzzle-specific bookkeeping (move index, hints,
      // attempt result, the practice queue) lives in usePuzzleStore instead
      // of here, layered on top of this gameManager.
      initPuzzle: (puzzle: { startingFen: string; sideToMove: PieceColor }) => {
        const { realtimeChannel: staleChannel, heartbeatIntervalId: staleHeartbeatId } = get();
        if (staleChannel) supabase.removeChannel(staleChannel);
        if (staleHeartbeatId) clearInterval(staleHeartbeatId);

        const white = createHumanPlayer('Solver', 'white', 1200);
        const black = createHumanPlayer('Solver', 'black', 1200);
        const gameManager = createGame({
          mode: 'casual',
          variant: 'unboxed',
          players: { white, black },
          fen: puzzle.startingFen,
        });

        set({
          gameManager,
          botManager: null,
          currentGame: gameManager.getGameState(),
          activeGameId: null,
          myColor: puzzle.sideToMove,
          realtimeChannel: null,
          heartbeatIntervalId: null,
          clock: null,
          ...NO_OFFERS,
          myRatingResult: null,
        });
        get().clearUI();
      },

      subscribeToGame: (gameId: string) => {
        // Heartbeat is plain fetch-based (see src/app/api/games/[gameId]/heartbeat)
        // and runs regardless of Realtime availability — it's also how the
        // opponent's own presence gets refreshed, and how this client learns
        // an opponent was forfeited for going quiet (see abandonment.ts).
        // The heartbeat also samples this client's round-trip time, which
        // each move reports for lag compensation (src/lib/lagCompensation.ts).
        // One beat goes out straight away so the first move has a sample.
        // Its server timestamp also gives the offset the clock display
        // needs to agree with the server on when a flag falls.
        moveRtt.reset();
        serverClock.reset();
        set({ serverOffsetMs: 0 });
        const beat = async () => {
          try {
            const sentAt = performance.now();
            const sentAtWall = Date.now();
            const response = await fetch(`/api/games/${gameId}/heartbeat`, {
              method: 'POST',
              credentials: 'include',
            });
            moveRtt.add(performance.now() - sentAt);
            const body = await response.json();
            serverClock.add(sentAtWall, Date.now(), body.timestamp);
            if (get().serverOffsetMs !== serverClock.value) set({ serverOffsetMs: serverClock.value });
            if (body.success && body.data.status !== 'in_progress') {
              await refreshGame(gameId);
            }
          } catch (error) {
            log.error('Heartbeat failed', { err: error });
          }
        };
        void beat();
        const heartbeatIntervalId = setInterval(beat, HEARTBEAT_INTERVAL_MS);
        set({ heartbeatIntervalId });

        // In dev mode (NEXT_PUBLIC_DEV_MODE=true) `supabase` resolves to the
        // in-memory devDb mock, which has no `.channel()` — there's no
        // Postgres WAL to subscribe to. Skip Realtime there rather than
        // throwing; opponent moves just won't live-sync in dev mode without
        // a manual refresh (no polling fallback for in-game moves, unlike
        // the lobby waiting room, since polling every move would be noisy).
        if (typeof supabase.channel !== 'function') return;

        const channel = supabase
          .channel(`game:${gameId}`)
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
            (payload: { new: Record<string, any> }) => handleRemoteGameUpdate(payload.new)
          )
          .subscribe();
        set({ realtimeChannel: channel });
      },

      unsubscribeFromGame: () => {
        const { realtimeChannel, heartbeatIntervalId } = get();
        if (realtimeChannel) {
          supabase.removeChannel(realtimeChannel);
        }
        if (heartbeatIntervalId) {
          clearInterval(heartbeatIntervalId);
        }
        set({ realtimeChannel: null, activeGameId: null, myColor: null, ...NO_OFFERS, myRatingResult: null, heartbeatIntervalId: null, clock: null });
      },

      makeMove: async (from: Square, to: Square, promotion?: string): Promise<boolean> => {
        const { gameManager, botManager, currentGame, activeGameId } = get();
        if (!gameManager) return false;

        if (currentGame?.mode !== 'bot' && activeGameId) {
          try {
            const sentAt = performance.now();
            const response = await fetch(`/api/games/${activeGameId}/move`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ from, to, promotion, rttMs: moveRtt.estimate() }),
            });
            moveRtt.add(performance.now() - sentAt);
            const body = await response.json();
            if (!body.success) {
              log.warn('Move rejected by server', { err: body.error });
              // 409: the game moved on without us (e.g. my flag fell and the
              // server ended the game), so pick up its real state.
              if (response.status === 409) await refreshGame(activeGameId);
              return false;
            }

            // Server already validated the move — this local call is view-sync,
            // not a second validation pass.
            const result = gameManager.makeMove(from, to, promotion as any);
            if (!result.isValid) {
              log.error('Local replay of a server-confirmed move failed unexpectedly', { err: result.error });
              return false;
            }

            const updatedGameState = gameManager.getGameState();
            const { clock } = get();
            const newClock = body.data?.clock;
            set({
              currentGame: updatedGameState,
              clock:
                clock && newClock
                  ? {
                      ...clock,
                      ...newClock,
                      turn: body.data.turn ?? clock.turn,
                      ...(body.data.gameEnd ? { status: 'completed', ended_at: newClock.last_move_at } : {}),
                    }
                  : clock,
            });
            get().addToHistory(updatedGameState);
            get().clearUI();
            return true;
          } catch (error) {
            log.error('Move failed', { err: error });
            return false;
          }
        }

        try {
          // Make player move
          const result = gameManager.makeMove(from, to, promotion as any);
          
          if (!result.isValid) {
            log.warn('Invalid move', { err: result.error });
            return false;
          }

          // Update game state
          const updatedGameState = gameManager.getGameState();
          set({ currentGame: updatedGameState });
          get().addToHistory(updatedGameState);

          // Clear UI selection
          get().clearUI();

          // If game ended, don't make bot move
          if (result.gameEnd) {
            return true;
          }

          // Make bot move if it's bot's turn
          if (botManager && updatedGameState.position.turn === 'black' && !gameManager.isGameOver()) {
            setTimeout(async () => {
              try {
                const botMove = await botManager.generateMove();
                if (botMove) {
                  const botResult = gameManager.makeMove(botMove.from, botMove.to, botMove.promotion);
                  if (botResult.isValid) {
                    const finalGameState = gameManager.getGameState();
                    set({ currentGame: finalGameState });
                    get().addToHistory(finalGameState);
                  } else {
                    log.error('Bot produced an invalid move', { err: botResult.error, move: botMove, fen: gameManager.getFEN() });
                  }
                }
              } catch (error) {
                log.error('Bot move failed', { err: error });
              }
            }, 100); // Small delay for better UX
          }

          return true;
        } catch (error) {
          log.error('Move failed', { err: error });
          return false;
        }
      },

      resignGame: async () => {
        const { gameManager, currentGame, activeGameId, myColor } = get();
        if (!gameManager) return;

        if (currentGame?.mode !== 'bot' && activeGameId && myColor) {
          try {
            const response = await fetch(`/api/games/${activeGameId}/resign`, {
              method: 'POST',
              credentials: 'include',
            });
            const body = await response.json();
            if (!body.success) {
              log.warn('Resign failed', { err: body.error });
              return;
            }
            gameManager.resign(myColor);
            const updatedGameState = gameManager.getGameState();
            set({ currentGame: updatedGameState });
            get().addToHistory(updatedGameState);
          } catch (error) {
            log.error('Resign failed', { err: error });
          }
          return;
        }

        const currentPlayer = gameManager.getCurrentPlayer();
        gameManager.resign(currentPlayer);

        const updatedGameState = gameManager.getGameState();
        set({ currentGame: updatedGameState });
        get().addToHistory(updatedGameState);
      },

      offerDraw: async () => {
        const { gameManager, currentGame, activeGameId, myColor } = get();
        if (!gameManager) return;

        if (currentGame?.mode !== 'bot' && activeGameId) {
          try {
            const response = await fetch(`/api/games/${activeGameId}/draw-offer`, {
              method: 'POST',
              credentials: 'include',
            });
            const body = await response.json();
            if (!body.success) {
              log.warn('Draw offer failed', { err: body.error });
              return;
            }
            set({ drawOfferedBy: myColor, drawDeclined: false });
          } catch (error) {
            log.error('Draw offer failed', { err: error });
          }
          return;
        }

        gameManager.offerDraw();

        const updatedGameState = gameManager.getGameState();
        set({ currentGame: updatedGameState });
        get().addToHistory(updatedGameState);
      },

      acceptDraw: async () => {
        const { gameManager, currentGame, activeGameId } = get();
        if (!gameManager || currentGame?.mode === 'bot' || !activeGameId) return;

        try {
          const response = await fetch(`/api/games/${activeGameId}/draw-accept`, {
            method: 'POST',
            credentials: 'include',
          });
          const body = await response.json();
          if (!body.success) {
            log.warn('Accept draw failed', { err: body.error });
            return;
          }
          gameManager.offerDraw();
          const updatedGameState = gameManager.getGameState();
          set({ currentGame: updatedGameState, drawOfferedBy: null });
          get().addToHistory(updatedGameState);
        } catch (error) {
          log.error('Accept draw failed', { err: error });
        }
      },

      declineDraw: async () => {
        const { activeGameId } = get();
        if (!activeGameId) return;
        if (await postGameAction(activeGameId, 'draw-decline')) {
          set({ drawOfferedBy: null });
        }
      },

      offerRematch: async () => {
        const { activeGameId, myColor } = get();
        if (!activeGameId) return;
        const data = await postGameAction(activeGameId, 'rematch-offer');
        if (!data) return;
        // The opponent had already asked, so this started the rematch.
        if (data.gameId) {
          set({ rematchGameId: data.gameId, rematchOfferedBy: null });
        } else {
          set({ rematchOfferedBy: myColor, rematchDeclined: false });
        }
      },

      acceptRematch: async () => {
        const { activeGameId } = get();
        if (!activeGameId) return;
        const data = await postGameAction(activeGameId, 'rematch-accept');
        if (data?.gameId) {
          set({ rematchGameId: data.gameId, rematchOfferedBy: null });
        }
      },

      declineRematch: async () => {
        const { activeGameId } = get();
        if (!activeGameId) return;
        if (await postGameAction(activeGameId, 'rematch-decline')) {
          set({ rematchOfferedBy: null });
        }
      },

      // Called (and repeated) by the clock display once the side to move is
      // far enough past zero. Either player may claim; the server decides.
      // Whatever the answer, re-read the game: on success it's over, and on
      // a refusal the server's clock disagrees with ours, so re-sync it.
      claimTimeout: async () => {
        const { activeGameId, currentGame, clock } = get();
        if (!activeGameId || currentGame?.status !== 'active' || clock?.status !== 'in_progress' || claimInFlight) return;
        claimInFlight = true;
        try {
          await postGameAction(activeGameId, 'claim-timeout');
          await refreshGame(activeGameId);
        } finally {
          claimInFlight = false;
        }
      },

      getLegalMoves: (square: Square): Square[] => {
        const { gameManager } = get();
        if (!gameManager) return [];

        return gameManager.getLegalMovesForSquare(square);
      },

      getCurrentFEN: (): string | null => {
        const { gameManager } = get();
        if (!gameManager) return null;

        return gameManager.getFEN();
      },

      // Legacy actions (for backward compatibility)
      setCurrentGame: (game: GameState | null) => {
        set({ currentGame: game });
        if (game) {
          get().addToHistory(game);
        }
      },

      updateGameState: (updates: Partial<GameState>) => {
        const currentGame = get().currentGame;
        if (currentGame) {
          const updatedGame = { ...currentGame, ...updates };
          set({ currentGame: updatedGame });
          get().addToHistory(updatedGame);
        }
      },

      addToHistory: (game: GameState) => {
        const history = get().gameHistory;
        const lastGame = history[history.length - 1];
        
        // Only add if it's different from the last entry
        if (!lastGame || lastGame.updatedAt !== game.updatedAt) {
          set({
            gameHistory: [...history.slice(-49), game], // Keep last 50 states
          });
        }
      },

      clearHistory: () => set({ gameHistory: [] }),

      setSelectedSquare: (square: Square | null) => {
        const { gameManager } = get();
        const possibleMoves = square && gameManager ? gameManager.getLegalMovesForSquare(square) : [];
        
        set({
          ui: {
            ...get().ui,
            selectedSquare: square,
            possibleMoves: square ? possibleMoves : [],
          },
        });
      },

      setPossibleMoves: (moves: Square[]) => {
        set({
          ui: {
            ...get().ui,
            possibleMoves: moves,
          },
        });
      },

      setDraggedPiece: (piece: { piece: ChessPiece; from: Square } | null) => {
        const { gameManager } = get();
        const possibleMoves = piece && gameManager ? gameManager.getLegalMovesForSquare(piece.from) : [];
        
        set({
          ui: {
            ...get().ui,
            draggedPiece: piece,
            possibleMoves: piece ? possibleMoves : [],
          },
        });
      },

      showPromotionDialog: (square: Square) => {
        set({
          ui: {
            ...get().ui,
            showPromotionDialog: true,
            promotionSquare: square,
          },
        });
      },

      hidePromotionDialog: () => {
        set({
          ui: {
            ...get().ui,
            showPromotionDialog: false,
            promotionSquare: null,
          },
        });
      },

      clearUI: () => set({ ui: initialUIState }),
      };
    },
    { name: 'game-store' }
  )
);
