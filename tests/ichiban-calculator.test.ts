import { describe, expect, it } from "vitest";
import {
  ICHIBAN_BOXES,
  ICHIBAN_FEATURED_BOXES,
  ICHIBAN_TEMPLATES,
  calculateIchibanMetrics,
  createDefaultIchibanState,
  getIchibanBoxById,
} from "../src/domains/ichiban";

describe("ichiban calculator", () => {
  it("loads all 6 templates and 19 Season 7 boxes", () => {
    expect(ICHIBAN_TEMPLATES).toHaveLength(6);
    expect(ICHIBAN_BOXES).toHaveLength(19);
    expect(ICHIBAN_FEATURED_BOXES).toHaveLength(6);
  });

  it("matches full-box benchmark for 3p 160 幽焰 (Box 206)", () => {
    const box = getIchibanBoxById("206");
    const state = createDefaultIchibanState("206");
    const res = calculateIchibanMetrics(box, state);
    expect(res).toMatchObject({
      remainingDraws: 160,
      totalDraws: 160,
      rawTickets: 480,
      rawDiamonds: 144000,
      totalPoints: 8640,
      exchangePoints: 6480,
      redeemTickets: 216,
      leftoverPoints: 0,
      netTickets: 264,
      netDiamonds: 79200,
      yieldRate: 60,
      status: "watch",
    });
  });

  it("matches full-box benchmark for 2p 240 谐振传奇 (Box 208)", () => {
    const box = getIchibanBoxById("208");
    const state = createDefaultIchibanState("208");
    const res = calculateIchibanMetrics(box, state);
    expect(res).toMatchObject({
      remainingDraws: 240,
      totalDraws: 240,
      rawTickets: 480,
      rawDiamonds: 144000,
      totalPoints: 8100,
      exchangePoints: 6480,
      redeemTickets: 216,
      leftoverPoints: 0,
      netTickets: 264,
      netDiamonds: 79200,
      yieldRate: 56,
      status: "watch",
    });
  });

  it("matches UI scene 1 (3p 160 幽焰 138/160)", () => {
    const box = getIchibanBoxById("206");
    const state = createDefaultIchibanState("206");
    state.counts = { A: 1, B: 2, C: 4, D: 9, E: 32, F: 35, G: 55 };
    const res = calculateIchibanMetrics(box, state);
    expect(res).toMatchObject({
      remainingDraws: 138,
      rawTickets: 414,
      rawDiamonds: 124200,
      totalPoints: 7713,
      exchangePoints: 5553,
      redeemTickets: 185,
      leftoverPoints: 3,
      netTickets: 229,
      netDiamonds: 68700,
      yieldRate: 62,
      status: "watch",
    });
  });

  it("matches UI scene 2 (2p 240 谐振传奇 106/240)", () => {
    const box = getIchibanBoxById("208");
    const state = createDefaultIchibanState("208");
    state.counts = { A: 1, B: 3, C: 3, D: 7, E: 15, F: 43, G: 34 };
    const res = calculateIchibanMetrics(box, state);
    expect(res).toMatchObject({
      remainingDraws: 106,
      rawTickets: 212,
      rawDiamonds: 63600,
      totalPoints: 4218,
      exchangePoints: 3138,
      redeemTickets: 104,
      leftoverPoints: 18,
      netTickets: 108,
      netDiamonds: 32400,
      yieldRate: 66,
      status: "watch",
    });
  });

  it("matches UI scene 3 (3p 160 幽焰 A=0 sold out, 95/160)", () => {
    const box = getIchibanBoxById("206");
    const state = createDefaultIchibanState("206");
    state.counts = { A: 0, B: 2, C: 3, D: 6, E: 24, F: 24, G: 36 };
    const res = calculateIchibanMetrics(box, state);
    expect(res).toMatchObject({
      remainingDraws: 95,
      rawTickets: 285,
      rawDiamonds: 85500,
      totalPoints: 5292,
      exchangePoints: 4212,
      redeemTickets: 140,
      leftoverPoints: 12,
      netTickets: 145,
      netDiamonds: 43500,
      yieldRate: 61,
      status: "a_empty",
    });
  });

  it("matches strategy benchmark 70% recommend (Box 205 神炼核心 112/160)", () => {
    const box = getIchibanBoxById("205");
    const state = createDefaultIchibanState("205");
    state.counts = { A: 1, B: 2, C: 4, D: 8, E: 30, F: 30, G: 37 };
    const res = calculateIchibanMetrics(box, state);
    expect(res).toMatchObject({
      remainingDraws: 112,
      rawTickets: 336,
      rawDiamonds: 100800,
      totalPoints: 7110,
      exchangePoints: 4950,
      redeemTickets: 165,
      leftoverPoints: 0,
      netTickets: 171,
      netDiamonds: 51300,
      yieldRate: 70,
      status: "recommend",
      statusLabel: "推荐全包",
    });
  });

  it("classifies jackpot (>=80%) and loss (<55%) yield states accurately", () => {
    const box = getIchibanBoxById("206");

    // High-value residual pool -> >= 80% jackpot ("闭眼全包")
    const jackpotState = createDefaultIchibanState("206");
    jackpotState.counts = { A: 1, B: 2, C: 5, D: 10, E: 10, F: 10, G: 10 };
    const jackpotRes = calculateIchibanMetrics(box, jackpotState);
    expect(jackpotRes.yieldRate).toBeGreaterThanOrEqual(80);
    expect(jackpotRes.status).toBe("jackpot");
    expect(jackpotRes.statusLabel).toBe("闭眼全包");

    // Low-value residual pool (A still left, B/C/D gone, mostly G left) -> < 55% loss ("亏损")
    const lossState = createDefaultIchibanState("206");
    lossState.counts = { A: 1, B: 0, C: 0, D: 0, E: 10, F: 10, G: 60 };
    const lossRes = calculateIchibanMetrics(box, lossState);
    expect(lossRes.yieldRate).toBeLessThan(55);
    expect(lossRes.status).toBe("loss");
    expect(lossRes.statusLabel).toBe("亏损");
  });

  it("prioritizes a_empty over recommend even when yield >= 70%", () => {
    const box = getIchibanBoxById("206");
    const state = createDefaultIchibanState("206");
    state.counts = { A: 0, B: 2, C: 0, D: 0, E: 0, F: 0, G: 0 };
    const res = calculateIchibanMetrics(box, state);
    expect(res.yieldRate).toBeGreaterThanOrEqual(70);
    expect(res.status).toBe("a_empty");
  });

  it("handles completely sold-out box without NaN", () => {
    const box = getIchibanBoxById("206");
    const state = createDefaultIchibanState("206");
    state.counts = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, G: 0 };
    const res = calculateIchibanMetrics(box, state);
    expect(res).toMatchObject({
      remainingDraws: 0,
      hasFinalPrize: false,
      rawTickets: 0,
      rawDiamonds: 0,
      totalPoints: 0,
      exchangePoints: 0,
      redeemTickets: 0,
      netTickets: 0,
      netDiamonds: 0,
      yieldRate: 0,
      status: "sold_out",
    });
  });

  it("includes A/LAST points when toggled on and clamps netTickets >= 0", () => {
    const box = getIchibanBoxById("206");
    const state = createDefaultIchibanState("206");
    state.counts = { A: 1, B: 0, C: 0, D: 0, E: 0, F: 0, G: 0 };
    state.exchangeFlags = {
      A: true,
      LAST: true,
      B: true,
      C: true,
      D: true,
      E: true,
      F: true,
      G: true,
    };
    const res = calculateIchibanMetrics(box, state);
    expect(res.exchangePoints).toBe(2160);
    expect(res.redeemTickets).toBe(72);
    expect(res.rawTickets).toBe(3);
    expect(res.netTickets).toBe(0);
    expect(res.netDiamonds).toBe(0);
  });
});
