import { expect, it } from 'vitest';
import { errorCorrection, formatBits, MAX_QR_BYTES, qrCode } from './qr-code';

/** Reads a code back the way a scanner does, from what the standard says about the layout. */
function read(rows: boolean[][]): string {
  const size = rows.length;
  const at = (x: number, y: number): number => Number(rows[y]![x]);

  // The format next to the top left corner, from its highest bit to its lowest, and its copy.
  const format = [
    ...[0, 1, 2, 3, 4, 5, 7, 8].map((x) => at(x, 8)),
    ...[7, 5, 4, 3, 2, 1, 0].map((y) => at(8, y)),
  ].join('');
  const copy = [
    ...Array.from({ length: 7 }, (_, i) => at(8, size - 1 - i)),
    ...Array.from({ length: 8 }, (_, i) => at(size - 8 + i, 8)),
  ].join('');
  expect(copy).toBe(format);
  expect(at(8, size - 8)).toBe(1);
  const mask = FORMATS.indexOf(format);
  expect(mask).toBeGreaterThanOrEqual(0);

  const alignment = { 21: null, 25: 18, 29: 22 }[size]!;
  const isData = (x: number, y: number): boolean => {
    if (x === 6 || y === 6) return false;
    if ((x < 9 && y < 9) || (x > size - 9 && y < 9) || (x < 9 && y > size - 9)) return false;
    return alignment === null || Math.max(Math.abs(x - alignment), Math.abs(y - alignment)) > 2;
  };
  const bits: number[] = [];
  const pairs = Array.from({ length: (size - 1) / 2 }, (_, i) => size - 1 - 2 * i);
  pairs.forEach((column, i) => {
    const right = column <= 6 ? column - 1 : column;
    for (let step = 0; step < size; step++) {
      const y = i % 2 === 0 ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (isData(x, y)) bits.push(at(x, y) ^ Number(isMasked(mask, x, y)));
      }
    }
  });
  const bytes = Array.from({ length: bits.length >> 3 }, (_, i) =>
    parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2),
  );
  const count = { 21: 16, 25: 28, 29: 44 }[size]!;
  expect(bytes.slice(count)).toEqual(errorCorrection(bytes.slice(0, count), bytes.length - count));

  const text = bits.join('');
  expect(text.slice(0, 4)).toBe('0100');
  const length = parseInt(text.slice(4, 12), 2);
  const content = Array.from({ length }, (_, i) => parseInt(text.slice(12 + i * 8, 20 + i * 8), 2));
  return new TextDecoder().decode(new Uint8Array(content));
}

/** The formats of level M for masks 0 to 7, from the table in the standard. */
const FORMATS = [
  '101010000010010',
  '101000100100101',
  '101111001111100',
  '101101101001011',
  '100010111111001',
  '100000011001110',
  '100111110010111',
  '100101010100000',
];

function isMasked(mask: number, x: number, y: number): boolean {
  const product = x * y;
  return (
    [
      (x + y) % 2,
      y % 2,
      x % 3,
      (x + y) % 3,
      (((x / 3) | 0) + ((y / 2) | 0)) & 1,
      (product % 2) + (product % 3),
      ((product % 2) + (product % 3)) % 2,
      (((x + y) % 2) + (product % 3)) % 2,
    ][mask] === 0
  );
}

it('matches the published examples of error correction and formats', () => {
  // "HELLO WORLD" in version 1, level M.
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  expect(errorCorrection(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  expect(FORMATS.map((_, mask) => formatBits(mask).toString(2))).toEqual(FORMATS);
});

it('makes codes that read back as the address of a game', () => {
  const urls = ['http://10.0.0.5', 'http://192.168.1.5:12345/', 'https://255.255.255.255:65535/'];
  for (const text of ['', 'Easel', ...urls, 'x'.repeat(MAX_QR_BYTES)]) {
    expect(read(qrCode(text))).toBe(text);
  }
  expect(() => qrCode('x'.repeat(MAX_QR_BYTES + 1))).toThrow('at most 42 bytes');
});

it('has the three corner squares and the lines between them', () => {
  const rows = qrCode('http://192.168.1.5:12345/').map((row) =>
    row.map((dark) => (dark ? '#' : '.')).join(''),
  );
  expect(rows).toHaveLength(25);
  const corner = [
    '#######.',
    '#.....#.',
    '#.###.#.',
    '#.###.#.',
    '#.###.#.',
    '#.....#.',
    '#######.',
  ];
  corner.forEach((line, y) => {
    expect(rows[y]!.startsWith(line)).toBe(true);
    expect(rows[y]!.endsWith([...line].reverse().join(''))).toBe(true);
    expect(rows[18 + y]!.startsWith(line)).toBe(true);
  });
  expect(rows[6]).toBe('#######.#.#.#.#.#.#######');
  expect(rows.slice(16, 21).map((row) => row.slice(16, 21))).toEqual([
    '#####',
    '#...#',
    '#.#.#',
    '#...#',
    '#####',
  ]);
});
