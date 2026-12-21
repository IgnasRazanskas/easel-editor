/**
 * Makes QR codes of short texts, such as the address of a game on the local network: bytes, error
 * correction level M, and versions 1 to 3. Those have one block of data, which keeps this small.
 */

/** Per version: codewords of data, codewords of error correction, center of the alignment square. */
const VERSIONS = [
  { data: 16, correction: 10, alignment: null },
  { data: 28, correction: 16, alignment: 18 },
  { data: 44, correction: 26, alignment: 22 },
] as const;

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The most bytes a text can have: those of the largest version, less its mode and length. */
export const MAX_QR_BYTES = VERSIONS.at(-1)!.data - 2;

/** The squares of a QR code, row by row and true for dark, without the margin it needs around it. */
export function qrCode(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const index = VERSIONS.findIndex(({ data }) => bytes.length <= data - 2);
  const version = VERSIONS[index];
  if (!version) throw new Error(`A QR code holds at most ${MAX_QR_BYTES} bytes here`);

  const data = dataCodewords(bytes, version.data);
  const codewords = [...data, ...errorCorrection(data, version.correction)];
  const candidates = MASKS.map((mask, i) =>
    draw(21 + index * 4, version.alignment, codewords, mask, i),
  );
  const penalties = candidates.map(penaltyOf);
  return candidates[penalties.indexOf(Math.min(...penalties))]!;
}

/** Mode (4 bits), length (8 bits), the bytes, an end mark (4 bits), then padding. */
function dataCodewords(bytes: Uint8Array, count: number): number[] {
  const nibbles = [4, bytes.length >> 4, bytes.length & 15];
  for (const byte of bytes) nibbles.push(byte >> 4, byte & 15);
  nibbles.push(0);
  const codewords: number[] = [];
  for (let i = 0; i < nibbles.length; i += 2) codewords.push(nibbles[i]! * 16 + nibbles[i + 1]!);
  for (let pad = 0xec; codewords.length < count; pad ^= 0xec ^ 0x11) codewords.push(pad);
  return codewords;
}

/** Multiplies in the field of 256 elements that QR codes use. */
function multiply(a: number, b: number): number {
  let product = 0;
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >> 7) * 0x11d);
    if ((b >> bit) & 1) product ^= a;
  }
  return product;
}

/** Reed-Solomon: what is left after dividing the data by (x - 2^0)(x - 2^1)… */
export function errorCorrection(data: readonly number[], count: number): number[] {
  // Without its first coefficient, which is always 1.
  let divisor: number[] = [];
  let root = 1;
  for (let i = 0; i < count; i++) {
    const factors = [1, ...divisor];
    divisor = factors.map((value, j) => multiply(value, root) ^ (factors[j + 1] ?? 0));
    root = multiply(root, 2);
  }
  let rest = new Array<number>(count).fill(0);
  for (const value of data) {
    const factor = value ^ rest[0]!;
    rest = divisor.map((part, i) => (rest[i + 1] ?? 0) ^ multiply(part, factor));
  }
  return rest;
}

/** The 15 bits that tell a reader the level of error correction (0 for M) and the mask. */
export function formatBits(mask: number): number {
  let rest = mask;
  for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
  return ((mask << 10) | rest) ^ 0x5412;
}

function draw(
  size: number,
  alignment: number | null,
  codewords: readonly number[],
  mask: (x: number, y: number) => boolean,
  maskIndex: number,
): boolean[][] {
  // Squares that hold no data are set first, the data goes in those that are still undefined.
  const rows = Array.from({ length: size }, () =>
    new Array<boolean | undefined>(size).fill(undefined),
  );
  const set = (x: number, y: number, dark: boolean): void => {
    if (x >= 0 && y >= 0 && x < size && y < size) rows[y]![x] = dark;
  };

  for (let i = 0; i < size; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  /** Draws square rings around a center, light where `isLight` says so. */
  const rings = (cx: number, cy: number, radius: number, isLight: (ring: number) => boolean) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        set(cx + dx, cy + dy, !isLight(Math.max(Math.abs(dx), Math.abs(dy))));
      }
    }
  };
  for (const [x, y] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    rings(x, y, 4, (ring) => ring === 2 || ring === 4);
  }
  if (alignment !== null) rings(alignment, alignment, 2, (ring) => ring === 1);

  // The format is there twice: around the top left corner, and split over the other two.
  const format = formatBits(maskIndex);
  for (let i = 0; i < 15; i++) {
    const dark = ((format >> i) & 1) === 1;
    if (i < 8) {
      set(8, i < 6 ? i : i + 1, dark);
      set(size - 1 - i, 8, dark);
    } else {
      set(i === 8 ? 7 : 14 - i, 8, dark);
      set(8, size - 15 + i, dark);
    }
  }
  set(8, size - 8, true);

  // Two columns at a time from the right, up and down in turns, around the timing column.
  let bit = 0;
  let isUp = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < size; i++) {
      const y = isUp ? size - 1 - i : i;
      for (const x of [right, right - 1]) {
        if (rows[y]![x] !== undefined) continue;
        const dark = (((codewords[bit >> 3] ?? 0) >> (7 - (bit & 7))) & 1) === 1;
        rows[y]![x] = dark !== mask(x, y);
        bit++;
      }
    }
    isUp = !isUp;
  }
  return rows as boolean[][];
}

/** How hard a code is to read by the rules of the standard. The mask with the lowest is used. */
function penaltyOf(rows: boolean[][]): number {
  const size = rows.length;
  const columns = rows.map((_, x) => rows.map((row) => row[x]!));
  let penalty = 0;
  for (const line of [...rows, ...columns]) {
    const text = line.map(Number).join('');
    for (const [run] of text.matchAll(/0{5,}|1{5,}/g)) penalty += run.length - 2;
    // Looks like a corner square. They can overlap.
    penalty += 40 * [...text.matchAll(/(?=10111010000|00001011101)/g)].length;
  }
  for (let y = 1; y < size; y++) {
    for (let x = 1; x < size; x++) {
      const dark = rows[y]![x];
      if (dark === rows[y - 1]![x] && dark === rows[y]![x - 1] && dark === rows[y - 1]![x - 1])
        penalty += 3;
    }
  }
  const share = rows.flat().filter(Boolean).length / size ** 2;
  return penalty + 10 * Math.floor(Math.abs(share - 0.5) * 20);
}
