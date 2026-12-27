import type { Card, PokerRoomView, PotSettlement } from '@game-night/game-poker';
import { rankLabel, SUIT_SYMBOL } from '../table/cards';
import { fmt } from '../table/demo';

export const cardText = (card: Card) => `${rankLabel(card.rank)}${SUIT_SYMBOL[card.suit]}`;

export const seatName = (names: PokerRoomView['handNames'], seat: number) =>
  names.find((p) => p.seat === seat)?.nickname ?? `Seat ${seat + 1}`;

export function HandPayouts({
  settlement,
  names,
}: {
  settlement: PotSettlement;
  names: PokerRoomView['handNames'];
}) {
  return (
    <>
      {settlement.pots.flatMap((pot, index) =>
        pot.awards.map(({ seat, amount }) => (
          <p key={`${index}:${seat}`}>
            {seatName(names, seat)} won {fmt(amount)} chips
            {index ? ` from side pot ${index}` : ''}.
          </p>
        )),
      )}
      {settlement.refunds.map(({ seat, amount }) => (
        <p key={seat}>
          {fmt(amount)} uncalled chips returned to {seatName(names, seat)}.
        </p>
      ))}
    </>
  );
}
