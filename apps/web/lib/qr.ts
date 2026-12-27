// Pure TypeScript QR Code encoder (byte mode, error correction level L,
// versions 1-20). Zero dependencies, zero external calls, strictly typed.
// Produces a boolean matrix consumed by the inline SVG QR component in
// CompareStrip (M037.1). Only ASCII/UTF-8 payload bytes are encoded.

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if ((x & 0x100) !== 0) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    EXP[i] = EXP[i - 255];
  }
}

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

// Error correction level L total codewords, EC codewords per block, block count.
const TOTAL_CODEWORDS = [
  0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655,
  733, 815, 901, 991, 1085,
] as const;
const EC_PER_BLOCK = [
  0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30,
  28, 28,
] as const;
const NUM_BLOCKS = [
  0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8,
] as const;

function rsGenerator(degree: number): Uint8Array {
  let gen = new Uint8Array([1]);
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(gen.length + 1);
    for (let j = 0; j < gen.length; j += 1) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], root);
    }
    gen = next;
    root = gfMul(root, 2);
  }
  return gen;
}

function rsRemainder(data: Uint8Array, gen: Uint8Array): Uint8Array {
  const degree = gen.length - 1;
  const res = new Uint8Array(degree);
  for (const byte of data) {
    const factor = byte ^ res[0];
    res.copyWithin(0, 1);
    res[degree - 1] = 0;
    for (let i = 0; i < degree; i += 1) {
      res[i] ^= gfMul(gen[i + 1], factor);
    }
  }
  return res;
}

function appendBits(target: number[], value: number, length: number): void {
  for (let i = length - 1; i >= 0; i -= 1) {
    target.push((value >>> i) & 1);
  }
}

function alignmentPositions(version: number): number[] {
  if (version === 1) {
    return [];
  }
  const count = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const positions = [6];
  for (let i = count - 1; i >= 1; i -= 1) {
    positions.splice(1, 0, positions[0] + step * i);
  }
  return positions;
}

function maskBit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function penalty(modules: readonly (readonly boolean[])[]): number {
  const size = modules.length;
  let score = 0;
  let dark = 0;
  for (let y = 0; y < size; y += 1) {
    let runColor = false;
    let runLen = 0;
    for (let x = 0; x < size; x += 1) {
      const cell = modules[y][x];
      if (cell) dark += 1;
      if (cell === runColor) {
        runLen += 1;
      } else {
        runColor = cell;
        runLen = 1;
      }
      if (runLen === 5) score += 3;
      else if (runLen > 5) score += 1;
      if (x + 1 < size && y + 1 < size) {
        const count =
          Number(cell) +
          Number(modules[y][x + 1]) +
          Number(modules[y + 1][x]) +
          Number(modules[y + 1][x + 1]);
        if (count === 0 || count === 4) score += 3;
      }
    }
  }
  for (let x = 0; x < size; x += 1) {
    let runColor = false;
    let runLen = 0;
    for (let y = 0; y < size; y += 1) {
      const cell = modules[y][x];
      if (cell === runColor) {
        runLen += 1;
      } else {
        runColor = cell;
        runLen = 1;
      }
      if (runLen === 5) score += 3;
      else if (runLen > 5) score += 1;
    }
  }
  const ratio = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(ratio - 50) / 5) * 10;
  return score;
}

/**
 * Encodes text into a QR matrix (array of rows). Returns null when the payload
 * exceeds version 20 byte-mode capacity.
 */
export function encodeQrMatrix(text: string): boolean[][] | null {
  const bytes = new TextEncoder().encode(text);
  let version = 0;
  for (let v = 1; v <= 20; v += 1) {
    const dataCodewords =
      TOTAL_CODEWORDS[v] - EC_PER_BLOCK[v] * NUM_BLOCKS[v];
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + bytes.length * 8 + 4;
    if (neededBits <= dataCodewords * 8) {
      version = v;
      break;
    }
  }
  if (version === 0) {
    return null;
  }

  const size = version * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );

  function setFunction(x: number, y: number, dark: boolean): void {
    modules[y][x] = dark;
    isFunction[y][x] = true;
  }

  function drawFinder(cx: number, cy: number): void {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || x >= size || y < 0 || y >= size) continue;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunction(x, y, dist !== 2 && dist !== 4);
      }
    }
  }

  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  const align = alignmentPositions(version);
  for (const cy of align) {
    for (const cx of align) {
      if (
        (cx <= 8 && cy <= 8) ||
        (cx >= size - 9 && cy <= 8) ||
        (cx <= 8 && cy >= size - 9)
      ) {
        continue;
      }
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFunction(cx + dx, cy + dy, dist !== 1);
        }
      }
    }
  }

  for (let i = 8; i < size - 8; i += 1) {
    if (!isFunction[6][i]) setFunction(i, 6, i % 2 === 0);
    if (!isFunction[i][6]) setFunction(6, i, i % 2 === 0);
  }

  // Reserve exactly the 31 format-info function modules (including dark module).
  for (let i = 0; i <= 8; i += 1) {
    if (i === 6) continue; // timing intersection
    setFunction(8, i, false);
    setFunction(i, 8, false);
  }
  for (let i = 0; i < 8; i += 1) {
    setFunction(size - 1 - i, 8, false);
  }
  for (let i = 0; i < 7; i += 1) {
    setFunction(8, size - 1 - i, false);
  }
  setFunction(8, size - 8, false);

  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i += 1) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    }
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i += 1) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      const dark = ((bits >>> i) & 1) === 1;
      setFunction(a, b, dark);
      setFunction(b, a, dark);
    }
  }

  const bits: number[] = [];
  appendBits(bits, 0b0100, 4);
  appendBits(bits, bytes.length, version <= 9 ? 8 : 16);
  for (const byte of bytes) appendBits(bits, byte, 8);
  const dataCodewords =
    TOTAL_CODEWORDS[version] -
    EC_PER_BLOCK[version] * NUM_BLOCKS[version];
  appendBits(bits, 0, Math.min(4, dataCodewords * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const dataBytes = new Uint8Array(dataCodewords);
  for (let i = 0; i < bits.length / 8; i += 1) {
    let value = 0;
    for (let j = 0; j < 8; j += 1) value = (value << 1) | bits[i * 8 + j];
    dataBytes[i] = value;
  }
  const pad = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < dataCodewords; i += 1, p += 1) {
    dataBytes[i] = pad[p % 2];
  }

  const numBlocks = NUM_BLOCKS[version];
  const ecLen = EC_PER_BLOCK[version];
  const shortLen = Math.floor(dataCodewords / numBlocks);
  const numLong = dataCodewords % numBlocks;
  const numShort = numBlocks - numLong;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  const gen = rsGenerator(ecLen);
  let offset = 0;
  for (let b = 0; b < numBlocks; b += 1) {
    const len = shortLen + (b < numShort ? 0 : 1);
    const block = dataBytes.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(block);
    ecBlocks.push(rsRemainder(block, gen));
  }
  const interleaved: number[] = [];
  const maxDataLen = shortLen + (numLong > 0 ? 1 : 0);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) interleaved.push(block[i]);
    }
  }
  for (let i = 0; i < ecLen; i += 1) {
    for (const block of ecBlocks) interleaved.push(block[i]);
  }

  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      const upward = ((right + 1) & 2) === 0;
      const y = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        if (!isFunction[y][x] && bitIndex < interleaved.length * 8) {
          const byte = interleaved[bitIndex >>> 3];
          modules[y][x] = ((byte >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex += 1;
        }
      }
    }
  }

  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = modules.map((row, y) =>
      row.map((cell, x) =>
        isFunction[y][x] ? cell : cell !== maskBit(mask, x, y),
      ),
    );
    const score = penalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
    }
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isFunction[y][x] && maskBit(bestMask, x, y)) {
        modules[y][x] = !modules[y][x];
      }
    }
  }

  const formatData = (1 << 3) | bestMask; // EC level L = 0b01
  let rem = formatData;
  for (let i = 0; i < 10; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  const formatBits = ((formatData << 10) | rem) ^ 0x5412;
  const bit = (i: number): boolean => ((formatBits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) setFunction(8, i, bit(i));
  setFunction(8, 7, bit(6));
  setFunction(8, 8, bit(7));
  setFunction(7, 8, bit(8));
  for (let i = 9; i < 15; i += 1) setFunction(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i += 1) setFunction(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i += 1) setFunction(8, size - 15 + i, bit(i));
  setFunction(8, size - 8, true);

  return modules;
}

/** Builds a single SVG path `d` string for all dark QR modules (1 unit each). */
export function qrSvgPath(text: string): { path: string; size: number } | null {
  const matrix = encodeQrMatrix(text);
  if (matrix === null) {
    return null;
  }
  const parts: string[] = [];
  for (let y = 0; y < matrix.length; y += 1) {
    for (let x = 0; x < matrix[y].length; x += 1) {
      if (matrix[y][x]) {
        parts.push(`M${x},${y}h1v1h-1z`);
      }
    }
  }
  return { path: parts.join(""), size: matrix.length };
}
