import type { PokerRoomListing } from '@game-night/game-poker';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { CreateTableDialog, type CreateTableRequest } from './CreateTableDialog';
import { limits } from './labels';
import { tokenKey, useLobby, usePoker } from './usePoker';

const LiveRoom = lazy(() => import('./LiveRoom'));

const newCreatorToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

function rowAction(room: PokerRoomListing) {
  const meta = room.metadata;
  if (room.locked) return { label: 'Full', primary: false, disabled: true };
  if (meta?.passwordRequired) return { label: 'Enter password', primary: false, disabled: false };
  const seatsOpen = meta ? meta.seated < meta.maxSeats && !(meta.tournament && meta.started) : true;
  return seatsOpen
    ? { label: 'Join', primary: true, disabled: false }
    : { label: 'Watch', primary: false, disabled: false };
}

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
  const [nicknameHint, setNicknameHint] = useState(false);
  const [creating, setCreating] = useState(false);
  const [enteredCode, setEnteredCode] = useState<string | null>(null);
  const nicknameInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const joinPassword = useRef<HTMLInputElement>(null);
  const autoSitRoom = useRef<string | null>(null);
  const [retry, setRetry] = useState(0);
  const { rooms, status } = useLobby(sdk, !roomId, retry);
  const roomCode = enteredCode ?? invite ?? '';
  const reconnect = invite ? sessionStorage.getItem(tokenKey(invite)) : null;
  const online = rooms.reduce((total, room) => total + room.clients, 0);

  // "Create & sit down": take seat 1 once the new room's first snapshot arrives.
  useEffect(() => {
    if (!snapshot || !roomId || autoSitRoom.current !== roomId) return;
    autoSitRoom.current = null;
    if (snapshot.view.yourSeat === null) send('sit', { seat: 0 });
  }, [snapshot, roomId, send]);

  function needNickname() {
    if (nickname.trim()) return false;
    setNicknameHint(true);
    nicknameInput.current?.focus();
    return true;
  }

  function join(id: string, password?: string) {
    const code = id.trim();
    if (!code || needNickname()) return;
    void connect(() => sdk.joinById(code, { nickname, password }));
  }

  function create({ settings, password }: CreateTableRequest) {
    if (needNickname()) return;
    setCreating(false);
    void connect(async () => {
      const room = await sdk.create('poker', {
        ...settings,
        nickname,
        password,
        creatorToken: newCreatorToken(),
      });
      autoSitRoom.current = room.roomId;
      return room;
    });
  }

  function focusJoin(code?: string) {
    if (code !== undefined) setEnteredCode(code);
    if (joinPassword.current) joinPassword.current.value = '';
    (code === undefined ? codeInput : joinPassword).current?.focus();
  }

  return (
    <div className="stage online">
      {!(roomId && snapshot) && (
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
      )}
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
              busy={busy}
              send={send}
              leave={() => void leave()}
            />
          </Suspense>
        ) : (
          <p className="online-notice" role="status">
            Waiting for the table snapshot…
          </p>
        )
      ) : (
        <main className="lobby">
          <section className="lobby-hero">
            <div className="lobby-hero-text">
              <h2>Texas Hold&apos;em with friends</h2>
              <p>
                Play chips only. Create a private table and share the link, or join an open game.
              </p>
            </div>
            <label className="lobby-nickname">
              Your nickname
              <input
                ref={nicknameInput}
                value={nickname}
                maxLength={24}
                placeholder="Enter a nickname"
                aria-invalid={nicknameHint && !nickname.trim()}
                onChange={(event) => setNickname(event.target.value)}
                autoComplete="nickname"
              />
              {nicknameHint && !nickname.trim() && (
                <small className="field-error">Pick a nickname to create or join a table.</small>
              )}
            </label>
            <div className="lobby-cta">
              <button
                className="btn big"
                disabled={busy}
                onClick={() => {
                  if (!needNickname()) setCreating(true);
                }}
              >
                ＋ Create table
              </button>
              <button className="btn secondary big" onClick={() => focusJoin()}>
                Join with code
              </button>
            </div>
          </section>

          <section className="lobby-tables panel" aria-labelledby="open-tables">
            <header>
              <h3 id="open-tables">Open tables</h3>
              {!status && (
                <span className="pill">
                  {rooms.length} {rooms.length === 1 ? 'table' : 'tables'} · {online} online
                </span>
              )}
            </header>
            {status ? (
              <div className="lobby-empty">
                <p role="status">{status}</p>
                <button className="btn secondary" onClick={() => setRetry((value) => value + 1)}>
                  Retry lobby
                </button>
              </div>
            ) : rooms.length === 0 ? (
              <div className="lobby-empty">
                <p>No public tables are open right now.</p>
                <button className="btn" onClick={() => !needNickname() && setCreating(true)}>
                  Start one
                </button>
              </div>
            ) : (
              <table className="table-list">
                <thead>
                  <tr>
                    <th>Table</th>
                    <th>Game</th>
                    <th>Stakes</th>
                    <th>Seats</th>
                    <th>
                      <span className="visually-hidden">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rooms.map((room) => {
                    const meta = room.metadata;
                    const action = rowAction(room);
                    return (
                      <tr key={room.roomId}>
                        <td>
                          <strong>{meta?.name ?? room.roomId}</strong>
                          {meta?.tournament && <span className="pill gold">Tournament</span>}
                          {meta?.passwordRequired && (
                            <span
                              className="lock"
                              aria-label="Password required"
                              title="Password required"
                            >
                              🔒
                            </span>
                          )}
                          <small>
                            {meta?.tournament && meta.started
                              ? 'In progress · seats locked'
                              : `${room.clients} online`}
                          </small>
                        </td>
                        <td>{meta ? limits[meta.limit] : '—'}</td>
                        <td>
                          {meta
                            ? `${meta.smallBlind.toLocaleString()}/${meta.bigBlind.toLocaleString()} · ${meta.buyIn.toLocaleString()}`
                            : '—'}
                        </td>
                        <td>
                          {meta && (
                            <span
                              className="seat-meter"
                              aria-label={`${meta.seated} of ${meta.maxSeats} seats taken`}
                            >
                              <span aria-hidden="true">
                                {Array.from({ length: meta.maxSeats }, (_, index) => (
                                  <i key={index} className={index < meta.seated ? 'taken' : ''} />
                                ))}
                              </span>
                              <small>
                                {meta.seated}/{meta.maxSeats}
                              </small>
                            </span>
                          )}
                        </td>
                        <td>
                          <button
                            className={action.primary ? 'btn' : 'btn secondary'}
                            disabled={busy || action.disabled}
                            onClick={() =>
                              meta?.passwordRequired ? focusJoin(room.roomId) : join(room.roomId)
                            }
                          >
                            {action.label}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <p className="lobby-footnote">
              Link-only tables aren&apos;t listed. Ask your host for the invite link or code.
            </p>
          </section>

          <aside className="lobby-side">
            {invite && reconnect && (
              <section className="panel">
                <h3>Resume your seat</h3>
                <p>Your seat at table {invite} may still be reserved.</p>
                <button
                  className="btn wide"
                  disabled={busy}
                  onClick={() => void resume(invite, reconnect)}
                >
                  Resume seat
                </button>
              </section>
            )}
            <section className="panel">
              <h3>Join with code</h3>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  join(roomCode, joinPassword.current?.value || undefined);
                }}
              >
                <label>
                  Room code
                  <input
                    ref={codeInput}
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
                  Password (if required)
                  <input ref={joinPassword} type="password" autoComplete="off" maxLength={128} />
                </label>
                <button className="btn wide" disabled={busy}>
                  Join table
                </button>
              </form>
            </section>
          </aside>
        </main>
      )}
      <CreateTableDialog
        open={creating && !roomId}
        busy={busy}
        defaultName={nickname.trim() ? `${nickname.trim()}'s table` : ''}
        onClose={() => setCreating(false)}
        onCreate={create}
      />
    </div>
  );
}
