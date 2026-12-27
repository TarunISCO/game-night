import {
  POKER_CHAT_MAX_LENGTH,
  POKER_REACTIONS,
  type PokerChatMessage,
  type PokerReaction,
} from '@game-night/game-poker';
import { useEffect, useRef, useState } from 'react';
import { reactionLabels } from './labels';

const quickPhrases = ['Good luck!', 'Nice hand!', 'Well played!', 'Thanks!'];

export default function TableChat({
  messages,
  canPost,
  connected,
  ownOrder,
  muted,
  setMute,
  post,
  react,
}: {
  messages: readonly PokerChatMessage[];
  canPost: boolean;
  connected: boolean;
  ownOrder: number | undefined;
  muted: ReadonlyMap<number, string>;
  setMute: (seatedOrder: number, nickname: string | null) => void;
  post: (text: string) => void;
  react: (reaction: PokerReaction) => void;
}) {
  const [draft, setDraft] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const visible = messages.filter(({ seatedOrder }) => !muted.has(seatedOrder));

  useEffect(() => {
    if (list.current && follow.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, muted]);

  return (
    <section className="hand-info table-chat" aria-label="Table chat">
      <h3>Table chat</h3>
      <div
        className="chat-messages"
        role="log"
        aria-label="Chat messages"
        ref={list}
        onScroll={({ currentTarget: element }) => {
          follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 16;
        }}
      >
        {visible.length === 0 && <p>No visible messages.</p>}
        {visible.map(({ id, nickname, seatedOrder, text }) => (
          <div className="chat-message" key={id}>
            <div className="chat-sender">
              <strong>{nickname}</strong>
              {seatedOrder !== ownOrder && (
                <button
                  className="btn secondary"
                  aria-label={`Mute ${nickname}`}
                  onClick={() => setMute(seatedOrder, nickname)}
                >
                  Mute
                </button>
              )}
            </div>
            <p>{text}</p>
          </div>
        ))}
      </div>
      {muted.size > 0 && (
        <div className="action-bar" aria-label="Muted players" role="group">
          {[...muted].map(([order, name]) => (
            <button className="btn secondary" key={order} onClick={() => setMute(order, null)}>
              Unmute {name}
            </button>
          ))}
        </div>
      )}
      {canPost ? (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              post(draft.trim());
              setDraft('');
            }}
          >
            <label>
              Message
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={POKER_CHAT_MAX_LENGTH}
                autoComplete="off"
                required
              />
            </label>
            <button className="btn" disabled={!connected || !draft.trim()}>
              Send
            </button>
          </form>
          <div className="action-bar" role="group" aria-label="Quick phrases">
            {quickPhrases.map((phrase) => (
              <button
                key={phrase}
                className="btn secondary"
                disabled={!connected}
                onClick={() => post(phrase)}
              >
                {phrase}
              </button>
            ))}
          </div>
          <div className="action-bar" role="group" aria-label="Seat reactions">
            {POKER_REACTIONS.map((reaction) => (
              <button
                key={reaction}
                className="btn secondary"
                disabled={!connected}
                aria-label={reactionLabels[reaction].name}
                onClick={() => react(reaction)}
              >
                {reactionLabels[reaction].emoji}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p>Spectators can read chat but cannot post.</p>
      )}
    </section>
  );
}
