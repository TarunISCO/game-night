import { Client, CloseCode, ErrorCode, MatchMakeError, type Room } from '@colyseus/sdk';
import {
  POKER_CHAT_LIMIT,
  POKER_REACTION_MS,
  type PokerChatMessage,
  type PokerRoomListing,
  type PokerRoomView,
  type PokerSeatReaction,
} from '@game-night/game-poker';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePokerSound } from './usePokerSound';

export const inviteHash = (id: string) => `#/room/${id}`;
export const tokenKey = (id: string) => `game-night:reconnect:${id}`;

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function usePoker() {
  const sdk = useMemo(
    () =>
      new Client(
        import.meta.env.VITE_GAME_SERVER_URL ??
          new URL('/poker-server', window.location.origin).href,
      ),
    [],
  );
  const [roomId, setRoomId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<{ view: PokerRoomView; receivedAt: number } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [chat, setChat] = useState<readonly PokerChatMessage[]>([]);
  const [reactions, setReactions] = useState<(PokerSeatReaction & { until: number })[]>([]);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const current = useRef<Room | null>(null);
  const mounted = useRef(false);
  const sound = usePokerSound();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const active = current.current;
      current.current = null;
      if (active) {
        sessionStorage.removeItem(tokenKey(active.roomId));
        void active
          .leave()
          .catch((failure: unknown) => console.error('Could not leave poker room', failure));
      }
    };
  }, []);

  useEffect(() => {
    if (!reactions.length) return;
    const until = Math.min(...reactions.map((reaction) => reaction.until));
    const timer = window.setTimeout(
      () => {
        const now = performance.now();
        setReactions((previous) => previous.filter((reaction) => reaction.until > now));
      },
      Math.max(1, Math.ceil(until - performance.now())),
    );
    return () => window.clearTimeout(timer);
  }, [reactions]);

  async function connect(open: () => Promise<Room>) {
    if (busy || current.current) return;
    setBusy(true);
    setError(null);
    if (sound.settings.enabled) sound.start();
    try {
      const joined = await open();
      if (!mounted.current) {
        await joined.leave();
        return;
      }
      current.current = joined;
      setRoomId(joined.roomId);
      setConnected(true);
      window.location.hash = inviteHash(joined.roomId);
      const saveToken = () =>
        sessionStorage.setItem(tokenKey(joined.roomId), joined.reconnectionToken);
      saveToken();
      // Seed from the first snapshot after joining or reconnecting, not from an old turn.
      let previousView: PokerRoomView | null = null;
      joined.onMessage('view', (view: PokerRoomView) => {
        if (current.current !== joined) return;
        const previous = previousView;
        previousView = view;
        setSnapshot({ view, receivedAt: performance.now() });
        if (previous) sound.play(previous, view);
      });
      joined.onMessage('chat-history', (messages: PokerChatMessage[]) => {
        if (current.current === joined) setChat(messages);
      });
      joined.onMessage('chat-message', (message: PokerChatMessage) => {
        if (current.current === joined) {
          setChat((previous) => [...previous.slice(-(POKER_CHAT_LIMIT - 1)), message]);
        }
      });
      joined.onMessage('seat-reaction', (reaction: PokerSeatReaction) => {
        if (current.current === joined) {
          const until = performance.now() + POKER_REACTION_MS;
          setReactions((previous) => [
            ...previous.filter(({ seat }) => seat !== reaction.seat),
            { ...reaction, until },
          ]);
        }
      });
      joined.onMessage('room-error', ({ message }: { message: string }) => setError(message));
      joined.onDrop(() => setConnected(false));
      joined.onReconnect(() => {
        previousView = null;
        saveToken();
        setConnected(true);
        joined.send('get-view');
        joined.send('get-chat');
      });
      joined.onLeave((code, reason) => {
        if (current.current !== joined) return;
        sound.stop();
        current.current = null;
        setRoomId(null);
        setSnapshot(null);
        setChat([]);
        setReactions([]);
        setConnected(false);
        if (code === CloseCode.CONSENTED) {
          sessionStorage.removeItem(tokenKey(joined.roomId));
          setError(reason || 'The room closed the connection.');
        } else {
          setError('Connection ended. Reconnect to reclaim your seat if it is still reserved.');
        }
      });
      joined.send('get-view');
      joined.send('get-chat');
    } catch (failure) {
      sound.stop();
      if (mounted.current) setError(errorMessage(failure));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function leave() {
    const active = current.current;
    if (!active) return;
    setBusy(true);
    current.current = null;
    sound.stop();
    sessionStorage.removeItem(tokenKey(active.roomId));
    try {
      await active.leave();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setConnected(false);
      setRoomId(null);
      setSnapshot(null);
      setChat([]);
      setReactions([]);
      setBusy(false);
      window.location.hash = '/';
    }
  }

  function resume(id: string, token: string) {
    return connect(async () => {
      try {
        return await sdk.reconnect(token);
      } catch (failure) {
        if (
          failure instanceof MatchMakeError &&
          (failure.code === ErrorCode.MATCHMAKE_EXPIRED ||
            failure.code === ErrorCode.MATCHMAKE_INVALID_ROOM_ID)
        ) {
          sessionStorage.removeItem(tokenKey(id));
          throw new Error('Your seat is no longer reserved.', { cause: failure });
        }
        throw failure;
      }
    });
  }

  function send(type: string, payload?: unknown) {
    const active = current.current;
    if (!active || !connected) {
      setError('The table is reconnecting. Try again when it is connected.');
      return;
    }
    setError(null);
    active.send(type, payload);
  }

  return {
    sdk,
    roomId,
    snapshot,
    chat,
    reactions,
    sound: sound.settings,
    busy,
    connected,
    error,
    connect,
    leave,
    resume,
    send,
  };
}

export function useLobby(sdk: Client, enabled: boolean, retry: number) {
  const [rooms, setRooms] = useState<PokerRoomListing[]>([]);
  const [status, setStatus] = useState('Connecting to the lobby…');
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let lobby: Room | undefined;
    setStatus('Connecting to the lobby…');
    void sdk
      .joinOrCreate('lobby', { filter: { name: 'poker' } })
      .then(async (joined) => {
        if (!live) {
          await joined.leave();
          return;
        }
        lobby = joined;
        joined.onMessage('rooms', (list: PokerRoomListing[]) => {
          setRooms(list);
          setStatus('');
        });
        joined.onMessage('+', ([id, room]: [string, PokerRoomListing]) =>
          setRooms((list) => [...list.filter((entry) => entry.roomId !== id), room]),
        );
        joined.onMessage('-', (id: string) =>
          setRooms((list) => list.filter((room) => room.roomId !== id)),
        );
        joined.onDrop(() => setStatus('Reconnecting to the lobby…'));
        joined.onReconnect(() => joined.send('filter', { name: 'poker' }));
        joined.onLeave(() => {
          if (live) setStatus('Lobby disconnected.');
        });
        joined.send('filter', { name: 'poker' });
      })
      .catch((failure: unknown) => {
        if (live) setStatus(`Lobby unavailable: ${errorMessage(failure)}`);
      });
    return () => {
      live = false;
      if (lobby)
        void lobby
          .leave()
          .catch((failure: unknown) => console.error('Could not leave lobby', failure));
    };
  }, [sdk, enabled, retry]);
  return { rooms, status };
}
