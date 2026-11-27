import { CORE_DIGIT_TEMPLATES } from '../../cores/coreDigitTemplates';
import { matchGameDigit, normalizeMask } from './glyph';
import type { GridDetection, Pixels } from './pixels';
import { extractRoomNumberCrop } from './sioFusion';

interface Glyph {
  x: number;
  lastX: number;
  top: number;
  bottom: number;
}

function segmentColumns(crop: Pixels): Glyph[] {
  const glyphs: Glyph[] = [];
  let current: Glyph | undefined;
  for (let x = 0; x < crop.width; x++) {
    let top = crop.height;
    let bottom = -1;
    for (let y = 0; y < crop.height; y++) {
      if (crop.data[(y * crop.width + x) * 4] === 0) {
        top = Math.min(top, y);
        bottom = y;
      }
    }
    if (bottom < 0) {
      current = undefined;
    } else if (current) {
      current.lastX = x;
      current.top = Math.min(current.top, top);
      current.bottom = Math.max(current.bottom, bottom);
    } else {
      current = { x, lastX: x, top, bottom };
      glyphs.push(current);
    }
  }
  return glyphs;
}

function readDigit(crop: Pixels, glyph: Glyph): string | null {
  const mask: number[] = [];
  for (let y = glyph.top; y <= glyph.bottom; y++) {
    for (let x = glyph.x; x <= glyph.lastX; x++) {
      mask.push(crop.data[(y * crop.width + x) * 4] === 0 ? 1 : 0);
    }
  }
  const normalized = normalizeMask(mask, glyph.lastX - glyph.x + 1, glyph.bottom - glyph.top + 1);
  const match = matchGameDigit(normalized, CORE_DIGIT_TEMPLATES);
  return match.score >= 0.74 && match.margin >= 0.07 ? String(match.digit) : null;
}

/** Read the HUD suffix “: room (width × height)”. Reject partial or ambiguous numbers before merging rooms. */
export function recognizeRoomNumber(image: Pixels, grid: GridDetection): string | null {
  const crop = extractRoomNumberCrop(image, grid.rect);
  if (!crop) return null;
  const glyphs = segmentColumns(crop);
  const size = String(grid.size);
  const open = glyphs.length - (2 * size.length + 3);
  if (open < 2) return null;
  const sep = open + 1 + size.length;
  const close = glyphs.length - 1;
  for (let i = 0; i < size.length; i++) {
    if (readDigit(crop, glyphs[open + 1 + i]) !== size[i] ||
        readDigit(crop, glyphs[sep + 1 + i]) !== size[i]) return null;
  }
  const height = (g: Glyph) => g.bottom - g.top + 1;
  const digitHeight = height(glyphs[open + 1]);
  // Parentheses are taller and the multiplication sign is shorter than the adjacent digits.
  if (height(glyphs[open]) <= digitHeight || height(glyphs[close]) <= digitHeight ||
      height(glyphs[sep]) >= digitHeight) return null;

  let room = '';
  for (let i = open - 1; i >= 0; i--) {
    const glyph = glyphs[i];
    // The colon is narrower than any digit and consists of two disconnected dots.
    if (glyph.lastX - glyph.x + 1 < digitHeight * 0.4 && height(glyph) < digitHeight * 0.85) {
      let dots = 0;
      let inDot = false;
      for (let y = glyph.top; y <= glyph.bottom; y++) {
        let ink = false;
        for (let x = glyph.x; x <= glyph.lastX; x++) {
          if (crop.data[(y * crop.width + x) * 4] === 0) ink = true;
        }
        if (ink && !inDot) dots++;
        inDot = ink;
      }
      return dots === 2 && room ? room : null;
    }
    const digit = readDigit(crop, glyph);
    if (digit === null) return null;
    room = digit + room;
  }
  return null;
}
