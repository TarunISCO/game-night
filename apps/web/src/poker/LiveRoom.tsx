import type {
  HoldemAction,
  PokerChatMessage,
  PokerPreAction,
  PokerRoomAction,
  PokerRoomPreAction,
  PokerRoomView,
  PokerSeatReaction,
} from '@game-night/game-poker';
import { useEffect, useState, type ReactNode } from 'react';
import { fmt, SEAT_COUNT } from '../table/demo';
import { LiveTable3D, type LiveTableProps, type SeatBadgeKind } from '../table/Table3D';
import ActionControls from './ActionControls';
import { handHint } from './handHint';
import { cardText, seatName } from './handText';
import { limits, reactionLabels } from './labels';
import Menu from './Menu';
import RoomDrawer, { type DrawerTab } from './RoomDrawer';
import { useLocalToggle } from './useLocalToggle';
import { inviteHash } from './usePoker';
import type { PokerSoundSettings } from './usePokerSound';

const preActionLabels = {
  'check-fold': 'Check/Fold',
  'call-any': 'Call Any',
} satisfies Record<PokerPreAction, string>;
const shortLimits = { 'no-limit': 'NL', 'pot-limit': 'PL', 'fixed-limit': 'FL' } satisfies Record<
  keyof typeof limits,
  string
>;

export default function LiveRoom({
  roomId,
  view,
  receivedAt,
  chat,
  reactions,
  sound,
  connected,
  busy,
  send,
  leave,
}: {
  roomId: string;
  view: PokerRoomView;
  receivedAt: number;
  chat: readonly PokerChatMessage[];
  reactions: readonly PokerSeatReaction[];
  sound: PokerSoundSettings;
  connected: boolean;
  busy: boolean;
  send: (type: string, payload?: unknown) => void;
  leave: () => void;
}) {
  const { table, seats, yourSeat, hand, handNumber, turn, turnDeadline, resultsUntil, paused } =
    view;
  const { animation, chipMotion, resultsElapsedMs, tournament } = view;
  const deck = useLocalToggle('game-night:four-color-deck');
  const [muted, setMuted] = useState<ReadonlyMap<number, string>>(() => new Map());
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [tab, setTab] = useState<DrawerTab>('chat');
  const [lastSeenChat, setLastSeenChat] = useState(() => chat.at(-1)?.id ?? 0);
  const [copied, setCopied] = useState(false);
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
  const yourEntry = seats.find(({ seat }) => seat === yourSeat);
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
  const winnings = new Map<number, number>();
  for (const pot of hand?.settlement?.pots ?? []) {
    for (const { seat, amount } of pot.awards)
      winnings.set(seat, (winnings.get(seat) ?? 0) + amount);
  }
  const results = summary && !animation && winnings.size > 0;
  const showdownHint = (seat: number) => {
    const shown = showdown.find((entry) => entry.seat === seat);
    return shown ? handHint(shown.holeCards, hand?.board ?? []) : null;
  };
  const topWinner = hand?.settlement?.pots[0]?.awards[0]?.seat;
  const banner = results
    ? {
        title: [...winnings]
          .map(([seat, amount]) => `${nickname(seat)} wins ${fmt(amount)}`)
          .join(' · '),
        detail: topWinner === undefined ? null : showdownHint(topWinner),
      }
    : null;
  const liveHand = hand && !summary ? hand : null;
  const visibleBoard = hand?.board.slice(0, animation?.boardFrom) ?? [];
  const blinds = new Map<number, 'SB' | 'BB'>();
  if (liveHand) {
    // The engine lists players clockwise from the dealer: SB, BB, ... (heads-up: BB, then dealer/SB).
    const [first, second] = liveHand.players;
    const headsUp = liveHand.players.length === 2;
    if (first && second) {
      blinds.set((headsUp ? second : first).seat, 'SB');
      blinds.set((headsUp ? first : second).seat, 'BB');
    }
  }
  const badge = (seat: number): { text: string; kind: SeatBadgeKind } | null => {
    const player = liveHand?.players.find((p) => p.seat === seat);
    if (!player || animation?.dealMs) return null;
    if (player.folded) return { text: 'Fold', kind: 'fold' };
    if (player.stack === 0) return { text: 'All-in', kind: 'allin' };
    if (seat === liveHand?.actingSeat && seat !== yourSeat && !animation)
      return { text: 'Thinking…', kind: 'thinking' };
    const amount = fmt(player.streetCommitted);
    switch (player.lastAction) {
      case 'check':
        return { text: 'Check', kind: 'check' };
      case 'call':
        return { text: `Call ${amount}`, kind: 'call' };
      case 'bet':
        return { text: `Bet ${amount}`, kind: 'raise' };
      case 'raise':
        return { text: `Raise ${amount}`, kind: 'raise' };
      default:
        return null;
    }
  };
  const hint =
    hand?.yourCards && yourPlayer && !yourPlayer.folded && !animation?.dealMs
      ? handHint(hand.yourCards, visibleBoard)
      : null;
  const occupied = new Set(visualSeats.map(({ seat }) => seat));
  const canSit = connected && yourSeat === null && !tournament;
  const openSeats = Array.from({ length: SEAT_COUNT }, (_, seat) => seat)
    .filter((seat) => !occupied.has(seat) && (canSit || (canManageBots && connected)))
    .map((seat) => ({
      index: relative(seat),
      node: (
        <Menu
          title={`Seat ${seat + 1} (empty)`}
          className="open-seat-menu"
          buttonClassName="open-seat"
          label={
            <>
              <span className="plus" aria-hidden="true">
                ＋
              </span>
              <span>Seat {seat + 1}</span>
            </>
          }
        >
          {canSit && <button onClick={() => send('sit', { seat })}>Sit here</button>}
          {canManageBots && <button onClick={() => send('add-bot', { seat })}>🤖 Add bot</button>}
          {view.isHost && <button onClick={() => copyInvite()}>🔗 Copy invite link</button>}
        </Menu>
      ),
    }));
  const model: LiveTableProps = {
    openSeats,
    banner,
    turnTimer:
      turnDeadline !== null && liveHand && !animation
        ? { deadline: turnDeadline, totalMs: table.turnSeconds * 1000 }
        : null,
    board: hand?.board ?? [],
    fourColorDeck: deck.enabled,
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
        folded: !!player?.folded,
        blind: blinds.get(seat) ?? null,
        badge: badge(seat),
        hint: seat === yourSeat ? hint : null,
        winner: results && winnings.has(seat),
        hasCards: !!player && !player.folded && (!summary || !!cards),
        cards: cards ?? undefined,
      };
    }),
  };
  const invite = new URL(inviteHash(roomId), window.location.href).href;
  const chatVisible = drawerOpen && tab === 'chat';
  const latestChat = chat.at(-1)?.id ?? 0;
  const unread = chatVisible
    ? 0
    : chat.filter(
        ({ id, seatedOrder }) =>
          id > lastSeenChat && !muted.has(seatedOrder) && seatedOrder !== yourEntry?.seatedOrder,
      ).length;

  useEffect(() => {
    if (chatVisible) setLastSeenChat(latestChat);
  }, [chatVisible, latestChat]);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  function copyInvite() {
    navigator.clipboard.writeText(invite).then(
      () => setCopied(true),
      () => window.prompt('Copy this invite link', invite),
    );
  }

  function openPlayers() {
    setDrawerOpen(true);
    setTab('players');
  }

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

  const timer =
    turnDeadline !== null && hand && !summary && !animation ? (
      <TurnTimer key={turnDeadline} deadline={turnDeadline} totalMs={table.turnSeconds * 1000} />
    ) : null;
  const stackNote = yourEntry ? `Your stack ${fmt(yourEntry.stack)}` : 'Watching';

  let status: { title: ReactNode; detail?: ReactNode; tone?: 'go' | 'win' };
  let controls: ReactNode = null;
  if (!hand) {
    if (tournamentFinished) {
      status = { title: 'Tournament over', detail: winnerText(tournament) };
    } else if (yourSeat === null) {
      status = {
        title: 'Watching',
        detail: tournament ? 'Seats are locked for this tournament.' : 'Take a seat to play.',
      };
      if (!tournament)
        controls = (
          <button className="act raise" onClick={openPlayers}>
            Choose a seat
          </button>
        );
    } else if (view.isHost) {
      const ready = readyPlayers.length >= 2 && hasReadyHuman;
      status = {
        title: paused ? 'Dealing is paused' : ready ? 'Ready to deal' : 'Waiting for players',
        detail: `${readyPlayers.length} of ${SEAT_COUNT} seated with chips · you are the host`,
      };
      controls = (
        <>
          <button className="btn secondary" onClick={copyInvite}>
            {copied ? 'Copied!' : '🔗 Invite friends'}
          </button>
          {handNumber === 0 && (
            <button
              className="act raise"
              disabled={!connected || !ready || paused}
              onClick={() => send('start')}
            >
              Start first hand
            </button>
          )}
        </>
      );
    } else {
      status = {
        title: paused ? 'Dealing is paused' : 'Waiting for the host to deal',
        detail: stackNote,
      };
    }
  } else if (animation) {
    status = { title: animation.dealMs ? 'Dealing cards…' : 'Revealing cards…', detail: stackNote };
  } else if (summary) {
    const award = hand.settlement?.pots[0]?.awards[0];
    status = {
      tone: 'win',
      title: award ? `${nickname(award.seat)} wins ${fmt(award.amount)}` : 'Hand complete',
      detail:
        resultsUntil !== null ? (
          <NextHandTimer
            key={resultsUntil}
            deadline={resultsUntil}
            elapsedMs={(resultsElapsedMs ?? 0) + performance.now() - receivedAt}
          />
        ) : paused ? (
          'Dealing is paused.'
        ) : tournamentFinished ? (
          winnerText(tournament)
        ) : !hasReadyHuman && readyPlayers.some((p) => p.isBot) ? (
          'Waiting for a human player with chips.'
        ) : (
          'Waiting for two ready players.'
        ),
    };
    controls = (
      <>
        {showdown.length > 0 && (
          <div className="showdown-picks" role="group" aria-label="Revealed showdown hands">
            {showdown.map(({ seat, holeCards, bestFive }) => (
              <button
                key={seat}
                className={highlighted?.seat === seat ? 'toggle on' : 'toggle'}
                aria-pressed={highlighted?.seat === seat}
                title={`Highlight best five: ${bestFive.map(cardText).join(' ')}`}
                onClick={() => setShowdownSelection({ handNumber, seat })}
              >
                <b>
                  {winnings.has(seat) && '🏆 '}
                  {nickname(seat)}
                </b>{' '}
                <span className="pick-cards">{holeCards.map(cardText).join(' ')}</span>
                <small>{showdownHint(seat)}</small>
              </button>
            ))}
          </div>
        )}
        {hand.canShowCards && (
          <button
            className="btn secondary"
            disabled={!connected}
            onClick={() => send('show-cards', { handNumber })}
          >
            👁 Show my cards
          </button>
        )}
      </>
    );
  } else if (hand.legalActions.length > 0 && yourSeat !== null) {
    const call = hand.legalActions.find((option) => option.type === 'call');
    status = {
      tone: 'go',
      title: 'Your turn',
      detail: `${call ? `To call ${fmt(call.amount)} · ` : ''}stack ${fmt(yourPlayer?.stack ?? 0)}`,
    };
    controls = (
      <ActionControls
        key={`${handNumber}:${turn}`}
        actions={hand.legalActions}
        hand={hand}
        yourSeat={yourSeat}
        connected={connected}
        act={act}
      />
    );
  } else {
    status = {
      title: hand.actingSeat === null ? 'Next street…' : `${nickname(hand.actingSeat)} to act`,
      detail: yourPlayer?.folded ? 'You folded this hand' : stackNote,
    };
    if (canPreAct)
      controls = (
        <div className="pre-actions" role="group" aria-label="Pre-actions for this round">
          <span>Queue for your turn:</span>
          {(['check-fold', 'call-any'] as const).map((action) => (
            <button
              key={action}
              className={view.preAction === action ? 'toggle on' : 'toggle'}
              disabled={!connected}
              aria-pressed={view.preAction === action}
              title={
                action === 'call-any'
                  ? 'Check if free; otherwise call, even all-in'
                  : 'Check if free; otherwise fold'
              }
              onClick={() => togglePreAction(action)}
            >
              <span className="box" aria-hidden="true" />
              {preActionLabels[action]}
            </button>
          ))}
        </div>
      );
  }

  const notices = [
    !connected && 'Reconnecting to the table…',
    paused && !tournamentFinished && hand && !summary && 'The host paused dealing after this hand.',
    yourEntry?.kickPending && 'The host will remove you after this hand.',
    yourEntry && eliminated(yourEntry.seat, yourEntry.stack) && 'You are out · spectating.',
  ].filter((notice): notice is string => !!notice);

  return (
    <div className="room">
      <header className="room-bar">
        <span className="brand">Game Night</span>
        <span className="divider" aria-hidden="true" />
        <h2 className="room-name" title={table.name}>
          {table.name}
        </h2>
        <span className="pill gold" title={limits[table.limit]}>
          {shortLimits[table.limit]} · {fmt(table.smallBlind)}/{fmt(table.bigBlind)}
        </span>
        {tournament ? (
          <span className="pill">
            Level {tournament.level}
            {tournament.nextLevelInMs != null && (
              <>
                {' · '}
                <BlindCountdown
                  key={receivedAt}
                  remainingMs={tournament.nextLevelInMs}
                  receivedAt={receivedAt}
                  paused={paused}
                />
              </>
            )}
          </span>
        ) : (
          handNumber > 0 && <span className="pill">Hand #{handNumber}</span>
        )}
        <span className="spacer" />
        <button className="btn secondary" onClick={copyInvite}>
          {copied ? 'Copied!' : '🔗 Copy invite'}
        </button>
        {view.isHost && (
          <Menu label="Host ▾" title="Host controls">
            {!tournamentFinished && (
              <button disabled={!connected} onClick={() => send('set-pause', { paused: !paused })}>
                {paused
                  ? 'Resume dealing'
                  : hand && !summary
                    ? 'Pause after this hand'
                    : 'Pause dealing'}
              </button>
            )}
            <button onClick={openPlayers}>Manage players…</button>
          </Menu>
        )}
        <Menu label="⚙" title="Settings" className="icon">
          <label className="check-choice">
            <input
              type="checkbox"
              checked={deck.enabled}
              onChange={(event) => deck.change(event.target.checked)}
            />
            Four-color deck
          </label>
          <label className="check-choice">
            <input
              type="checkbox"
              checked={sound.enabled}
              onChange={(event) => sound.change(event.target.checked)}
            />
            Sound cues
          </label>
          {deck.unsaved && <p role="status">Your browser could not save the deck preference.</p>}
          {sound.unsaved && <p role="status">Your browser could not save the sound preference.</p>}
          {sound.issue && <p role="status">{sound.issue}</p>}
          <p className="menu-note">Shortcuts on your turn: F fold · C check/call · R raise</p>
        </Menu>
        <button
          className={`btn secondary${drawerOpen ? ' on' : ''}`}
          aria-pressed={drawerOpen}
          aria-label={`${drawerOpen ? 'Hide' : 'Show'} chat and players${unread ? ` (${unread} unread)` : ''}`}
          onClick={() => setDrawerOpen((open) => !open)}
        >
          💬{unread > 0 && <span className="count">{unread}</span>}
        </button>
        <button className="btn ghost" disabled={busy} onClick={leave}>
          Leave
        </button>
      </header>
      <div className={`room-main${drawerOpen ? '' : ' drawer-closed'}`}>
        <section className="room-stage" aria-label="Table">
          {notices.length > 0 && (
            <div className="room-notices">
              {notices.map((notice) => (
                <p key={notice} role="status">
                  {notice}
                </p>
              ))}
            </div>
          )}
          <div className="table-host live-table">
            <LiveTable3D {...model} />
          </div>
          <div className={`dock${status.tone ? ` ${status.tone}` : ''}`}>
            <div className="dock-status" role="status">
              <div className="dock-title">{status.title}</div>
              {status.detail && <div className="dock-detail">{status.detail}</div>}
              {timer}
            </div>
            <div className="dock-controls">{controls}</div>
          </div>
        </section>
        {drawerOpen && (
          <RoomDrawer
            view={view}
            tab={tab}
            setTab={setTab}
            unread={unread}
            chat={chat}
            connected={connected}
            muted={muted}
            setMute={(order, name) =>
              setMuted((current) => {
                const next = new Map(current);
                if (name === null) next.delete(order);
                else next.set(order, name);
                return next;
              })
            }
            send={send}
            canManageBots={canManageBots}
            eliminated={eliminated}
          />
        )}
      </div>
    </div>
  );
}

function winnerText(tournament: PokerRoomView['tournament']) {
  const winner = tournament?.result?.winner;
  return winner
    ? `${winner.nickname} (seat ${winner.seat + 1}) won the tournament.`
    : 'The tournament ended without a winner.';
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
  if (seconds <= 0) return <>blinds up next hand</>;
  return (
    <>
      next {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      {paused ? ' (paused)' : ''}
    </>
  );
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(interval);
  }, [intervalMs]);
  return now;
}

function NextHandTimer({ deadline, elapsedMs }: { deadline: number; elapsedMs: number }) {
  // Fixed when the results phase begins (the component is keyed by deadline), so the bar
  // starts at the right fraction even when joining mid-results.
  const [totalMs] = useState(() => Math.max(1, deadline - Date.now() + elapsedMs));
  return <TurnTimer deadline={deadline} totalMs={totalMs} label="Next hand in" />;
}

function TurnTimer({
  deadline,
  totalMs,
  label,
}: {
  deadline: number;
  totalMs: number;
  label?: string;
}) {
  const now = useNow(250);
  const remaining = Math.max(0, deadline - now);
  const fraction = totalMs > 0 ? Math.min(1, remaining / totalMs) : 0;
  return (
    <div className="timer" data-low={(!label && remaining <= 5000) || undefined}>
      <div className="timer-bar" aria-hidden="true">
        <i style={{ transform: `scaleX(${fraction})` }} />
      </div>
      <span>
        {label && `${label} `}
        {Math.ceil(remaining / 1000)}s
      </span>
    </div>
  );
}
