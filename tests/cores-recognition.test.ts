import { describe, expect, it } from "vitest";
import { CORE_DIGIT_TEMPLATES } from "../src/domains/cores/coreDigitTemplates";
import {
  CORE_IDS,
  recognizeCoreInventoryFromPixels,
} from "../src/domains/cores/recognition";

function paintSyntheticCoreScreenshot(
  rows: Array<{ total: string; available: string }>,
) {
  const width = 473;
  const height = 1024;
  const data = new Uint8ClampedArray(width * height * 4);

  const fillRect = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    r: number,
    g: number,
    b: number,
  ) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = (y * width + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
  };

  // Dark backdrop
  fillRect(0, 0, width - 1, height - 1, 20, 24, 34);
  // Yellow header bar
  fillRect(26, 210, 446, 254, 245, 200, 20);
  // Gray modal body
  fillRect(26, 255, 446, 780, 145, 152, 168);

  const drawDigit = (
    digit: number,
    x0: number,
    y0: number,
    r: number,
    g: number,
    b: number,
  ) => {
    const tmpl = CORE_DIGIT_TEMPLATES.find((t) => t.digit === digit);
    if (!tmpl) throw new Error(`Missing template for ${digit}`);
    // Downsample 20x28 template to 10x14
    for (let dy = 0; dy < 14; dy++) {
      for (let dx = 0; dx < 10; dx++) {
        const sx = Math.min(19, Math.floor((dx / 10) * 20));
        const sy = Math.min(27, Math.floor((dy / 14) * 28));
        if (tmpl.mask[sy * 20 + sx]) {
          const idx = ((y0 + dy) * width + (x0 + dx)) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
    }
  };

  const drawSlash = (x0: number, y0: number) => {
    for (let dy = 0; dy < 14; dy++) {
      const dx = Math.round(((13 - dy) / 13) * 5);
      const idx = ((y0 + dy) * width + (x0 + dx)) * 4;
      data[idx] = 210;
      data[idx + 1] = 210;
      data[idx + 2] = 210;
      data[idx + 3] = 255;
    }
  };

  rows.forEach((row, i) => {
    const ry = 352 + i * 52;
    fillRect(42, ry, 430, ry + 43, 67, 75, 96);

    const gy = ry + 15;
    let cx = 360 - row.total.length * 12;
    for (const ch of row.total) {
      drawDigit(Number(ch), cx, gy, 245, 245, 245);
      cx += 12;
    }
    drawSlash(365, gy);
    cx = 378;
    for (const ch of row.available) {
      drawDigit(Number(ch), cx, gy, 40, 230, 80);
      cx += 12;
    }
  });

  return { width, height, data };
}

describe("recognizeCoreInventoryFromPixels", () => {
  it("recognizes all 6 core rows including digits 0-9", () => {
    const pixels = paintSyntheticCoreScreenshot([
      { total: "47", available: "4" },
      { total: "169", available: "0" },
      { total: "258", available: "15" },
      { total: "30", available: "7" },
      { total: "142", available: "12" },
      { total: "986", available: "3" },
    ]);

    const res = recognizeCoreInventoryFromPixels(pixels);
    expect(res.inventory).toEqual({
      refine_core: { total: 47, available: 4 },
      pet_core: { total: 169, available: 0 },
      mount_core: { total: 258, available: 15 },
      relic_core: { total: 30, available: 7 },
      resonance_chip: { total: 142, available: 12 },
      agent_core: { total: 986, available: 3 },
    });
    expect(res.minConfidence).toBeGreaterThan(0.7);
    expect(Object.keys(res.inventory)).toEqual([...CORE_IDS]);
  });

  it("throws a clear error on non-core screenshots", () => {
    const blank = {
      width: 300,
      height: 600,
      data: new Uint8ClampedArray(300 * 600 * 4),
    };
    expect(() => recognizeCoreInventoryFromPixels(blank)).toThrow(
      /未识别到/,
    );
  });
});
