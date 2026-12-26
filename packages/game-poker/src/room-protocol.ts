import type { BettingLimit, HoldemAction } from './hand.js';
import type { ChipAward } from './payouts.js';
import type { HoldemView } from './view.js';

export interface PokerRoomSettings {
  name: string;
  inviteOnly: boolean;
  limit: BettingLimit;
  buyIn: number;
  rebuys: boolean;
  smallBlind: number;
  bigBlind: number;
  turnSeconds: number;
  blindLevelMinutes: number | null;
}

export interface PokerCardAnimation {
  elapsedMs: number;
  dealMs: number;
  boardFrom: number;
  boardMs: number;
  showdownMs: number;
}

export interface PokerChipMotion {
  elapsedMs: number;
  wagers: readonly ChipAward[];
  collected: readonly ChipAward[];
}

export interface PokerTournamentView {
  level: number;
  nextLevelInMs: number | null;
  result: { winner: { seat: number; nickname: string } | null } | null;
}

export interface PokerRoomView {
  table: PokerRoomSettings;
  isHost: boolean;
  yourSeat: number | null;
  canRebuy: boolean;
  seats: {
    seat: number;
    nickname: string;
    connected: boolean;
    stack: number;
    seatedOrder: number;
    kickPending: boolean;
  }[];
  handNumber: number;
  turn: number;
  paused: boolean;
  tournament: PokerTournamentView | null;
  animation: PokerCardAnimation | null;
  chipMotion: PokerChipMotion | null;
  turnDeadline: number | null;
  resultsUntil: number | null;
  resultsElapsedMs: number | null;
  hand: HoldemView | null;
  handNames: { seat: number; nickname: string }[];
}

export interface PokerRoomAction {
  handNumber: number;
  turn: number;
  action: HoldemAction;
}

export interface PokerRoomListing {
  roomId: string;
  clients: number;
  locked: boolean;
  metadata?: Pick<PokerRoomSettings, 'name' | 'buyIn' | 'limit'> & {
    passwordRequired: boolean;
    tournament: boolean;
  };
}
