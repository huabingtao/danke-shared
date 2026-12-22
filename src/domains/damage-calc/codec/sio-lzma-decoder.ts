/**
 * 纯 TypeScript 零依赖 SIO `json-url("lzma")` 解码器
 * 完整兼容微信小程序 / Web / Node（不依赖 Buffer / Web Worker / WASM）：
 * 1. decodeSafe64: URL-safe Base64 ('-'->'+', '_'->'/', 自动补 '=')
 * 2. decompressLzma1: 标准 LZMA1 范围解码器（13 字节头：props + dictSize + outSize）
 * 3. decodeMsgpackString: 解析 json-url("lzma") pack=true 写入的 MessagePack 字符串
 */

const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < chars.length; i++) {
    table[chars.charCodeAt(i)] = i;
  }
  return table;
})();

export function decodeSafe64(input: string): Uint8Array {
  const cleaned = input.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!cleaned) throw new Error('空配置串');
  const padLen = (4 - (cleaned.length % 4)) % 4;
  const padded = cleaned + '='.repeat(padLen);
  const eqCount = padded.endsWith('==') ? 2 : padded.endsWith('=') ? 1 : 0;
  const outLen = (padded.length / 4) * 3 - eqCount;
  const out = new Uint8Array(outLen);

  let outPos = 0;
  for (let i = 0; i < padded.length; i += 4) {
    const c0 = padded.charCodeAt(i);
    const c1 = padded.charCodeAt(i + 1);
    const c2 = padded.charCodeAt(i + 2);
    const c3 = padded.charCodeAt(i + 3);
    const v0 = c0 < 128 ? BASE64_LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1] : -1;
    const v2 = c2 === 61 ? 0 : c2 < 128 ? BASE64_LOOKUP[c2] : -1;
    const v3 = c3 === 61 ? 0 : c3 < 128 ? BASE64_LOOKUP[c3] : -1;
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
      throw new Error('配置串包含无效的 Base64 字符');
    }
    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (outPos < outLen) out[outPos++] = (triple >>> 16) & 0xff;
    if (outPos < outLen) out[outPos++] = (triple >>> 8) & 0xff;
    if (outPos < outLen) out[outPos++] = triple & 0xff;
  }
  return out;
}

// ==================== 标准 LZMA1 范围解码器 ====================

const K_NUM_POS_BITS_MAX = 4;
const K_NUM_STATES = 12;
const K_NUM_LEN_TO_POS_STATES = 4;
const K_NUM_ALIGN_BITS = 4;
const K_START_POS_MODEL_INDEX = 4;
const K_END_POS_MODEL_INDEX = 14;
const K_NUM_FULL_DISTANCES = 1 << (K_END_POS_MODEL_INDEX >>> 1); // 128
const K_MATCH_MIN_LEN = 2;

class RangeDecoder {
  private pos = 0;
  private range = 0xffffffff;
  private code = 0;

  constructor(private readonly data: Uint8Array, startOffset: number) {
    this.pos = startOffset;
    for (let i = 0; i < 5; i++) {
      this.code = ((this.code << 8) | this.readByte()) >>> 0;
    }
  }

  private readByte(): number {
    return this.pos < this.data.length ? this.data[this.pos++] : 0;
  }

  private normalize(): void {
    if ((this.range >>> 0) < 0x01000000) {
      this.range = (this.range << 8) >>> 0;
      this.code = ((this.code << 8) | this.readByte()) >>> 0;
    }
  }

  decodeDirectBits(numBits: number): number {
    let result = 0;
    for (let i = numBits; i > 0; i--) {
      this.range >>>= 1;
      const t = (this.code >>> 0) >= (this.range >>> 0) ? 1 : 0;
      if (t) {
        this.code = (this.code - this.range) >>> 0;
      }
      result = ((result << 1) | t) >>> 0;
      this.normalize();
    }
    return result;
  }

  decodeBit(probs: Uint16Array, index: number): number {
    const prob = probs[index];
    const bound = ((this.range >>> 11) * prob) >>> 0;
    if ((this.code >>> 0) < bound) {
      this.range = bound;
      probs[index] = prob + ((2048 - prob) >>> 5);
      this.normalize();
      return 0;
    }
    this.range = (this.range - bound) >>> 0;
    this.code = (this.code - bound) >>> 0;
    probs[index] = prob - (prob >>> 5);
    this.normalize();
    return 1;
  }

  decodeBitTree(probs: Uint16Array, offset: number, numBits: number): number {
    let m = 1;
    for (let i = 0; i < numBits; i++) {
      m = (m << 1) | this.decodeBit(probs, offset + m);
    }
    return m - (1 << numBits);
  }

  decodeReverseBitTree(probs: Uint16Array, offset: number, numBits: number): number {
    let m = 1;
    let symbol = 0;
    for (let i = 0; i < numBits; i++) {
      const bit = this.decodeBit(probs, offset + m);
      m = (m << 1) | bit;
      symbol |= bit << i;
    }
    return symbol;
  }
}

class LenDecoder {
  private readonly choice = new Uint16Array(2);
  private readonly lowCoder: Uint16Array[] = [];
  private readonly midCoder: Uint16Array[] = [];
  private readonly highCoder = new Uint16Array(1 << 8);

  constructor() {
    this.choice.fill(1024);
    this.highCoder.fill(1024);
    for (let i = 0; i < 1 << K_NUM_POS_BITS_MAX; i++) {
      const lo = new Uint16Array(1 << 3);
      lo.fill(1024);
      this.lowCoder.push(lo);
      const mid = new Uint16Array(1 << 3);
      mid.fill(1024);
      this.midCoder.push(mid);
    }
  }

  decode(rc: RangeDecoder, posState: number): number {
    if (rc.decodeBit(this.choice, 0) === 0) {
      return rc.decodeBitTree(this.lowCoder[posState], 0, 3);
    }
    if (rc.decodeBit(this.choice, 1) === 0) {
      return 8 + rc.decodeBitTree(this.midCoder[posState], 0, 3);
    }
    return 16 + rc.decodeBitTree(this.highCoder, 0, 8);
  }
}

export function decompressLzma1(input: Uint8Array, maxOutBytes = 4 * 1024 * 1024): Uint8Array {
  if (input.length < 13) {
    throw new Error('LZMA 数据头不完整');
  }
  let props = input[0];
  if (props >= 9 * 5 * 5) {
    throw new Error('无效的 LZMA 参数头');
  }
  const lc = props % 9;
  props = Math.floor(props / 9);
  const lp = props % 5;
  const pb = Math.floor(props / 5);

  const dictSizeRaw =
    (input[1] | (input[2] << 8) | (input[3] << 16) | (input[4] << 24)) >>> 0;
  const dictSize = Math.max(dictSizeRaw, 1 << 12);

  // 读取 64-bit 小端解压长度（全 0xFF 表示未知流式长度）
  const outLo = (input[5] | (input[6] << 8) | (input[7] << 16) | (input[8] << 24)) >>> 0;
  const outHi = (input[9] | (input[10] << 8) | (input[11] << 16) | (input[12] << 24)) >>> 0;
  const unknownSize = outLo === 0xffffffff && outHi === 0xffffffff;
  const expectedOutSize = unknownSize ? -1 : outHi * 0x100000000 + outLo;
  if (!unknownSize && (expectedOutSize < 0 || expectedOutSize > maxOutBytes)) {
    throw new Error('LZMA 解压尺寸超出安全上限');
  }

  const rc = new RangeDecoder(input, 13);
  const posMask = (1 << pb) - 1;
  const lpMask = (1 << lp) - 1;

  const isMatch = new Uint16Array(K_NUM_STATES << K_NUM_POS_BITS_MAX).fill(1024);
  const isRep = new Uint16Array(K_NUM_STATES).fill(1024);
  const isRepG0 = new Uint16Array(K_NUM_STATES).fill(1024);
  const isRepG1 = new Uint16Array(K_NUM_STATES).fill(1024);
  const isRepG2 = new Uint16Array(K_NUM_STATES).fill(1024);
  const isRep0Long = new Uint16Array(K_NUM_STATES << K_NUM_POS_BITS_MAX).fill(1024);

  const posSlotDecoders: Uint16Array[] = [];
  for (let i = 0; i < K_NUM_LEN_TO_POS_STATES; i++) {
    posSlotDecoders.push(new Uint16Array(1 << 6).fill(1024));
  }
  const posDecoders = new Uint16Array(1 + K_NUM_FULL_DISTANCES - K_END_POS_MODEL_INDEX).fill(1024);
  const alignDecoder = new Uint16Array(1 << K_NUM_ALIGN_BITS).fill(1024);

  const lenDecoder = new LenDecoder();
  const repLenDecoder = new LenDecoder();
  const litProbs = new Uint16Array(0x300 << (lc + lp)).fill(1024);

  let outBuf = new Uint8Array(unknownSize ? 4096 : expectedOutSize);
  let outPos = 0;

  const ensureCap = (need: number) => {
    if (outPos + need > maxOutBytes) {
      throw new Error('LZMA 解压数据过大');
    }
    if (outPos + need <= outBuf.length) return;
    let nextLen = outBuf.length * 2;
    while (nextLen < outPos + need) nextLen *= 2;
    const grown = new Uint8Array(Math.min(nextLen, maxOutBytes));
    grown.set(outBuf);
    outBuf = grown;
  };

  let state = 0;
  let rep0 = 0;
  let rep1 = 0;
  let rep2 = 0;
  let rep3 = 0;

  const updateStateLit = (s: number) => (s < 4 ? 0 : s < 10 ? s - 3 : s - 6);
  const updateStateMatch = (s: number) => (s < 7 ? 7 : 10);
  const updateStateRep = (s: number) => (s < 7 ? 8 : 11);
  const updateStateShortRep = (s: number) => (s < 7 ? 9 : 11);

  while (unknownSize || outPos < expectedOutSize) {
    const posState = outPos & posMask;
    if (rc.decodeBit(isMatch, (state << K_NUM_POS_BITS_MAX) + posState) === 0) {
      // Literal
      const prevByte = outPos > 0 ? outBuf[outPos - 1] : 0;
      const litState = ((outPos & lpMask) << lc) + (prevByte >>> (8 - lc));
      const baseOff = litState * 0x300;
      let symbol = 1;
      if (state >= 7) {
        let matchByte = outPos > rep0 ? outBuf[outPos - rep0 - 1] : 0;
        do {
          const matchBit = (matchByte >>> 7) & 1;
          matchByte = (matchByte << 1) & 0xff;
          const bit = rc.decodeBit(litProbs, baseOff + ((1 + matchBit) << 8) + symbol);
          symbol = (symbol << 1) | bit;
          if (matchBit !== bit) {
            while (symbol < 0x100) {
              symbol = (symbol << 1) | rc.decodeBit(litProbs, baseOff + symbol);
            }
            break;
          }
        } while (symbol < 0x100);
      } else {
        while (symbol < 0x100) {
          symbol = (symbol << 1) | rc.decodeBit(litProbs, baseOff + symbol);
        }
      }
      ensureCap(1);
      outBuf[outPos++] = symbol & 0xff;
      state = updateStateLit(state);
    } else {
      let len = 0;
      if (rc.decodeBit(isRep, state) === 1) {
        if (rc.decodeBit(isRepG0, state) === 0) {
          if (rc.decodeBit(isRep0Long, (state << K_NUM_POS_BITS_MAX) + posState) === 0) {
            state = updateStateShortRep(state);
            len = 1;
          }
        } else {
          let dist: number;
          if (rc.decodeBit(isRepG1, state) === 0) {
            dist = rep1;
          } else {
            if (rc.decodeBit(isRepG2, state) === 0) {
              dist = rep2;
            } else {
              dist = rep3;
              rep3 = rep2;
            }
            rep2 = rep1;
          }
          rep1 = rep0;
          rep0 = dist;
        }
        if (len === 0) {
          len = repLenDecoder.decode(rc, posState) + K_MATCH_MIN_LEN;
          state = updateStateRep(state);
        }
      } else {
        rep3 = rep2;
        rep2 = rep1;
        rep1 = rep0;
        len = K_MATCH_MIN_LEN + lenDecoder.decode(rc, posState);
        state = updateStateMatch(state);
        const lenToPosState = Math.min(len - K_MATCH_MIN_LEN, K_NUM_LEN_TO_POS_STATES - 1);
        const posSlot = rc.decodeBitTree(posSlotDecoders[lenToPosState], 0, 6);
        if (posSlot >= K_START_POS_MODEL_INDEX) {
          const numDirectBits = (posSlot >>> 1) - 1;
          rep0 = ((2 | (posSlot & 1)) << numDirectBits) >>> 0;
          if (posSlot < K_END_POS_MODEL_INDEX) {
            rep0 = (rep0 + rc.decodeReverseBitTree(posDecoders, rep0 - posSlot, numDirectBits)) >>> 0;
          } else {
            rep0 =
              (rep0 + ((rc.decodeDirectBits(numDirectBits - K_NUM_ALIGN_BITS) << K_NUM_ALIGN_BITS) >>> 0)) >>>
              0;
            rep0 = (rep0 + rc.decodeReverseBitTree(alignDecoder, 0, K_NUM_ALIGN_BITS)) >>> 0;
          }
        } else {
          rep0 = posSlot;
        }
        if (rep0 === 0xffffffff) {
          // End-of-stream marker
          break;
        }
      }

      if (rep0 >= outPos || rep0 >= dictSize) {
        throw new Error('LZMA 数据流损坏（非法回溯距离）');
      }
      ensureCap(len);
      for (let i = 0; i < len; i++) {
        outBuf[outPos] = outBuf[outPos - rep0 - 1];
        outPos++;
      }
    }
  }

  return outPos === outBuf.length ? outBuf : outBuf.subarray(0, outPos);
}

// ==================== UTF-8 + MessagePack String 解码 ====================

export function decodeUtf8(bytes: Uint8Array, start = 0, end = bytes.length): string {
  const parts: string[] = [];
  let chunk: number[] = [];
  let i = start;
  while (i < end) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      chunk.push(b0);
    } else if ((b0 & 0xe0) === 0xc0 && i < end) {
      const b1 = bytes[i++];
      chunk.push(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < end) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      chunk.push(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < end) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      const u = cp - 0x10000;
      chunk.push(0xd800 | (u >> 10), 0xdc00 | (u & 0x3ff));
    }
    if (chunk.length >= 8192) {
      parts.push(String.fromCharCode(...chunk));
      chunk = [];
    }
  }
  if (chunk.length > 0) parts.push(String.fromCharCode(...chunk));
  return parts.join('');
}

export function decodeMsgpackString(bytes: Uint8Array): string {
  if (bytes.length === 0) throw new Error('空解压数据');
  const first = bytes[0];
  // fixstr: 101xxxxx (0xa0..0xbf)
  if ((first & 0xe0) === 0xa0) {
    const len = first & 0x1f;
    return decodeUtf8(bytes, 1, Math.min(bytes.length, 1 + len));
  }
  // str 8 (0xd9)
  if (first === 0xd9 && bytes.length >= 2) {
    const len = bytes[1];
    return decodeUtf8(bytes, 2, Math.min(bytes.length, 2 + len));
  }
  // str 16 (0xda)
  if (first === 0xda && bytes.length >= 3) {
    const len = (bytes[1] << 8) | bytes[2];
    return decodeUtf8(bytes, 3, Math.min(bytes.length, 3 + len));
  }
  // str 32 (0xdb)
  if (first === 0xdb && bytes.length >= 5) {
    const len = ((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0;
    return decodeUtf8(bytes, 5, Math.min(bytes.length, 5 + len));
  }
  // 回退：若并非 msgpack 封装，直接按 UTF-8 JSON 字符串解析
  return decodeUtf8(bytes);
}

/**
 * 解码 SIO `json-url("lzma")` 导出的配置串，还原为 JSON 字符串
 */
export function decodeSioJsonUrlLzma(encoded: string): string {
  const compressed = decodeSafe64(encoded);
  const rawBytes = decompressLzma1(compressed);
  return decodeMsgpackString(rawBytes);
}

// ==================== 纯 TS 零依赖 SIO `json-url("lzma")` 编码器 ====================

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function encodeSafe64(bytes: Uint8Array): string {
  const out: string[] = [];
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out.push(
      BASE64_CHARS[(triple >>> 18) & 63],
      BASE64_CHARS[(triple >>> 12) & 63],
    );
    if (has1) out.push(BASE64_CHARS[(triple >>> 6) & 63]);
    if (has2) out.push(BASE64_CHARS[triple & 63]);
  }
  return out.join('');
}

export function encodeUtf8(str: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
      const lo = str.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
        i++;
      }
    }
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(out);
}

export function encodeMsgpackString(utf8: Uint8Array): Uint8Array {
  const n = utf8.length;
  let head: number[];
  if (n < 32) {
    head = [0xa0 | n];
  } else if (n < 256) {
    head = [0xd9, n];
  } else if (n < 65536) {
    head = [0xda, (n >>> 8) & 0xff, n & 0xff];
  } else {
    head = [0xdb, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  }
  const out = new Uint8Array(head.length + n);
  out.set(head, 0);
  out.set(utf8, head.length);
  return out;
}

class RangeEncoder {
  private lowLo = 0;
  private lowHi = 0;
  private range = 0xffffffff;
  private cacheSize = 1;
  private cache = 0;
  readonly out: number[] = [];

  private addLow(v: number): void {
    const sum = this.lowLo + (v >>> 0);
    if (sum >= 0x100000000) {
      this.lowHi += 1;
      this.lowLo = (sum - 0x100000000) >>> 0;
    } else {
      this.lowLo = sum >>> 0;
    }
  }

  private shiftLow(): void {
    if (this.lowLo < 0xff000000 || this.lowHi !== 0) {
      let temp = this.cache;
      const carry = this.lowHi & 0xff;
      do {
        this.out.push((temp + carry) & 0xff);
        temp = 0xff;
      } while (--this.cacheSize !== 0);
      this.cache = (this.lowLo >>> 24) & 0xff;
    }
    this.cacheSize++;
    this.lowLo = ((this.lowLo & 0x00ffffff) << 8) >>> 0;
    this.lowHi = 0;
  }

  private normalize(): void {
    if ((this.range >>> 0) < 0x01000000) {
      this.range = (this.range << 8) >>> 0;
      this.shiftLow();
    }
  }

  encodeBit(probs: Uint16Array, index: number, bit: number): void {
    const prob = probs[index];
    const bound = ((this.range >>> 11) * prob) >>> 0;
    if (bit === 0) {
      this.range = bound;
      probs[index] = prob + ((2048 - prob) >>> 5);
    } else {
      this.addLow(bound);
      this.range = (this.range - bound) >>> 0;
      probs[index] = prob - (prob >>> 5);
    }
    this.normalize();
  }

  encodeDirectBits(val: number, numBits: number): void {
    for (let i = numBits - 1; i >= 0; i--) {
      this.range >>>= 1;
      if (((val >>> i) & 1) === 1) {
        this.addLow(this.range);
      }
      this.normalize();
    }
  }

  encodeBitTree(probs: Uint16Array, offset: number, numBits: number, symbol: number): void {
    let m = 1;
    for (let i = numBits - 1; i >= 0; i--) {
      const bit = (symbol >>> i) & 1;
      this.encodeBit(probs, offset + m, bit);
      m = (m << 1) | bit;
    }
  }

  encodeReverseBitTree(probs: Uint16Array, offset: number, numBits: number, symbol: number): void {
    let m = 1;
    let s = symbol;
    for (let i = 0; i < numBits; i++) {
      const bit = s & 1;
      this.encodeBit(probs, offset + m, bit);
      m = (m << 1) | bit;
      s >>>= 1;
    }
  }

  flush(): void {
    for (let i = 0; i < 5; i++) {
      this.shiftLow();
    }
  }
}

class LenEncoder {
  private readonly choice = new Uint16Array(2).fill(1024);
  private readonly lowCoder: Uint16Array[] = [];
  private readonly midCoder: Uint16Array[] = [];
  private readonly highCoder = new Uint16Array(1 << 8).fill(1024);

  constructor() {
    for (let i = 0; i < 1 << K_NUM_POS_BITS_MAX; i++) {
      this.lowCoder.push(new Uint16Array(1 << 3).fill(1024));
      this.midCoder.push(new Uint16Array(1 << 3).fill(1024));
    }
  }

  encode(rc: RangeEncoder, symbol: number, posState: number): void {
    if (symbol < 8) {
      rc.encodeBit(this.choice, 0, 0);
      rc.encodeBitTree(this.lowCoder[posState], 0, 3, symbol);
    } else if (symbol < 16) {
      rc.encodeBit(this.choice, 0, 1);
      rc.encodeBit(this.choice, 1, 0);
      rc.encodeBitTree(this.midCoder[posState], 0, 3, symbol - 8);
    } else {
      rc.encodeBit(this.choice, 0, 1);
      rc.encodeBit(this.choice, 1, 1);
      rc.encodeBitTree(this.highCoder, 0, 8, symbol - 16);
    }
  }
}

function getPosSlot(dist: number): number {
  if (dist < 4) return dist;
  const bit = 31 - Math.clz32(dist);
  return (bit << 1) + ((dist >>> (bit - 1)) & 1);
}

/**
 * 纯 TypeScript 零依赖标准 LZMA1 编码器（lc=3, lp=0, pb=2, dictSize=65536）
 * 输出标准 13 字节头 + 范围编码比特流，100% 兼容 decompressLzma1 / Python lzma / SIO 工具
 */
export function compressLzma1(input: Uint8Array): Uint8Array {
  const lc = 3;
  const lp = 0;
  const pb = 2;
  const dictSize = 65536;
  const posMask = (1 << pb) - 1;
  const lpMask = (1 << lp) - 1;

  const isMatch = new Uint16Array(K_NUM_STATES << K_NUM_POS_BITS_MAX).fill(1024);
  const isRep = new Uint16Array(K_NUM_STATES).fill(1024);
  const isRepG0 = new Uint16Array(K_NUM_STATES).fill(1024);
  const isRepG1 = new Uint16Array(K_NUM_STATES).fill(1024);
  const isRepG2 = new Uint16Array(K_NUM_STATES).fill(1024);
  const isRep0Long = new Uint16Array(K_NUM_STATES << K_NUM_POS_BITS_MAX).fill(1024);

  const posSlotEncoders: Uint16Array[] = [];
  for (let i = 0; i < K_NUM_LEN_TO_POS_STATES; i++) {
    posSlotEncoders.push(new Uint16Array(1 << 6).fill(1024));
  }
  const posEncoders = new Uint16Array(1 + K_NUM_FULL_DISTANCES - K_END_POS_MODEL_INDEX).fill(1024);
  const alignEncoder = new Uint16Array(1 << K_NUM_ALIGN_BITS).fill(1024);
  const lenEncoder = new LenEncoder();
  const repLenEncoder = new LenEncoder();
  const litProbs = new Uint16Array(0x300 << (lc + lp)).fill(1024);

  const rc = new RangeEncoder();
  const n = input.length;

  // 3-byte hash chain for fast LZ77 matching
  const HASH_BITS = 14;
  const HASH_MASK = (1 << HASH_BITS) - 1;
  const head = new Int32Array(1 << HASH_BITS).fill(-1);
  const prev = new Int32Array(n).fill(-1);

  const hash3 = (p: number) =>
    (((input[p] << 10) ^ (input[p + 1] << 5) ^ input[p + 2]) * 2654435761 >>> (32 - HASH_BITS)) & HASH_MASK;

  const insertPos = (p: number) => {
    if (p + 2 >= n) return;
    const h = hash3(p);
    prev[p] = head[h];
    head[h] = p;
  };

  let state = 0;
  const reps = [0, 0, 0, 0];

  const updateStateLit = (s: number) => (s < 4 ? 0 : s < 10 ? s - 3 : s - 6);
  const updateStateMatch = (s: number) => (s < 7 ? 7 : 10);
  const updateStateRep = (s: number) => (s < 7 ? 8 : 11);
  const updateStateShortRep = (s: number) => (s < 7 ? 9 : 11);

  const MAX_MATCH = 273;
  const MAX_CHAIN = 48;

  let pos = 0;
  while (pos < n) {
    const posState = pos & posMask;
    const maxLen = Math.min(MAX_MATCH, n - pos);

    // 1. Check rep0..rep3 matches
    let bestRepIdx = -1;
    let bestRepLen = 0;
    if (pos > 0) {
      for (let r = 0; r < 4; r++) {
        const d = reps[r];
        if (d >= pos) continue;
        const src = pos - d - 1;
        let l = 0;
        while (l < maxLen && input[src + l] === input[pos + l]) l++;
        if (l > bestRepLen) {
          bestRepLen = l;
          bestRepIdx = r;
        }
      }
    }

    // 2. Check hash chain normal match (len >= 3)
    let bestLen = 0;
    let bestDist = 0;
    if (pos + 2 < n) {
      const h = hash3(pos);
      let cand = head[h];
      let steps = 0;
      while (cand >= 0 && pos - cand <= dictSize && steps < MAX_CHAIN) {
        if (
          input[cand] === input[pos] &&
          input[cand + 1] === input[pos + 1] &&
          input[cand + 2] === input[pos + 2]
        ) {
          let l = 3;
          while (l < maxLen && input[cand + l] === input[pos + l]) l++;
          if (l > bestLen) {
            bestLen = l;
            bestDist = pos - cand - 1;
            if (l === maxLen) break;
          }
        }
        cand = prev[cand];
        steps++;
      }
    }

    // Decide between rep match, normal match, short rep0, or literal
    if (bestRepLen >= 2 && bestRepLen >= bestLen - 1) {
      rc.encodeBit(isMatch, (state << K_NUM_POS_BITS_MAX) + posState, 1);
      rc.encodeBit(isRep, state, 1);
      if (bestRepIdx === 0) {
        rc.encodeBit(isRepG0, state, 0);
        rc.encodeBit(isRep0Long, (state << K_NUM_POS_BITS_MAX) + posState, 1);
      } else {
        rc.encodeBit(isRepG0, state, 1);
        const dist = reps[bestRepIdx];
        if (bestRepIdx === 1) {
          rc.encodeBit(isRepG1, state, 0);
        } else {
          rc.encodeBit(isRepG1, state, 1);
          if (bestRepIdx === 2) {
            rc.encodeBit(isRepG2, state, 0);
          } else {
            rc.encodeBit(isRepG2, state, 1);
            reps[3] = reps[2];
          }
          reps[2] = reps[1];
        }
        reps[1] = reps[0];
        reps[0] = dist;
      }
      repLenEncoder.encode(rc, bestRepLen - K_MATCH_MIN_LEN, posState);
      state = updateStateRep(state);
      for (let i = 0; i < bestRepLen; i++) insertPos(pos + i);
      pos += bestRepLen;
    } else if (bestLen >= 3) {
      rc.encodeBit(isMatch, (state << K_NUM_POS_BITS_MAX) + posState, 1);
      rc.encodeBit(isRep, state, 0);
      reps[3] = reps[2];
      reps[2] = reps[1];
      reps[1] = reps[0];
      reps[0] = bestDist;
      lenEncoder.encode(rc, bestLen - K_MATCH_MIN_LEN, posState);
      state = updateStateMatch(state);
      const lenToPosState = Math.min(bestLen - K_MATCH_MIN_LEN, K_NUM_LEN_TO_POS_STATES - 1);
      const posSlot = getPosSlot(bestDist);
      rc.encodeBitTree(posSlotEncoders[lenToPosState], 0, 6, posSlot);
      if (posSlot >= K_START_POS_MODEL_INDEX) {
        const numDirectBits = (posSlot >>> 1) - 1;
        const baseDist = ((2 | (posSlot & 1)) << numDirectBits) >>> 0;
        const rem = bestDist - baseDist;
        if (posSlot < K_END_POS_MODEL_INDEX) {
          rc.encodeReverseBitTree(posEncoders, baseDist - posSlot, numDirectBits, rem);
        } else {
          rc.encodeDirectBits(rem >>> K_NUM_ALIGN_BITS, numDirectBits - K_NUM_ALIGN_BITS);
          rc.encodeReverseBitTree(alignEncoder, 0, K_NUM_ALIGN_BITS, rem & ((1 << K_NUM_ALIGN_BITS) - 1));
        }
      }
      for (let i = 0; i < bestLen; i++) insertPos(pos + i);
      pos += bestLen;
    } else if (bestRepIdx === 0 && bestRepLen === 1) {
      // Short rep0 (1 byte)
      rc.encodeBit(isMatch, (state << K_NUM_POS_BITS_MAX) + posState, 1);
      rc.encodeBit(isRep, state, 1);
      rc.encodeBit(isRepG0, state, 0);
      rc.encodeBit(isRep0Long, (state << K_NUM_POS_BITS_MAX) + posState, 0);
      state = updateStateShortRep(state);
      insertPos(pos);
      pos += 1;
    } else {
      // Literal
      rc.encodeBit(isMatch, (state << K_NUM_POS_BITS_MAX) + posState, 0);
      const curByte = input[pos];
      const prevByte = pos > 0 ? input[pos - 1] : 0;
      const litState = ((pos & lpMask) << lc) + (prevByte >>> (8 - lc));
      const baseOff = litState * 0x300;
      let symbol = 1;
      if (state >= 7) {
        let matchByte = pos > reps[0] ? input[pos - reps[0] - 1] : 0;
        let same = true;
        for (let i = 7; i >= 0; i--) {
          const bit = (curByte >>> i) & 1;
          if (same) {
            const matchBit = (matchByte >>> 7) & 1;
            matchByte = (matchByte << 1) & 0xff;
            rc.encodeBit(litProbs, baseOff + ((1 + matchBit) << 8) + symbol, bit);
            if (matchBit !== bit) same = false;
          } else {
            rc.encodeBit(litProbs, baseOff + symbol, bit);
          }
          symbol = (symbol << 1) | bit;
        }
      } else {
        for (let i = 7; i >= 0; i--) {
          const bit = (curByte >>> i) & 1;
          rc.encodeBit(litProbs, baseOff + symbol, bit);
          symbol = (symbol << 1) | bit;
        }
      }
      state = updateStateLit(state);
      insertPos(pos);
      pos += 1;
    }
  }

  rc.flush();

  const result = new Uint8Array(13 + rc.out.length);
  result[0] = (pb * 5 + lp) * 9 + lc; // 0x5d
  result[1] = dictSize & 0xff;
  result[2] = (dictSize >>> 8) & 0xff;
  result[3] = (dictSize >>> 16) & 0xff;
  result[4] = (dictSize >>> 24) & 0xff;
  // 64-bit little-endian uncompressed size
  const lo = n >>> 0;
  const hi = Math.floor(n / 0x100000000) >>> 0;
  result[5] = lo & 0xff;
  result[6] = (lo >>> 8) & 0xff;
  result[7] = (lo >>> 16) & 0xff;
  result[8] = (lo >>> 24) & 0xff;
  result[9] = hi & 0xff;
  result[10] = (hi >>> 8) & 0xff;
  result[11] = (hi >>> 16) & 0xff;
  result[12] = (hi >>> 24) & 0xff;
  result.set(rc.out, 13);
  return result;
}

/**
 * 编码为 SIO `json-url("lzma")` 配置串（MessagePack + LZMA1 + URL-safe Base64）
 */
export function encodeSioJsonUrlLzma(jsonText: string): string {
  const utf8 = encodeUtf8(jsonText);
  const msgpack = encodeMsgpackString(utf8);
  const compressed = compressLzma1(msgpack);
  return encodeSafe64(compressed);
}
