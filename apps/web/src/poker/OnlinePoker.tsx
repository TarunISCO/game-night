import type { BettingLimit, PokerRoomSettings } from '@game-night/game-poker';
import { lazy, Suspense, useRef, useState, type FormEvent } from 'react';
import { limits } from './labels';
import { tokenKey, useLobby, usePoker } from './usePoker';

const LiveRoom = lazy(() => import('./LiveRoom'));

const isLimit = (value: string): value is BettingLimit => Object.hasOwn(limits, value);
const newCreatorToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

export default function OnlinePoker({ invite }: { invite: string | null }) {
  const {
    sdk,
    roomId,
    snapshot,
    chat,
    reactions,
    sound,
    busy,
    connected,
    error,
    connect,
    leave,
    resume,
    send,
  } = usePoker();
  const [nickname, setNickname] = useState('');
  const [tournament, setTournament] = useState(false);
  const [enteredCode, setEnteredCode] = useState<string | null>(null);
  const joinPassword = useRef<HTMLInputElement>(null);
  const [retry, setRetry] = useState(0);
  const { rooms, status } = useLobby(sdk, !roomId, retry);
  const roomCode = enteredCode ?? invite ?? '';
  const reconnect = invite ? sessionStorage.getItem(tokenKey(invite)) : null;

  function join(id: string, password?: string) {
    const code = id.trim();
    if (code && nickname.trim()) void connect(() => sdk.joinById(code, { nickname, password }));
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const limit = String(fields.get('limit'));
    const password = String(fields.get('password')) || undefined;
    void connect(() => {
      if (!isLimit(limit)) throw new Error('Invalid betting structure');
      const settings: PokerRoomSettings = {
        name: String(fields.get('name')),
        inviteOnly: fields.has('inviteOnly'),
        limit,
        buyIn: Number(fields.get('buyIn')),
        rebuys: fields.has('rebuys'),
        smallBlind: Number(fields.get('smallBlind')),
        bigBlind: Number(fields.get('bigBlind')),
        turnSeconds: Number(fields.get('turnSeconds')),
        blindLevelMinutes: tournament ? Number(fields.get('blindLevelMinutes')) : null,
      };
      return sdk.create('poker', {
        ...settings,
        nickname,
        password,
        creatorToken: newCreatorToken(),
      });
    });
  }

  return (
    <div className="stage online">
      <header className="topbar">
        <h1 className="brand">Game Night</h1>
        <div className="spacer" />
        {roomId ? (
          <button className="btn secondary" disabled={busy} onClick={() => void leave()}>
            Leave table
          </button>
        ) : (
          <a className="btn secondary" href="#/demo">
            3D demo
          </a>
        )}
      </header>
      {error && (
        <p className="online-error" role="alert">
          {error}
        </p>
      )}
      {roomId ? (
        snapshot ? (
          <Suspense fallback={<p className="online-notice">Loading table…</p>}>
            <LiveRoom
              roomId={roomId}
              {...snapshot}
              chat={chat}
              reactions={reactions}
              sound={sound}
              connected={connected}
              send={send}
            />
          </Suspense>
        ) : (
          <p className="online-notice" role="status">
            Waiting for the table snapshot…
          </p>
        )
      ) : (
        <main className="lobby">
          <div className="lobby-intro">
            <p className="eyebrow">Texas Hold&apos;em</p>
            <h2>Poker lobby</h2>
            <p>Play chips only. Create a table with friends or join an open room.</p>
            <label>
              Nickname
              <input
                value={nickname}
                maxLength={24}
                onChange={(event) => setNickname(event.target.value)}
                autoComplete="nickname"
              />
            </label>
            {invite && reconnect && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => void resume(invite, reconnect)}
              >
                Resume reserved seat
              </button>
            )}
          </div>
          <div className="lobby-grid">
            <section className="online-panel">
              <h3>Create a table</h3>
              <form onSubmit={create}>
                <label>
                  Table name
                  <input name="name" autoComplete="off" maxLength={48} required />
                </label>
                <label>
                  Betting structure
                  <select name="limit">
                    {Object.entries(limits).map(([value, title]) => (
                      <option key={value} value={value}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="buy-in-fields">
                  <label>
                    Small blind
                    <input name="smallBlind" type="number" min="1" defaultValue="5" required />
                  </label>
                  <label>
                    Big blind
                    <input name="bigBlind" type="number" min="1" defaultValue="10" required />
                  </label>
                  <label>
                    Buy-in
                    <input name="buyIn" type="number" min="1" defaultValue="200" required />
                  </label>
                  <label>
                    Turn seconds
                    <input name="turnSeconds" type="number" min="1" defaultValue="20" required />
                  </label>
                </div>
                <label className="check-choice">
                  <input
                    type="checkbox"
                    checked={tournament}
                    onChange={(event) => setTournament(event.target.checked)}
                  />{' '}
                  Single-table tournament
                </label>
                {tournament && (
                  <label>
                    Minutes per blind level
                    <input
                      name="blindLevelMinutes"
                      type="number"
                      min="1"
                      max="1440"
                      defaultValue="5"
                      required
                    />
                  </label>
                )}
                <label className="check-choice">
                  <input type="checkbox" name="inviteOnly" defaultChecked /> Invite only
                </label>
                <label>
                  Table password (optional)
                  <input
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    maxLength={128}
                  />
                </label>
                {tournament ? (
                  <p>Seats lock at the first deal. No rebuys.</p>
                ) : (
                  <label className="check-choice">
                    <input type="checkbox" name="rebuys" /> Allow rebuys at zero chips
                  </label>
                )}
                <button className="btn" disabled={busy || !nickname.trim()}>
                  Create table
                </button>
              </form>
            </section>
            <section className="online-panel">
              <h3>Join a table</h3>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  join(roomCode, joinPassword.current?.value || undefined);
                }}
              >
                <label>
                  Room code
                  <input
                    value={roomCode}
                    onChange={(event) => {
                      setEnteredCode(event.target.value);
                      if (joinPassword.current) joinPassword.current.value = '';
                    }}
                    autoComplete="off"
                    required
                  />
                </label>
                <label>
                  Table password (if required)
                  <input ref={joinPassword} type="password" autoComplete="off" maxLength={128} />
                </label>
                <button className="btn" disabled={busy || !nickname.trim()}>
                  Join by code
                </button>
              </form>
              <h3>Public tables</h3>
              {status ? (
                <div>
                  <p role="status">{status}</p>
                  <button className="btn secondary" onClick={() => setRetry((value) => value + 1)}>
                    Retry lobby
                  </button>
                </div>
              ) : rooms.length === 0 ? (
                <p>No public tables are open.</p>
              ) : (
                <ul className="public-list">
                  {rooms.map((room) => (
                    <li key={room.roomId}>
                      <div>
                        <strong>{room.metadata?.name ?? room.roomId}</strong>
                        <p>
                          {room.metadata
                            ? `${limits[room.metadata.limit]} · ${room.metadata.buyIn} chips · `
                            : ''}
                          {room.clients} online
                          {room.metadata?.tournament ? ' · Tournament' : ''}
                          {room.metadata?.passwordRequired ? ' · Password required' : ''}
                        </p>
                      </div>
                      <button
                        className="btn secondary"
                        disabled={busy || room.locked || !nickname.trim()}
                        onClick={() => {
                          if (!room.metadata?.passwordRequired) {
                            join(room.roomId);
                            return;
                          }
                          setEnteredCode(room.roomId);
                          if (joinPassword.current) {
                            joinPassword.current.value = '';
                            joinPassword.current.focus();
                          }
                        }}
                      >
                        {room.metadata?.passwordRequired ? 'Enter password' : 'Join'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </main>
      )}
    </div>
  );
}
