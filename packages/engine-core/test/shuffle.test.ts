import { expect, it, vi } from 'vitest';
import { shuffleForServer } from '../src/server.js';

const { randomInt } = vi.hoisted(() => ({ randomInt: vi.fn<(max: number) => number>() }));
vi.mock('node:crypto', () => ({ randomInt }));

it('swaps with a uniform crypto draw over the remaining positions without changing the input', () => {
  randomInt.mockReturnValueOnce(3).mockReturnValueOnce(0).mockReturnValueOnce(0);
  const input = Object.freeze(['a', 'b', 'c', 'd']);
  expect(shuffleForServer(input)).toEqual(['b', 'c', 'a', 'd']);
  expect(randomInt.mock.calls).toEqual([[4], [3], [2]]);
});
