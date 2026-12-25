/** Shared animation timeline (seconds) so both prototypes feel identical. */
export const T = {
  dealStart: 0.2,
  dealStagger: 0.08,
  dealDuration: 0.42,
  heroFlip: 1.9,
  betsStart: 2.2,
  betsDuration: 0.4,
  collectStart: 3.1,
  collectDuration: 0.5,
  flopStart: 3.9,
  flopStagger: 0.1,
  flopFlip: 4.5,
  flopFlipStagger: 0.15,
  turnStart: 5.6,
  riverStart: 6.8,
  streetFlipDelay: 0.45,
  flipDuration: 0.28,
};

/** Deal order: two rounds starting left of the dealer. Returns [seat, cardIndex, order]. */
export function dealOrder(dealer: number, seats: number): Array<[number, 0 | 1, number]> {
  const out: Array<[number, 0 | 1, number]> = [];
  for (let round = 0; round < 2; round++) {
    for (let k = 1; k <= seats; k++) {
      out.push([(dealer + k) % seats, round as 0 | 1, out.length]);
    }
  }
  return out;
}

export function boardTiming(i: number): { land: number; flip: number } {
  if (i < 3) {
    return {
      land: T.flopStart + i * T.flopStagger,
      flip: T.flopFlip + i * T.flopFlipStagger,
    };
  }
  const land = i === 3 ? T.turnStart : T.riverStart;
  return { land, flip: land + T.streetFlipDelay };
}

export const easeOutCubic = (p: number) => 1 - Math.pow(1 - p, 3);
export const easeInOutCubic = (p: number) =>
  p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
export const clamp01 = (p: number) => Math.min(1, Math.max(0, p));
