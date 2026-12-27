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
    <section className="table-chat" aria-label="Table chat">
      <div
        className="chat-messages"
        role="log"
        aria-label="Chat messages"
        ref={list}
        onScroll={({ currentTarget: element }) => {
          follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 16;
        }}
      >
        {visible.length === 0 && <p className="muted-note">No messages yet. Say hi!</p>}
        {visible.map(({ id, nickname, seatedOrder, text }) => (
          <div className="chat-message" key={id}>
            <div className="chat-sender">
              <strong>{nickname}</strong>
              {seatedOrder !== ownOrder && (
                <button
                  className="chip mute"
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
        <div className="chips" aria-label="Muted players" role="group">
          {[...muted].map(([order, name]) => (
            <button className="chip" key={order} onClick={() => setMute(order, null)}>
              Unmute {name}
            </button>
          ))}
        </div>
      )}
      {canPost ? (
        <div className="chat-foot">
          <div className="chips" role="group" aria-label="Quick phrases">
            {quickPhrases.map((phrase) => (
              <button
                key={phrase}
                className="chip"
                disabled={!connected}
                onClick={() => post(phrase)}
              >
                {phrase}
              </button>
            ))}
          </div>
          <div className="chips" role="group" aria-label="Seat reactions">
            {POKER_REACTIONS.map((reaction) => (
              <button
                key={reaction}
                className="chip emoji"
                disabled={!connected}
                aria-label={reactionLabels[reaction].name}
                title={reactionLabels[reaction].name}
                onClick={() => react(reaction)}
              >
                {reactionLabels[reaction].emoji}
              </button>
            ))}
          </div>
          <form
            className="chat-input"
            onSubmit={(event) => {
              event.preventDefault();
              post(draft.trim());
              setDraft('');
            }}
          >
            <label className="visually-hidden" htmlFor="chat-draft">
              Message
            </label>
            <input
              id="chat-draft"
              placeholder="Message the table…"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={POKER_CHAT_MAX_LENGTH}
              autoComplete="off"
              required
            />
            <button className="btn" disabled={!connected || !draft.trim()}>
              Send
            </button>
          </form>
        </div>
      ) : (
        <p className="muted-note chat-foot">Spectators can read chat but cannot post.</p>
      )}
    </section>
  );
}
