import type { Server as HttpServer } from 'node:http';
import { defineRoom, defineServer, LobbyRoom } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { PokerRoom } from './poker-room.js';

export function createGameServer(httpServer?: HttpServer) {
  return defineServer({
    greet: false,
    gracefullyShutdown: !httpServer,
    transport: new WebSocketTransport({ server: httpServer }),
    rooms: {
      lobby: defineRoom(LobbyRoom),
      poker: defineRoom(PokerRoom).enableRealtimeListing(),
    },
  });
}
