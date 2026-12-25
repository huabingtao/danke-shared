import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { recognizeIchibanFromPixels } from "../src/domains/ichiban/recognition";

function loadFixture(filename: string, width: number, height: number) {
  const data = gunzipSync(readFileSync(`tests/fixtures/${filename}`));
  return { width, height, data: new Uint8ClampedArray(data) };
}

describe("recognizeIchibanFromPixels", () => {
  it("recognizes 2p 240 谐振芯片与传奇收藏品 screenshot accurately", () => {
    const pixels = loadFixture("ichiban-2p-240-461x1024.rgba.gz", 461, 1024);
    const res = recognizeIchibanFromPixels(pixels);
    expect(res.templateKey).toBe("2p_240_core");
    expect(res.ticketCost).toBe(2);
    expect(res.boxId).toBe("208");
    expect(res.counts).toEqual({
      A: 1,
      B: 3,
      C: 3,
      D: 7,
      E: 15,
      F: 43,
      G: 34,
    });
  });

  it("recognizes 3p 160 幽焰逐影 full box accurately", () => {
    const pixels = loadFixture("ichiban-3p-160-youyan-458x1024.rgba.gz", 458, 1024);
    const res = recognizeIchibanFromPixels(pixels);
    expect(res.templateKey).toBe("3p_160_core");
    expect(res.ticketCost).toBe(3);
    expect(res.boxId).toBe("206");
    expect(res.counts).toEqual({
      A: 1,
      B: 2,
      C: 5,
      D: 11,
      E: 40,
      F: 40,
      G: 60,
    });
  });

  it("detects dimmed sold-out A prize in 3p 160 screenshot", () => {
    const pixels = loadFixture("ichiban-3p-160-soldout-461x1024.rgba.gz", 461, 1024);
    const res = recognizeIchibanFromPixels(pixels);
    expect(res.templateKey).toBe("3p_160_core");
    expect(res.tiers.A.dimmed).toBe(true);
    expect(res.counts).toEqual({
      A: 0,
      B: 2,
      C: 3,
      D: 6,
      E: 24,
      F: 24,
      G: 36,
    });
  });

  it("throws a clear Chinese error on blank / non-ichiban image", () => {
    const blank = {
      width: 400,
      height: 800,
      data: new Uint8ClampedArray(400 * 800 * 4),
    };
    expect(() => recognizeIchibanFromPixels(blank)).toThrow(/一番赏/);
  });
});
