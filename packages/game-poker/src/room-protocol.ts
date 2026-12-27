import type { Card } from './cards.js';
import type { BettingLimit, BettingStreet, HoldemAction, ShowdownHand } from './hand.js';
import type { ChipAward, PotSettlement } from './payouts.js';
import type { HoldemView } from './view.js';

export const POKER_CHAT_LIMIT = 50;
export const POKER_CHAT_MAX_LENGTH = 240;
export const POKER_REACTIONS = ['applause', 'heart', 'laugh', 'wow'] as const;
export const POKER_REACTION_MS = 2_500;

export type PokerReaction = (typeof POKER_REACTIONS)[number];

export interface PokerSeatReaction {
  seat: number;
  seatedOrder: number;
  reaction: PokerReaction;
}

export interface PokerChatMessage {
  id: number;
  seatedOrder: number;
  nickname: string;
  text: string;
}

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
  id: number;
  elapsedMs: number;
  wagers: readonly ChipAward[];
  collected: readonly ChipAward[];
}

export interface PokerTournamentView {
  level: number;
  nextLevelInMs: number | null;
  result: { winner: { seat: number; nickname: string } | null } | null;
}

export interface PokerHandHistoryEntry {
  handNumber: number;
  handNames: readonly { seat: number; nickname: string }[];
  board: readonly Card[];
  settlement: PotSettlement;
  showdown: readonly ShowdownHand[];
}

export interface PokerRoomView {
  table: PokerRoomSettings;
  isHost: boolean;
  yourSeat: number | null;
  canRebuy: boolean;
  canChat: boolean;
  seats: {
    seat: number;
    nickname: string;
    isBot: boolean;
    connected: boolean;
    stack: number;
    seatedOrder: number;
    kickPending: boolean;
  }[];
  handNumber: number;
  turn: number;
  preAction: PokerPreAction | null;
  paused: boolean;
  tournament: PokerTournamentView | null;
  animation: PokerCardAnimation | null;
  chipMotion: PokerChipMotion | null;
  turnDeadline: number | null;
  resultsUntil: number | null;
  resultsElapsedMs: number | null;
  hand: HoldemView | null;
  handNames: PokerHandHistoryEntry['handNames'];
  history: readonly PokerHandHistoryEntry[];
}

export interface PokerRoomAction {
  handNumber: number;
  turn: number;
  action: HoldemAction;
}

export type PokerPreAction = 'check-fold' | 'call-any';

export interface PokerRoomPreAction {
  handNumber: number;
  street: BettingStreet;
  action: PokerPreAction | null;
}

export interface PokerRoomListing {
  roomId: string;
  clients: number;
  locked: boolean;
  metadata?: PokerRoomMetadata;
}

export interface PokerRoomMetadata extends Pick<
  PokerRoomSettings,
  'name' | 'buyIn' | 'limit' | 'smallBlind' | 'bigBlind'
> {
  passwordRequired: boolean;
  tournament: boolean;
  seated: number;
  maxSeats: number;
  /** True once the first hand has been dealt; tournament seats are then locked. */
  started: boolean;
}
