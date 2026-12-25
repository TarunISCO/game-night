import { shuffledDeck, type Card } from './cards';

export interface DemoSeat {
  name: string;
  hue: number;
  stack: number;
  bet: number;
  cards: [Card, Card];
}

export interface DemoHand {
  seats: DemoSeat[];
  board: Card[];
  pot: number;
  dealer: number;
  active: number;
}

export const SEAT_COUNT = 8;
export const HERO = 0;
const NAMES = ['You', 'Aarav', 'Maya', 'Kabir', 'Zoe', 'Rohan', 'Isha', 'Leo'];

export function newDemoHand(): DemoHand {
  const deck = shuffledDeck();
  const draw = () => deck.pop()!;
  const seats = NAMES.map((name, i) => ({
    name,
    hue: (i * 47 + 190) % 360,
    stack: 800 + Math.round(Math.random() * 40) * 50,
    bet: [0, 25, 50, 0, 100, 0, 100, 0][i]!,
    cards: [draw(), draw()] as [Card, Card],
  }));
  return {
    seats,
    board: [draw(), draw(), draw(), draw(), draw()],
    pot: 450,
    dealer: Math.floor(Math.random() * SEAT_COUNT),
    active: HERO,
  };
}

/** Seat angle in screen space (y down): hero at the bottom, then clockwise. */
export function seatAngle(i: number): number {
  return Math.PI / 2 + (i * 2 * Math.PI) / SEAT_COUNT;
}

export interface ChipSpec {
  value: number;
  color: string;
  edge: string;
}
export const CHIPS: ChipSpec[] = [
  { value: 500, color: '#6d28d9', edge: '#f5f3ff' },
  { value: 100, color: '#111827', edge: '#fbbf24' },
  { value: 25, color: '#15803d', edge: '#f0fdf4' },
  { value: 5, color: '#b91c1c', edge: '#fef2f2' },
];

/** Breaks an amount into chip specs (largest first), capped for visual clarity. */
export function chipsFor(amount: number, max = 8): ChipSpec[] {
  const out: ChipSpec[] = [];
  let rest = amount;
  for (const chip of CHIPS) {
    while (rest >= chip.value && out.length < max) {
      out.push(chip);
      rest -= chip.value;
    }
  }
  return out;
}

export const fmt = (n: number) => n.toLocaleString('en-US');
