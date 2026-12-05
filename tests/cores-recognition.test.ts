import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  CORE_IDS,
  recognizeCoreInventoryFromPixels,
} from "../src/domains/cores/recognition";

// Ten 26×40 cells in digit order, cropped from two game screenshots before thresholding.
// The green 0 uses its green channel. Other glyphs use the white counts' red channel.
const capturedDigits = gunzipSync(readFileSync("tests/fixtures/core-stock-digits-260x40.gray.gz"));

function paintCoreScreenshot(rows: Array<{ total: string; available: string }>, height: number) {
  const scale = height / 2532;
  const px = (value: number) => Math.round(value * scale);
  const width = px(1170);
  const data = new Uint8ClampedArray(width * height * 4);

  function fillRect(left: number, top: number, right: number, bottom: number, rgb: number[]) {
    for (let y = px(top); y < px(bottom); y++) {
      for (let x = px(left); x < px(right); x++) {
        data.set(rgb, (y * width + x) * 4);
      }
    }
  }

  function drawCount(text: string, left: number, top: number, green: boolean) {
    for (const ch of text) {
      const glyphX = Number(ch) * 26;
      for (let y = px(top); y < px(top + 40); y++) {
        for (let x = px(left); x < px(left + 26); x++) {
          const sx = Math.floor((x - px(left)) * 26 / (px(left + 26) - px(left)));
          const sy = Math.floor((y - px(top)) * 40 / (px(top + 40) - px(top)));
          const v = capturedDigits[sy * 260 + glyphX + sx];
          data.set(green ? [0, v, 0, 255] : [v, v, v, 255], (y * width + x) * 4);
        }
      }
      left += 26;
    }
  }

  fillRect(63, 512, 1107, 632, [245, 200, 20, 255]);
  fillRect(63, 632, 1107, 2030, [145, 152, 168, 255]);
  rows.forEach(({ total, available }, i) => {
    const top = 871 + 130 * i;
    fillRect(110, top, 1060, top + 108, [67, 75, 96, 255]);
    const greenLeft = 1052 - available.length * 26;
    const slashLeft = greenLeft - 30;
    drawCount(total, slashLeft - 12 - total.length * 26, top + 29, false);
    for (let dy = 0; dy < 32; dy++) {
      const x = slashLeft + Math.round((31 - dy) * 0.33);
      fillRect(x, top + 33 + dy, x + 5, top + 34 + dy, [230, 230, 230, 255]);
    }
    drawCount(available, greenLeft, top + 29, true);
  });
  return { width, height, data };
}

describe("recognizeCoreInventoryFromPixels", () => {
  it("distinguishes 7 from 2 in a captured core inventory modal", () => {
    const data = gunzipSync(readFileSync("tests/fixtures/core-stock-464x507.rgba.gz"));
    const result = recognizeCoreInventoryFromPixels({
      width: 464,
      height: 507,
      data: new Uint8ClampedArray(data),
    });
    expect(result.inventory).toEqual({
      refine_core: { total: 44, available: 0 },
      pet_core: { total: 171, available: 2 },
      mount_core: { total: 17, available: 16 },
      relic_core: { total: 233, available: 1 },
      resonance_chip: { total: 166, available: 0 },
      agent_core: { total: 192, available: 0 },
    });
  });

  it.each([1024, 1280, 1600, 2532])("reads digits 0–9 in both columns at height %i", (height) => {
    const rows = [
      { total: "30210", available: "10203" },
      { total: "87654", available: "45678" },
      { total: "9099", available: "909" },
      { total: "717", available: "27" },
      { total: "888", available: "88" },
      { total: "0", available: "0" },
    ];
    const res = recognizeCoreInventoryFromPixels(paintCoreScreenshot(rows, height));
    expect(Object.keys(res.inventory)).toEqual([...CORE_IDS]);
    CORE_IDS.forEach((id, i) => {
      expect(res.inventory[id]).toEqual({
        total: Number(rows[i].total),
        available: Number(rows[i].available),
      });
    });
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
