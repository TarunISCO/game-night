import { createGameServer } from './server.js';

const port = Number(process.env.PORT ?? 2567);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new RangeError('PORT must be an integer from 1 through 65535');
}
const host = process.env.HOST ?? '127.0.0.1';
await createGameServer().listen(port, host);
console.log(`Game Night server listening on ${host}:${port}`);
