import type { HoldemAction, HoldemView, LegalHoldemAction } from '@game-night/game-poker';
import { useEffect, useState } from 'react';
import { fmt } from '../table/demo';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Raise-to targets for the preset buttons; the pot already includes this street's bets. */
export function raisePresets(
  hand: Pick<HoldemView, 'players' | 'pot'>,
  yourSeat: number,
  raise: { min: number; max: number },
) {
  const currentBet = Math.max(0, ...hand.players.map((p) => p.streetCommitted));
  const mine = hand.players.find((p) => p.seat === yourSeat)?.streetCommitted ?? 0;
  const potAfterCall = hand.pot + currentBet - mine;
  return [
    { label: 'Min', amount: raise.min },
    {
      label: '½ Pot',
      amount: clamp(currentBet + Math.round(potAfterCall / 2), raise.min, raise.max),
    },
    { label: 'Pot', amount: clamp(currentBet + potAfterCall, raise.min, raise.max) },
    { label: 'All-in', amount: raise.max },
  ];
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export default function ActionControls({
  actions,
  hand,
  yourSeat,
  connected,
  act,
}: {
  actions: readonly LegalHoldemAction[];
  hand: HoldemView;
  yourSeat: number;
  connected: boolean;
  act: (action: HoldemAction) => void;
}) {
  const raise = actions.find((option) => option.type === 'raise-to');
  const call = actions.find((option) => option.type === 'call');
  const canCheck = actions.some((option) => option.type === 'check');
  const canFold = actions.some((option) => option.type === 'fold');
  const [amount, setAmount] = useState(raise?.min ?? 0);
  const [acted, setActed] = useState(false);
  const disabled = !connected || acted;
  const presets = raise ? raisePresets(hand, yourSeat, raise) : [];
  const facingBet = hand.players.some((p) => p.streetCommitted > 0);
  const validAmount = raise ? clamp(Math.round(amount) || raise.min, raise.min, raise.max) : 0;

  function send(action: HoldemAction) {
    if (disabled) return;
    setActed(true);
    act(action);
  }
  const fold = () => canFold && send({ type: 'fold' });
  const checkOrCall = () => (call ? send({ type: 'call' }) : canCheck && send({ type: 'check' }));
  const raiseTo = () => raise && send({ type: 'raise-to', amount: validAmount });

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || typing(event.target))
        return;
      const key = event.key.toLowerCase();
      const handler =
        key === 'f'
          ? fold
          : key === 'c'
            ? checkOrCall
            : key === 'r' || key === 'enter'
              ? raiseTo
              : null;
      if (!handler) return;
      event.preventDefault();
      handler();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="action-controls" role="group" aria-label="Your action">
      {canFold && (
        <button className="act fold" disabled={disabled} onClick={fold} aria-keyshortcuts="F">
          Fold<small>F</small>
        </button>
      )}
      {(call || canCheck) && (
        <button
          className="act call"
          disabled={disabled}
          onClick={checkOrCall}
          aria-keyshortcuts="C"
        >
          {call ? `Call ${fmt(call.amount)}` : 'Check'}
          <small>C</small>
        </button>
      )}
      {raise && raise.min !== raise.max && (
        <div className="sizer">
          <div className="presets" role="group" aria-label="Bet size presets">
            {presets.map(({ label, amount: preset }) => (
              <button
                key={label}
                type="button"
                className={preset === validAmount ? 'on' : undefined}
                aria-pressed={preset === validAmount}
                disabled={disabled}
                onClick={() => setAmount(preset)}
              >
                {label} <span>{fmt(preset)}</span>
              </button>
            ))}
          </div>
          <div className="sizer-row">
            <input
              type="range"
              aria-label="Raise amount slider"
              min={raise.min}
              max={raise.max}
              value={validAmount}
              disabled={disabled}
              onChange={(event) => setAmount(Number(event.target.value))}
            />
            <input
              type="number"
              aria-label={facingBet ? 'Raise to' : 'Bet amount'}
              min={raise.min}
              max={raise.max}
              value={amount}
              disabled={disabled}
              onChange={(event) => setAmount(Number(event.target.value))}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  raiseTo();
                }
              }}
            />
          </div>
        </div>
      )}
      {raise && (
        <button
          className="act raise"
          disabled={disabled}
          onClick={raiseTo}
          aria-keyshortcuts="R Enter"
        >
          {validAmount === raise.max ? 'All-in ' : facingBet ? 'Raise to ' : 'Bet '}
          {fmt(validAmount)}
          <small>R · Enter</small>
        </button>
      )}
    </div>
  );
}
