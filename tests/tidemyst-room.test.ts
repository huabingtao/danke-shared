import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { recognizeRoomNumber, type GridDetection } from '../src/domains/tidemyst/recognition';

it('reads a real HUD and rejects a mismatched size or a missing room number', () => {
  // Only the white HUD glyphs “: 39 (12×12)” from the game screenshot are retained.
  const rows = readFileSync('tests/fixtures/tidemyst-room-39.txt', 'utf8').trim().split('\n');
  const grid: GridDetection = {
    size: 12, rect: { x: 0, y: 150, width: 500, height: 500 }, confidence: 1, reason: 'test',
  };
  const width = 500;
  const image = { width, height: 700, data: new Uint8ClampedArray(width * 700 * 4) };
  rows.forEach((row, y) => [...row].forEach((bit, x) => {
    if (bit === '#') {
      const offset = ((80 + y) * width + 230 + x) * 4;
      image.data.fill(255, offset, offset + 4);
    }
  }));
  expect(recognizeRoomNumber(image, grid)).toBe('39');
  expect(recognizeRoomNumber(image, { ...grid, size: 8 })).toBeNull();
  image.data.fill(0);
  expect(recognizeRoomNumber(image, grid)).toBeNull();
});
