import type {
  PokerChatMessage,
  PokerHandHistoryEntry,
  PokerRoomView,
} from '@game-night/game-poker';
import { fmt, SEAT_COUNT } from '../table/demo';
import { cardText, HandPayouts, seatName } from './handText';
import TableChat from './TableChat';

export type DrawerTab = 'chat' | 'players';

export default function RoomDrawer({
  view,
  tab,
  setTab,
  unread,
  chat,
  connected,
  muted,
  setMute,
  send,
  canManageBots,
  eliminated,
}: {
  view: PokerRoomView;
  tab: DrawerTab;
  setTab: (tab: DrawerTab) => void;
  unread: number;
  chat: readonly PokerChatMessage[];
  connected: boolean;
  muted: ReadonlyMap<number, string>;
  setMute: (seatedOrder: number, nickname: string | null) => void;
  send: (type: string, payload?: unknown) => void;
  canManageBots: boolean;
  eliminated: (seat: number, stack: number) => boolean;
}) {
  const { seats, yourSeat, hand, tournament, table } = view;
  const summary = hand?.street === 'complete';
  const yourEntry = seats.find(({ seat }) => seat === yourSeat);
  return (
    <aside className="drawer" aria-label="Table panel">
      <div className="drawer-tabs" role="tablist">
        <button
          role="tab"
          id="drawer-tab-chat"
          aria-selected={tab === 'chat'}
          aria-controls="drawer-panel"
          onClick={() => setTab('chat')}
        >
          Chat {unread > 0 && <span className="count">{unread}</span>}
        </button>
        <button
          role="tab"
          id="drawer-tab-players"
          aria-selected={tab === 'players'}
          aria-controls="drawer-panel"
          onClick={() => setTab('players')}
        >
          Players <span className="count muted">{seats.length}</span>
        </button>
      </div>
      <div
        className="drawer-body"
        id="drawer-panel"
        role="tabpanel"
        aria-labelledby={`drawer-tab-${tab}`}
      >
        {tab === 'chat' ? (
          <TableChat
            messages={chat}
            canPost={view.canChat}
            connected={connected}
            ownOrder={yourEntry?.seatedOrder}
            muted={muted}
            setMute={setMute}
            post={(text) => send('chat', { text })}
            react={(reaction) => send('react', { reaction })}
          />
        ) : (
          <div className="players-panel">
            {view.canRebuy && (
              <button className="btn wide" disabled={!connected} onClick={() => send('rebuy')}>
                Rebuy {fmt(table.buyIn)} chips
              </button>
            )}
            {yourSeat === null && !tournament && (
              <p className="muted-note">You are watching. Pick an open seat to play next hand.</p>
            )}
            <ol className="seat-list">
              {Array.from({ length: SEAT_COUNT }, (_, seat) => {
                const entry = seats.find((p) => p.seat === seat);
                const afterHand = hand && !summary && hand.players.some((p) => p.seat === seat);
                if (!entry) {
                  return (
                    <li key={seat} className="empty">
                      <span>
                        <b>Seat {seat + 1}</b>
                        <small>Empty</small>
                      </span>
                      {!tournament && (
                        <span className="seat-actions">
                          {yourSeat === null && (
                            <button
                              className="btn small"
                              disabled={!connected}
                              onClick={() => send('sit', { seat })}
                            >
                              Sit here
                            </button>
                          )}
                          {canManageBots && (
                            <button
                              className="btn secondary small"
                              disabled={!connected}
                              aria-label={`Add bot to seat ${seat + 1}`}
                              onClick={() => send('add-bot', { seat })}
                            >
                              Add bot
                            </button>
                          )}
                        </span>
                      )}
                    </li>
                  );
                }
                const notes = [
                  `Seat ${seat + 1}`,
                  entry.isBot && 'bot',
                  eliminated(seat, entry.stack) && 'eliminated',
                  !entry.connected && 'away',
                  entry.kickPending && 'removal queued',
                ].filter(Boolean);
                return (
                  <li key={seat} className={seat === yourSeat ? 'you' : undefined}>
                    <span>
                      <b>
                        {entry.nickname}
                        {seat === yourSeat ? ' (you)' : ''}
                      </b>
                      <small>{notes.join(' · ')}</small>
                    </span>
                    <span className="seat-actions">
                      <span className="stack">{fmt(entry.stack)}</span>
                      {view.isHost &&
                        seat !== yourSeat &&
                        !entry.kickPending &&
                        (!entry.isBot || canManageBots) && (
                          <button
                            className="btn secondary small"
                            disabled={!connected}
                            aria-label={`Remove ${entry.nickname} from seat ${seat + 1}${afterHand ? ' after this hand' : ''}`}
                            onClick={() => send('kick', { seat, seatedOrder: entry.seatedOrder })}
                          >
                            {afterHand ? 'Remove after hand' : 'Remove'}
                          </button>
                        )}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </div>
      <HandHistory history={view.history} />
    </aside>
  );
}

function HandHistory({ history }: { history: readonly PokerHandHistoryEntry[] }) {
  const latest = history[0];
  return (
    <details className="history-section">
      <summary>
        <span>Hand history</span>
        <small>{latest ? `Hand ${latest.handNumber}` : 'no hands yet'}</small>
      </summary>
      <div className="history-list">
        {history.length === 0 && <p>Only completed hands you were dealt into appear here.</p>}
        {history.map(({ handNumber, handNames, board, settlement, showdown }) => (
          <details className="history-entry" key={handNumber}>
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
      </div>
    </details>
  );
}
