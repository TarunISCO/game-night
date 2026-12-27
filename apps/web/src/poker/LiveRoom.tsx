import type {
  Card,
  HoldemAction,
  LegalHoldemAction,
  PokerChatMessage,
  PokerHandHistoryEntry,
  PokerPreAction,
  PokerRoomAction,
  PokerRoomPreAction,
  PokerRoomView,
  PokerSeatReaction,
  PotSettlement,
} from '@game-night/game-poker';
import { useEffect, useState } from 'react';
import { fmt, SEAT_COUNT } from '../table/demo';
import { rankLabel, SUIT_SYMBOL } from '../table/cards';
import { LiveTable3D, type LiveTableProps } from '../table/Table3D';
import { limits, reactionLabels } from './labels';
import TableChat from './TableChat';
import { inviteHash } from './usePoker';

const cardText = (card: Card) => `${rankLabel(card.rank)}${SUIT_SYMBOL[card.suit]}`;
const seatName = (names: PokerRoomView['handNames'], seat: number) =>
  names.find((p) => p.seat === seat)?.nickname ?? `Seat ${seat + 1}`;
const preActionLabels = {
  'check-fold': 'Check/Fold',
  'call-any': 'Call Any',
} satisfies Record<PokerPreAction, string>;
const fourColorKey = 'game-night:four-color-deck';

function loadDeckPreference() {
  try {
    return { fourColorDeck: window.localStorage.getItem(fourColorKey) === 'on', unsaved: false };
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'SecurityError') throw error;
    return { fourColorDeck: false, unsaved: true };
  }
}

export default function LiveRoom({
  roomId,
  view,
  receivedAt,
  chat,
  reactions,
  connected,
  send,
}: {
  roomId: string;
  view: PokerRoomView;
  receivedAt: number;
  chat: readonly PokerChatMessage[];
  reactions: readonly PokerSeatReaction[];
  connected: boolean;
  send: (type: string, payload?: unknown) => void;
}) {
  const { table, seats, yourSeat, hand, handNumber, turn, turnDeadline, resultsUntil, paused } =
    view;
  const { animation, chipMotion, resultsElapsedMs, tournament } = view;
  const [{ fourColorDeck, unsaved }, setDeckPreference] = useState(loadDeckPreference);
  const [muted, setMuted] = useState<ReadonlyMap<number, string>>(() => new Map());
  const [showdownSelection, setShowdownSelection] = useState<{
    handNumber: number;
    seat: number;
  } | null>(null);
  const summary = hand?.street === 'complete';
  const showdown = summary && !animation ? hand.showdown : [];
  const highlightedSeat =
    showdownSelection?.handNumber === handNumber
      ? showdownSelection.seat
      : hand?.settlement?.pots[0]?.awards[0]?.seat;
  const highlighted = showdown.find(({ seat }) => seat === highlightedSeat);
  const yourPlayer = hand?.players.find((p) => p.seat === yourSeat);
  const canPreAct =
    hand?.yourCards &&
    hand.actingSeat !== yourSeat &&
    yourPlayer &&
    !yourPlayer.folded &&
    yourPlayer.stack > 0;
  const tournamentFinished = !!tournament?.result;
  const eliminated = (seat: number, stack: number) =>
    tournament !== null &&
    stack === 0 &&
    (summary || !hand?.players.some((player) => player.seat === seat));
  const yourEntry = seats.find(({ seat }) => seat === yourSeat);
  const visibleBoard = hand?.board.slice(0, animation?.boardFrom) ?? [];
  const readyPlayers = seats.filter(({ connected, stack }) => connected && stack > 0);
  const hasReadyHuman = readyPlayers.some((p) => !p.isBot);
  const canManageBots = view.isHost && table.blindLevelMinutes === null && (!hand || summary);
  const nickname = (seat: number) => seatName(view.handNames, seat);
  const visualSeats = hand
    ? hand.players.map((player) => ({ ...player, nickname: nickname(player.seat) }))
    : seats;
  const relative = (seat: number) => (seat - (yourSeat ?? 0) + SEAT_COUNT) % SEAT_COUNT;
  const awards = new Map<number, number>();
  for (const pot of hand?.settlement?.pots ?? []) {
    for (const { seat, amount } of pot.awards) {
      const index = relative(seat);
      awards.set(index, (awards.get(index) ?? 0) + amount);
    }
  }
  const model: LiveTableProps = {
    board: hand?.board ?? [],
    fourColorDeck,
    reactions: reactions.flatMap(({ seat, seatedOrder, reaction }) =>
      !muted.has(seatedOrder) && seats.some((entry) => entry.seatedOrder === seatedOrder)
        ? [{ index: relative(seat), emoji: reactionLabels[reaction].emoji }]
        : [],
    ),
    highlightedCards: highlighted?.bestFive ?? [],
    pot:
      animation && summary
        ? [...awards.values()].reduce((total, amount) => total + amount, 0)
        : (hand?.pot ?? 0),
    dealer: hand ? relative(hand.dealerSeat) : null,
    active: hand?.actingSeat != null && !animation ? relative(hand.actingSeat) : null,
    animation: animation && { ...animation, startedAt: receivedAt - animation.elapsedMs },
    chipMotion: chipMotion && {
      startedAt: receivedAt - chipMotion.elapsedMs,
      wagers: chipMotion.wagers.map(({ seat, amount }) => ({ seat: relative(seat), amount })),
      collected: chipMotion.collected.map(({ seat, amount }) => ({ seat: relative(seat), amount })),
    },
    payout:
      resultsElapsedMs === null
        ? null
        : {
            startedAt: receivedAt - resultsElapsedMs,
            awards: [...awards],
          },
    seats: visualSeats.map(({ seat, nickname, stack }) => {
      const player = hand?.players.find((p) => p.seat === seat);
      const cards =
        (seat === yourSeat ? hand?.yourCards : null) ??
        hand?.showdown.find((p) => p.seat === seat)?.holeCards;
      return {
        index: relative(seat),
        name: nickname,
        stack,
        bet: player?.streetCommitted ?? 0,
        isViewer: seat === yourSeat,
        hasCards: !!player && !player.folded && (!summary || !!cards),
        cards: cards ?? undefined,
      };
    }),
  };
  const invite = new URL(inviteHash(roomId), window.location.href).href;

  function act(action: HoldemAction) {
    const payload: PokerRoomAction = { handNumber, turn, action };
    send('act', payload);
  }

  function togglePreAction(action: PokerPreAction) {
    if (!hand || hand.street === 'complete') return;
    const payload: PokerRoomPreAction = {
      handNumber,
      street: hand.street,
      action: view.preAction === action ? null : action,
    };
    send('set-pre-action', payload);
  }

  function changeDeck(fourColorDeck: boolean) {
    try {
      window.localStorage.setItem(fourColorKey, fourColorDeck ? 'on' : 'off');
      setDeckPreference({ fourColorDeck, unsaved: false });
    } catch (error) {
      if (
        !(error instanceof DOMException) ||
        !['SecurityError', 'QuotaExceededError'].includes(error.name)
      ) {
        throw error;
      }
      setDeckPreference({ fourColorDeck, unsaved: true });
    }
  }

  return (
    <main className="live-room">
      <div className="live-heading">
        <div>
          <p className="eyebrow">
            {limits[table.limit]} · {table.smallBlind}/{table.bigBlind}
            {tournament
              ? ` · Tournament · Level ${tournament.level}`
              : table.blindLevelMinutes != null
                ? ' · Tournament'
                : ''}
          </p>
          <h2>{table.name}</h2>
        </div>
        <label className="invite-field">
          Invite link
          <input readOnly value={invite} onFocus={(event) => event.currentTarget.select()} />
        </label>
        <label className="check-choice">
          <input
            type="checkbox"
            checked={fourColorDeck}
            onChange={(event) => changeDeck(event.target.checked)}
          />
          Four-color deck
        </label>
        {unsaved && <p role="status">Your browser could not save the deck preference.</p>}
      </div>
      <div className="live-layout">
        <div className="table-host live-table">
          <LiveTable3D {...model} />
        </div>
        <aside className="online-panel room-details">
          {!connected && <p role="status">Reconnecting to the table…</p>}
          {tournament?.result && !animation && (
            <p role="status">
              {tournament.result.winner
                ? `${tournament.result.winner.nickname} (seat ${tournament.result.winner.seat + 1}) won the tournament.`
                : 'The tournament ended without a winner.'}
            </p>
          )}
          {tournament?.nextLevelInMs != null && (
            <BlindCountdown
              key={receivedAt}
              remainingMs={tournament.nextLevelInMs}
              receivedAt={receivedAt}
              paused={paused}
            />
          )}
          {paused && !tournamentFinished && (
            <p role="status">
              {hand && !summary ? 'The next hand is paused.' : 'Dealing is paused.'}
            </p>
          )}
          {view.isHost && !tournamentFinished && (
            <button
              className="btn secondary"
              disabled={!connected}
              onClick={() => send('set-pause', { paused: !paused })}
            >
              {paused
                ? 'Resume dealing'
                : hand && !summary
                  ? 'Pause after this hand'
                  : 'Pause dealing'}
            </button>
          )}
          <h3>
            {yourSeat === null
              ? tournament
                ? 'Spectating · seats locked'
                : 'Spectating'
              : yourEntry && eliminated(yourSeat, yourEntry.stack)
                ? 'Eliminated · spectating'
                : `You are in seat ${yourSeat + 1}`}
          </h3>
          {yourSeat === null && !tournament && (
            <p>Watch live, or choose an open seat to play in the next hand.</p>
          )}
          {seats.some(({ seat, kickPending }) => seat === yourSeat && kickPending) && (
            <p role="status">The host will remove you after this hand.</p>
          )}
          {view.canRebuy && (
            <button className="btn secondary" disabled={!connected} onClick={() => send('rebuy')}>
              Rebuy {fmt(table.buyIn)} chips
            </button>
          )}
          <ol className="seat-list">
            {Array.from({ length: SEAT_COUNT }, (_, seat) => {
              const entry = seats.find((p) => p.seat === seat);
              const afterHand = hand && !summary && hand.players.some((p) => p.seat === seat);
              return (
                <li key={seat}>
                  {entry ? (
                    <>
                      <span>
                        {seat + 1}. {entry.nickname}
                        {seat === yourSeat ? ' (you)' : ''} · {fmt(entry.stack)}
                        {entry.isBot ? ' · bot' : ''}
                        {eliminated(seat, entry.stack) ? ' · eliminated' : ''}
                        {entry.connected ? '' : ' · away'}
                        {entry.kickPending ? ' · removal queued' : ''}
                      </span>
                      {view.isHost &&
                        seat !== yourSeat &&
                        !entry.kickPending &&
                        (!entry.isBot || canManageBots) && (
                          <button
                            className="btn secondary"
                            disabled={!connected}
                            aria-label={`Remove ${entry.nickname} from seat ${seat + 1}${afterHand ? ' after this hand' : ''}`}
                            onClick={() => send('kick', { seat, seatedOrder: entry.seatedOrder })}
                          >
                            {afterHand ? 'Remove after hand' : 'Remove'}
                          </button>
                        )}
                    </>
                  ) : tournament ? (
                    <span>{seat + 1}. Empty</span>
                  ) : (
                    <>
                      <button
                        className="btn secondary"
                        disabled={!connected || yourSeat !== null}
                        onClick={() => send('sit', { seat })}
                      >
                        Sit in seat {seat + 1}
                      </button>
                      {canManageBots && (
                        <button
                          className="btn secondary"
                          disabled={!connected}
                          aria-label={`Add bot to seat ${seat + 1}`}
                          onClick={() => send('add-bot', { seat })}
                        >
                          Add bot
                        </button>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ol>
          {handNumber === 0 &&
            (view.isHost ? (
              <button
                className="btn"
                disabled={!connected || readyPlayers.length < 2 || !hasReadyHuman || paused}
                onClick={() => send('start')}
              >
                Start first hand
              </button>
            ) : (
              !paused && <p>Waiting for the host to deal.</p>
            ))}
          {hand && (
            <div className="hand-info">
              <h3>Hand {handNumber}</h3>
              <p>
                Board:{' '}
                {visibleBoard.length ? visibleBoard.map(cardText).join(' ') : 'No community cards'}
              </p>
              <p>
                Your cards:{' '}
                {hand.yourCards
                  ? animation?.dealMs
                    ? 'Dealing…'
                    : hand.yourCards.map(cardText).join(' ')
                  : 'Not in this hand'}
              </p>
              {animation ? (
                <p role="status">{animation.dealMs ? 'Dealing cards…' : 'Revealing cards…'}</p>
              ) : summary ? (
                <>
                  {hand.settlement && (
                    <HandPayouts settlement={hand.settlement} names={view.handNames} />
                  )}
                  {showdown.length > 0 && (
                    <div className="action-bar" role="group" aria-label="Revealed showdown hands">
                      {showdown.map(({ seat, holeCards, category }) => (
                        <button
                          key={seat}
                          className={highlighted?.seat === seat ? 'btn' : 'btn secondary'}
                          aria-pressed={highlighted?.seat === seat}
                          onClick={() => setShowdownSelection({ handNumber, seat })}
                        >
                          {nickname(seat)} (seat {seat + 1}) · {holeCards.map(cardText).join(' ')} ·{' '}
                          {category.replaceAll('-', ' ')}
                        </button>
                      ))}
                    </div>
                  )}
                  {highlighted && (
                    <p role="status">
                      Best five for {nickname(highlighted.seat)}:{' '}
                      {highlighted.bestFive.map(cardText).join(' ')}
                    </p>
                  )}
                  {hand.canShowCards && (
                    <button
                      className="btn secondary"
                      disabled={!connected}
                      onClick={() => send('show-cards', { handNumber })}
                    >
                      Show my cards
                    </button>
                  )}
                  {resultsUntil !== null ? (
                    <p>
                      Results window: <Countdown key={resultsUntil} deadline={resultsUntil} />
                    </p>
                  ) : (
                    !paused &&
                    !tournamentFinished && (
                      <p>
                        {!hasReadyHuman && readyPlayers.some((p) => p.isBot)
                          ? 'Waiting for a human player with chips.'
                          : 'Waiting for two ready players.'}
                      </p>
                    )
                  )}
                </>
              ) : (
                <>
                  <p>Pot: {fmt(hand.pot)} chips</p>
                  {hand.actingSeat !== null && (
                    <p>
                      {hand.actingSeat === yourSeat
                        ? 'Your turn'
                        : `${nickname(hand.actingSeat)} to act`}
                      {turnDeadline !== null && (
                        <>
                          {' '}
                          · <Countdown key={turnDeadline} deadline={turnDeadline} />
                        </>
                      )}
                    </p>
                  )}
                  {hand.legalActions.length > 0 && (
                    <ActionBar
                      key={`${handNumber}:${turn}`}
                      actions={hand.legalActions}
                      connected={connected}
                      act={act}
                    />
                  )}
                  {canPreAct && (
                    <div
                      className="action-bar"
                      role="group"
                      aria-label="Pre-actions for this round"
                    >
                      {(['check-fold', 'call-any'] as const).map((action) => (
                        <button
                          key={action}
                          className={view.preAction === action ? 'btn' : 'btn secondary'}
                          disabled={!connected}
                          aria-pressed={view.preAction === action}
                          title={
                            action === 'call-any'
                              ? 'Check if free; otherwise call, even all-in'
                              : 'Check if free; otherwise fold'
                          }
                          onClick={() => togglePreAction(action)}
                        >
                          {preActionLabels[action]}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          <HandHistory history={view.history} />
          <TableChat
            messages={chat}
            canPost={view.canChat}
            connected={connected}
            ownOrder={yourEntry?.seatedOrder}
            muted={muted}
            setMute={(order, name) =>
              setMuted((current) => {
                const next = new Map(current);
                if (name === null) next.delete(order);
                else next.set(order, name);
                return next;
              })
            }
            post={(text) => send('chat', { text })}
            react={(reaction) => send('react', { reaction })}
          />
        </aside>
      </div>
    </main>
  );
}

function HandPayouts({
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

function HandHistory({ history }: { history: readonly PokerHandHistoryEntry[] }) {
  return (
    <details className="hand-info">
      <summary>Recent hands ({history.length})</summary>
      {history.length === 0 && <p>Only completed hands you were dealt into appear here.</p>}
      {history.map(({ handNumber, handNames, board, settlement, showdown }) => (
        <details className="hand-info" key={handNumber}>
          <summary>Hand {handNumber}</summary>
          <p>Board: {board.length ? board.map(cardText).join(' ') : 'No community cards'}</p>
          <HandPayouts settlement={settlement} names={handNames} />
          {showdown.map(({ seat, holeCards, category }) => (
            <p key={seat}>
              {seatName(handNames, seat)} showed {holeCards.map(cardText).join(' ')} (
              {category.replaceAll('-', ' ')}).
            </p>
          ))}
        </details>
      ))}
    </details>
  );
}

function BlindCountdown({
  remainingMs,
  receivedAt,
  paused,
}: {
  remainingMs: number;
  receivedAt: number;
  paused: boolean;
}) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (paused || remainingMs <= 0) return;
    const interval = window.setInterval(() => setNow(performance.now()), 200);
    return () => window.clearInterval(interval);
  }, [paused, remainingMs]);
  const seconds = Math.ceil((remainingMs - (paused ? 0 : Math.max(0, now - receivedAt))) / 1000);
  if (seconds <= 0) return <p>Blinds increase next hand.</p>;
  return (
    <p>
      Next blind level{paused ? ' (paused)' : ''}: {Math.floor(seconds / 60)}:
      {String(seconds % 60).padStart(2, '0')}
    </p>
  );
}

function Countdown({ deadline }: { deadline: number }) {
  const remaining = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  useEffect(() => {
    const interval = window.setInterval(
      () => setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))),
      200,
    );
    return () => window.clearInterval(interval);
  }, [deadline]);
  return <>{seconds}s</>;
}

function ActionBar({
  actions,
  connected,
  act,
}: {
  actions: readonly LegalHoldemAction[];
  connected: boolean;
  act: (action: HoldemAction) => void;
}) {
  const raise = actions.find((option) => option.type === 'raise-to');
  const [amount, setAmount] = useState(String(raise?.min ?? ''));
  return (
    <div className="action-bar">
      {actions.map((option) =>
        option.type === 'raise-to' ? null : (
          <button
            key={option.type}
            className="btn secondary"
            disabled={!connected}
            onClick={() => act({ type: option.type })}
          >
            {option.type === 'call'
              ? `Call ${fmt(option.amount)}`
              : option.type === 'check'
                ? 'Check'
                : 'Fold'}
          </button>
        ),
      )}
      {raise && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            act({ type: 'raise-to', amount: Number(amount) });
          }}
        >
          {raise.min !== raise.max && (
            <label>
              Raise to
              <input
                type="number"
                min={raise.min}
                max={raise.max}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                required
              />
            </label>
          )}
          <button className="btn" disabled={!connected}>
            {raise.min === raise.max ? `Raise to ${fmt(raise.min)}` : 'Raise'}
          </button>
        </form>
      )}
    </div>
  );
}
