import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  mergeCustomSetsRecognitions,
  recognizeCustomSetsScreenshot,
} from '../src/domains/damage-calc/recognition/custom-sets-screenshot';

const IMG1 =
  '/home/guagua/.gemini/antigravity/brain/87b6404d-1cab-4ee7-b5df-8c41b7645ce2/.user_uploaded/media_1796288955111_04e5d093.jpg';
const IMG2 =
  '/home/guagua/.gemini/antigravity/brain/87b6404d-1cab-4ee7-b5df-8c41b7645ce2/.user_uploaded/media_1796288957923_2a8ebbe8.jpg';
const PYTHON = '/home/guagua/workspace/project/danke/danke-resource/.venv/bin/python3';

function decodeJpegViaPillow(path: string): { width: number; height: number; data: Uint8ClampedArray } {
  const out = execFileSync(
    PYTHON,
    [
      '-c',
      `import sys, struct; from PIL import Image; im = Image.open(sys.argv[1]).convert("RGBA"); sys.stdout.buffer.write(struct.pack("<II", im.width, im.height) + im.tobytes())`,
      path,
    ],
    { maxBuffer: 20 * 1024 * 1024 },
  );
  const width = out.readUInt32LE(0);
  const height = out.readUInt32LE(4);
  return {
    width,
    height,
    data: new Uint8ClampedArray(out.subarray(8)),
  };
}

describe('custom-sets-screenshot pure visual multi-image recognizer', () => {
  it('merges overlapping custom-sets screenshots accurately without text OCR', () => {
    if (!fs.existsSync(IMG1) || !fs.existsSync(IMG2) || !fs.existsSync(PYTHON)) {
      return;
    }
    const p1 = decodeJpegViaPillow(IMG1);
    const p2 = decodeJpegViaPillow(IMG2);

    const r1 = recognizeCustomSetsScreenshot(p1);
    const r2 = recognizeCustomSetsScreenshot(p2);
    const merged = mergeCustomSetsRecognitions([r1, r2]);

    // 4 组总计 4 + 8 + 8 + 8 = 28 槽位
    expect(merged.totalImages).toBe(2);
    expect(merged.matchedImages).toBe(2);
    expect(merged.totalRecognizedSlots).toBe(28);

    // 套装 1: 记忆编辑器 / 全息仪(视界之眼) / 暗物质傀儡 / 寒冰泪滴(星辰之泪), 强化槽=3
    expect(merged.groups[0].recognizedCount).toBe(4);
    expect(merged.groups[0].level).toBe(3);
    expect(merged.groups[0].slots[0]?.collectibleId).toBe('Memory Editor');

    // 套装 2: 8/8, 强化槽=2 (金牛座星辉 + 梦境显影液)
    expect(merged.groups[1].recognizedCount).toBe(8);
    expect(merged.groups[1].level).toBe(2);
    expect(merged.groups[1].slots[1]?.collectibleId).toBe('Holodream Fluid');

    // 套装 3: 8/8, 强化槽=2
    expect(merged.groups[2].recognizedCount).toBe(8);
    expect(merged.groups[2].level).toBe(2);

    // 套装 4: 8/8, 强化槽=0 (maxLevel = 0)
    expect(merged.groups[3].recognizedCount).toBe(8);
    expect(merged.groups[3].level).toBe(0);
    expect(merged.groups[3].slots[0]?.collectibleId).toBe('Spatial Rewinder');
    expect(merged.groups[3].slots[4]?.collectibleId).toBe('Temporal Rewinder');
    expect(merged.groups[3].slots[7]?.collectibleId).toBe('Instellar Transition Matrix Design');
  });
});
