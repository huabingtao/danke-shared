import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  applyTechPartUpdate,
  createDefaultTechPreset,
  mergeTechScreenshotResults,
  recognizeTechPartScreenshot,
} from '../src/domains/damage-calc';
import type { Pixels } from '../src/domains/tidemyst/recognition/pixels';

function loadRgbaGzFixture(name: string, width = 473, height = 1024): Pixels {
  const filePath = path.join(__dirname, 'fixtures', name);
  const raw = zlib.gunzipSync(fs.readFileSync(filePath));
  return {
    width,
    height,
    data: new Uint8ClampedArray(raw),
  };
}

function resizeBilinear(src: Pixels, dstW: number, dstH: number): Pixels {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const scaleX = (src.width - 1) / Math.max(1, dstW - 1);
  const scaleY = (src.height - 1) / Math.max(1, dstH - 1);
  for (let y = 0; y < dstH; y++) {
    const sy = y * scaleY;
    const y0 = Math.floor(sy);
    const y1 = Math.min(src.height - 1, y0 + 1);
    const wy = sy - y0;
    for (let x = 0; x < dstW; x++) {
      const sx = x * scaleX;
      const x0 = Math.floor(sx);
      const x1 = Math.min(src.width - 1, x0 + 1);
      const wx = sx - x0;
      const i00 = (y0 * src.width + x0) * 4;
      const i10 = (y0 * src.width + x1) * 4;
      const i01 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;
      const oi = (y * dstW + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = src.data[i00 + c] * (1 - wx) + src.data[i10 + c] * wx;
        const bot = src.data[i01 + c] * (1 - wx) + src.data[i11 + c] * wx;
        out[oi + c] = Math.round(top * (1 - wy) + bot * wy);
      }
    }
  }
  return { width: dstW, height: dstH, data: out };
}

function padCanvas(
  src: Pixels,
  padTop: number,
  padBottom: number,
  padLeft: number,
  padRight: number,
  fill: [number, number, number] = [0, 0, 0],
): Pixels {
  const dstW = src.width + padLeft + padRight;
  const dstH = src.height + padTop + padBottom;
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  for (let i = 0; i < dstW * dstH; i++) {
    out[i * 4] = fill[0];
    out[i * 4 + 1] = fill[1];
    out[i * 4 + 2] = fill[2];
    out[i * 4 + 3] = 255;
  }
  for (let y = 0; y < src.height; y++) {
    const dy = y + padTop;
    if (dy < 0 || dy >= dstH) continue;
    for (let x = 0; x < src.width; x++) {
      const dx = x + padLeft;
      if (dx < 0 || dx >= dstW) continue;
      const si = (y * src.width + x) * 4;
      const di = (dy * dstW + dx) * 4;
      out[di] = src.data[si];
      out[di + 1] = src.data[si + 1];
      out[di + 2] = src.data[si + 2];
      out[di + 3] = src.data[si + 3];
    }
  }
  return { width: dstW, height: dstH, data: out };
}

function shiftBrightness(src: Pixels, delta: number): Pixels {
  const out = new Uint8ClampedArray(src.data.length);
  for (let i = 0; i < src.data.length; i += 4) {
    out[i] = Math.max(0, Math.min(255, src.data[i] + delta));
    out[i + 1] = Math.max(0, Math.min(255, src.data[i + 1] + delta));
    out[i + 2] = Math.max(0, Math.min(255, src.data[i + 2] + delta));
    out[i + 3] = src.data[i + 3];
  }
  return { width: src.width, height: src.height, data: out };
}

function addGaussianNoise(src: Pixels, sigma: number, seed = 42): Pixels {
  const out = new Uint8ClampedArray(src.data.length);
  let state = seed >>> 0;
  const rand = () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  };
  const gauss = () => {
    const u1 = Math.max(1e-7, rand());
    const u2 = rand();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * sigma;
  };
  for (let i = 0; i < src.data.length; i += 4) {
    out[i] = Math.max(0, Math.min(255, Math.round(src.data[i] + gauss())));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(src.data[i + 1] + gauss())));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(src.data[i + 2] + gauss())));
    out[i + 3] = src.data[i + 3];
  }
  return { width: src.width, height: src.height, data: out };
}

function scrollOverloadListUp(src: Pixels, dy: number): Pixels {
  const out = new Uint8ClampedArray(src.data);
  const yStart = 500;
  const yEnd = 848;
  for (let y = yStart; y <= yEnd; y++) {
    const sy = y + dy;
    for (let x = 20; x <= 450; x++) {
      const di = (y * src.width + x) * 4;
      if (sy <= yEnd) {
        const si = (sy * src.width + x) * 4;
        out[di] = src.data[si];
        out[di + 1] = src.data[si + 1];
        out[di + 2] = src.data[si + 2];
        out[di + 3] = 255;
      } else {
        // 底部空白填充暗卡底色
        out[di] = 32;
        out[di + 1] = 38;
        out[di + 2] = 44;
        out[di + 3] = 255;
      }
    }
  }
  return { width: src.width, height: src.height, data: out };
}

function clonePixels(src: Pixels): Pixels {
  return {
    width: src.width,
    height: src.height,
    data: new Uint8ClampedArray(src.data),
  };
}

function fillRect(
  pixels: Pixels,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgb: [number, number, number],
) {
  for (let y = Math.max(0, y0); y <= Math.min(pixels.height - 1, y1); y++) {
    for (let x = Math.max(0, x0); x <= Math.min(pixels.width - 1, x1); x++) {
      const i = (y * pixels.width + x) * 4;
      pixels.data[i] = rgb[0];
      pixels.data[i + 1] = rgb[1];
      pixels.data[i + 2] = rgb[2];
      pixels.data[i + 3] = 255;
    }
  }
}

function copyRect(
  pixels: Pixels,
  srcX0: number,
  srcY0: number,
  w: number,
  h: number,
  dstX0: number,
  dstY0: number,
) {
  const snap = new Uint8ClampedArray(pixels.data);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const sx = srcX0 + dx;
      const sy = srcY0 + dy;
      const tx = dstX0 + dx;
      const ty = dstY0 + dy;
      if (
        sx < 0 ||
        sx >= pixels.width ||
        sy < 0 ||
        sy >= pixels.height ||
        tx < 0 ||
        tx >= pixels.width ||
        ty < 0 ||
        ty >= pixels.height
      ) {
        continue;
      }
      const si = (sy * pixels.width + sx) * 4;
      const ti = (ty * pixels.width + tx) * 4;
      pixels.data[ti] = snap[si];
      pixels.data[ti + 1] = snap[si + 1];
      pixels.data[ti + 2] = snap[si + 2];
      pixels.data[ti + 3] = snap[si + 3];
    }
  }
}

describe('双生科技配件截图离线识图', () => {
  it('6 大双生配件「配件谐振」总能量页全字段 100% 精准识别', () => {
    const cases = [
      {
        file: 'tech-res-drone-473x1024.rgba.gz',
        techId: 'Energy Guidance System',
        mode: 'Drone Mode',
        rarity: 'Eternal',
        slots: ['Eternal', 'Eternal', 'Eternal'],
        totalResonance: 3600,
        assistEnergy: 3000,
        multiplier: 1.2,
        multChips: 1,
      },
      {
        file: 'tech-res-drill-473x1024.rgba.gz',
        techId: 'Antimatter Maintainer',
        mode: 'Drill Shot Mode',
        rarity: 'Eternal',
        slots: ['Legend', 'Legend', 'Legend'],
        totalResonance: 1080,
        assistEnergy: 900,
        multiplier: 1.2,
        multChips: 1,
      },
      {
        file: 'tech-res-soccer-473x1024.rgba.gz',
        techId: 'Quantum Nanobot',
        mode: 'Soccer Mode',
        rarity: 'Legend',
        slots: ['Legend', 'Legend', 'Legend'],
        totalResonance: 1080,
        assistEnergy: 900,
        multiplier: 1.2,
        multChips: 1,
      },
      {
        file: 'tech-res-lightning-473x1024.rgba.gz',
        techId: 'Phase Driver',
        mode: 'Lightning Mode',
        rarity: 'Eternal',
        slots: ['Eternal', 'Eternal', 'Eternal'],
        totalResonance: 15000,
        assistEnergy: 3000,
        multiplier: 5.0,
        multChips: 90,
      },
      {
        file: 'tech-res-laser-473x1024.rgba.gz',
        techId: 'Exo-radicator',
        mode: 'Laser Mode',
        rarity: 'Eternal',
        slots: ['Eternal', 'Eternal', 'Eternal'],
        totalResonance: 3000,
        assistEnergy: 3000,
        multiplier: 1.0,
        multChips: 0,
      },
      {
        file: 'tech-res-molotov-473x1024.rgba.gz',
        techId: 'Hi-Gravity Pulser',
        mode: 'Molotov Mode',
        rarity: 'Eternal',
        slots: ['Eternal', 'Eternal', 'Eternal'],
        totalResonance: 6000,
        assistEnergy: 3000,
        multiplier: 2.0,
        multChips: 9,
      },
    ] as const;

    for (const c of cases) {
      const pixels = loadRgbaGzFixture(c.file);
      const res = recognizeTechPartScreenshot(pixels);
      expect(res.ok, `${c.file}: ${res.error}`).toBe(true);
      expect(res.pageType).toBe('resonance');
      expect(res.techId).toBe(c.techId);
      expect(res.mode).toBe(c.mode);
      expect(res.rarity).toBe(c.rarity);
      expect(res.slots).toEqual(c.slots);
      expect(res.totalResonance).toBe(c.totalResonance);
      expect(res.assistEnergy).toBe(c.assistEnergy);
      expect(res.multiplier).toBe(c.multiplier);
      expect(res.multChips).toBe(c.multChips);
    }
  });

  it('空槽、史诗 0~+3、传奇 0~+4 辅助配件槽位边界识别', () => {
    const emptyEpic = recognizeTechPartScreenshot(
      loadRgbaGzFixture('tech-slots-empty-epic-473x1024.rgba.gz'),
    );
    expect(emptyEpic.ok).toBe(true);
    expect(emptyEpic.techId).toBe('Quantum Nanobot');
    expect(emptyEpic.rarity).toBe('Legend');
    expect(emptyEpic.slots).toEqual(['None', 'None', 'Epic']);
    expect(emptyEpic.totalResonance).toBe(60);
    expect(emptyEpic.assistEnergy).toBe(50);
    expect(emptyEpic.multiplier).toBe(1.2);
    expect(emptyEpic.multChips).toBe(1);

    const epic123 = recognizeTechPartScreenshot(
      loadRgbaGzFixture('tech-slots-epic123-473x1024.rgba.gz'),
    );
    expect(epic123.ok).toBe(true);
    expect(epic123.slots).toEqual(['Epic3', 'Epic2', 'Epic1']);
    expect(epic123.totalResonance).toBe(540);
    expect(epic123.assistEnergy).toBe(450);
    expect(epic123.multiplier).toBe(1.2);
  });

  it('「双生谐振过载」页精准识别满级 18 级与中间 1 级', () => {
    const ov18 = recognizeTechPartScreenshot(
      loadRgbaGzFixture('tech-ov-lightning-18-473x1024.rgba.gz'),
    );
    expect(ov18.ok, ov18.error).toBe(true);
    expect(ov18.pageType).toBe('overload');
    expect(ov18.techId).toBe('Phase Driver');
    expect(ov18.mode).toBe('Lightning Mode');
    expect(ov18.rarity).toBe('Eternal');
    expect(ov18.overload).toBe(18);

    const ov1 = recognizeTechPartScreenshot(
      loadRgbaGzFixture('tech-ov-laser-1-473x1024.rgba.gz'),
    );
    expect(ov1.ok, ov1.error).toBe(true);
    expect(ov1.pageType).toBe('overload');
    expect(ov1.techId).toBe('Exo-radicator');
    expect(ov1.mode).toBe('Laser Mode');
    expect(ov1.rarity).toBe('Eternal');
    expect(ov1.overload).toBe(1);
  });

  it('「品质技能」页给出清晰引导错误（含传奇+1/+2/+3/+4 图）', () => {
    for (const f of [
      'tech-qual-drone-leg2-473x1024.rgba.gz',
      'tech-qual-laser-leg30-473x1024.rgba.gz',
      'tech-qual-rocket-leg41-473x1024.rgba.gz',
    ]) {
      const res = recognizeTechPartScreenshot(loadRgbaGzFixture(f));
      expect(res.ok).toBe(false);
      expect(res.pageType).toBe('quality');
      expect(res.error).toContain('品质技能');
    }
  });

  it('多图合并：单传总能量图省略 overload（保留调用方默认或已有过载）；总能量 + 过载图自动合并', () => {
    const droneRes = recognizeTechPartScreenshot(
      loadRgbaGzFixture('tech-res-drone-473x1024.rgba.gz'),
    );
    const lightningRes = recognizeTechPartScreenshot(
      loadRgbaGzFixture('tech-res-lightning-473x1024.rgba.gz'),
    );
    const lightningOv = recognizeTechPartScreenshot(
      loadRgbaGzFixture('tech-ov-lightning-18-473x1024.rgba.gz'),
    );

    const merged = mergeTechScreenshotResults([droneRes, lightningRes, lightningOv]);
    expect(merged.failedCount).toBe(0);
    expect(merged.parts).toHaveLength(2);

    const drone = merged.parts.find((p) => p.techId === 'Energy Guidance System');
    expect(drone?.patch.resonance).toBe(3600);
    expect(drone?.patch.multChips).toBe(1);
    expect(drone?.patch.overload).toBeUndefined();

    // 对默认空配置（overload=0）应用时保持 0；对已有过载的配件应用时保留原过载并按新能量上限夹紧（3600 能量上限为 2）
    let techs = createDefaultTechPreset();
    techs = applyTechPartUpdate(techs, 'Energy Guidance System', { overload: 0 });
    techs = applyTechPartUpdate(techs, drone!.techId, drone!.patch);
    expect(techs['Energy Guidance System'].overload).toBe(0);
    techs = applyTechPartUpdate(techs, 'Energy Guidance System', { overload: 2 });
    techs = applyTechPartUpdate(techs, drone!.techId, drone!.patch);
    expect(techs['Energy Guidance System'].overload).toBe(2);

    const lightning = merged.parts.find((p) => p.techId === 'Phase Driver');
    expect(lightning?.patch.resonance).toBe(15000);
    expect(lightning?.patch.multChips).toBe(90);
    expect(lightning?.patch.overload).toBe(18);
  });

  it('分步上传：先识别谐振能量再单独识别过载图时保留能量并准确填入过载等级', () => {
    const lightningRes = recognizeTechPartScreenshot(
      loadRgbaGzFixture('tech-res-lightning-473x1024.rgba.gz'),
    );
    const lightningOv = recognizeTechPartScreenshot(
      loadRgbaGzFixture('tech-ov-lightning-18-473x1024.rgba.gz'),
    );

    let techs = createDefaultTechPreset();
    const initialOv = techs['Phase Driver'].overload;
    const step1 = mergeTechScreenshotResults([lightningRes]);
    expect(step1.parts[0].patch.overload).toBeUndefined();
    techs = applyTechPartUpdate(techs, step1.parts[0].techId, step1.parts[0].patch);
    expect(techs['Phase Driver'].resonance).toBe(15000);
    expect(techs['Phase Driver'].overload).toBe(initialOv);

    // 模拟用户手动调整过能量（manualAssist: false）后单独传过载图
    techs = applyTechPartUpdate(techs, 'Phase Driver', {
      manualAssist: false,
      resonance: 15000,
    });
    const step2 = mergeTechScreenshotResults([lightningOv]);
    expect(step2.parts[0].patch.slots).toBeUndefined();
    expect(step2.parts[0].patch.manualAssist).toBeUndefined();
    techs = applyTechPartUpdate(techs, step2.parts[0].techId, step2.parts[0].patch);
    expect(techs['Phase Driver'].resonance).toBe(15000);
    expect(techs['Phase Driver'].overload).toBe(18);
  });

  it('回归 1：739×1600（微信默认分辨率）下全量夹具通过，tech-slots-epic123 严格保持 Epic3/Epic2/Epic1', () => {
    const resFixtures = [
      {
        file: 'tech-res-drone-473x1024.rgba.gz',
        techId: 'Energy Guidance System',
        mode: 'Drone Mode',
        slots: ['Eternal', 'Eternal', 'Eternal'],
        total: 3600,
        mult: 1.2,
      },
      {
        file: 'tech-res-drill-473x1024.rgba.gz',
        techId: 'Antimatter Maintainer',
        mode: 'Drill Shot Mode',
        slots: ['Legend', 'Legend', 'Legend'],
        total: 1080,
        mult: 1.2,
      },
      {
        file: 'tech-res-soccer-473x1024.rgba.gz',
        techId: 'Quantum Nanobot',
        mode: 'Soccer Mode',
        slots: ['Legend', 'Legend', 'Legend'],
        total: 1080,
        mult: 1.2,
      },
      {
        file: 'tech-res-lightning-473x1024.rgba.gz',
        techId: 'Phase Driver',
        mode: 'Lightning Mode',
        slots: ['Eternal', 'Eternal', 'Eternal'],
        total: 15000,
        mult: 5.0,
      },
      {
        file: 'tech-res-laser-473x1024.rgba.gz',
        techId: 'Exo-radicator',
        mode: 'Laser Mode',
        slots: ['Eternal', 'Eternal', 'Eternal'],
        total: 3000,
        mult: 1.0,
      },
      {
        file: 'tech-res-molotov-473x1024.rgba.gz',
        techId: 'Hi-Gravity Pulser',
        mode: 'Molotov Mode',
        slots: ['Eternal', 'Eternal', 'Eternal'],
        total: 6000,
        mult: 2.0,
      },
      {
        file: 'tech-slots-empty-epic-473x1024.rgba.gz',
        techId: 'Quantum Nanobot',
        mode: 'Soccer Mode',
        slots: ['None', 'None', 'Epic'],
        total: 60,
        mult: 1.2,
      },
      {
        file: 'tech-slots-epic123-473x1024.rgba.gz',
        techId: 'Quantum Nanobot',
        mode: 'Soccer Mode',
        slots: ['Epic3', 'Epic2', 'Epic1'],
        total: 540,
        mult: 1.2,
      },
    ] as const;

    for (const c of resFixtures) {
      const scaled = resizeBilinear(loadRgbaGzFixture(c.file), 739, 1600);
      const res = recognizeTechPartScreenshot(scaled);
      expect(res.ok, `${c.file} @739x1600: ${res.error}`).toBe(true);
      expect(res.pageType).toBe('resonance');
      expect(res.techId).toBe(c.techId);
      expect(res.mode).toBe(c.mode);
      expect(res.slots).toEqual(c.slots);
      expect(res.totalResonance).toBe(c.total);
      expect(res.multiplier).toBe(c.mult);
    }

    const ov18Scaled = resizeBilinear(
      loadRgbaGzFixture('tech-ov-lightning-18-473x1024.rgba.gz'),
      739,
      1600,
    );
    const ov18 = recognizeTechPartScreenshot(ov18Scaled);
    expect(ov18.ok, ov18.error).toBe(true);
    expect(ov18.pageType).toBe('overload');
    expect(ov18.overload).toBe(18);

    const ov1Scaled = resizeBilinear(
      loadRgbaGzFixture('tech-ov-laser-1-473x1024.rgba.gz'),
      739,
      1600,
    );
    const ov1 = recognizeTechPartScreenshot(ov1Scaled);
    expect(ov1.ok, ov1.error).toBe(true);
    expect(ov1.pageType).toBe('overload');
    expect(ov1.overload).toBe(1);
  });

  it('回归 2：异形屏与裁切扰动（20:9/16:9/iPad 4:3/顶部留白+30/顶部裁切-25/底部黑条+30）', () => {
    const drone = loadRgbaGzFixture('tech-res-drone-473x1024.rgba.gz');
    const ov1 = loadRgbaGzFixture('tech-ov-laser-1-473x1024.rgba.gz');

    const variants: Array<{ name: string; img: Pixels; expectType: 'resonance' | 'overload' }> = [
      // 20:9 上下黑边 (473 x 1051 -> padTop=28, padBottom=28 -> 473x1080)
      { name: '20:9上下黑边(drone)', img: padCanvas(drone, 28, 28, 0, 0), expectType: 'resonance' },
      // 16:9 左右黑边 (576x1024)
      { name: '16:9左右黑边(drone)', img: padCanvas(drone, 0, 0, 51, 52), expectType: 'resonance' },
      // iPad 4:3 左右黑边 (768x1024)
      { name: 'iPad4:3左右黑边(drone)', img: padCanvas(drone, 0, 0, 147, 148), expectType: 'resonance' },
      // 顶部刘海留白 +30px
      { name: '顶部留白+30px(drone)', img: padCanvas(drone, 30, 0, 0, 0), expectType: 'resonance' },
      // 顶部裁切 -25px
      { name: '顶部裁切-25px(drone)', img: padCanvas(drone, -25, 0, 0, 0), expectType: 'resonance' },
      // 底部黑条 +30px
      { name: '底部黑条+30px(drone)', img: padCanvas(drone, 0, 30, 0, 0), expectType: 'resonance' },
      // 过载页同步验证异形屏与裁切
      { name: '16:9左右黑边(ov1)', img: padCanvas(ov1, 0, 0, 51, 52), expectType: 'overload' },
      { name: '顶部留白+30px(ov1)', img: padCanvas(ov1, 30, 0, 0, 0), expectType: 'overload' },
      { name: '顶部裁切-25px(ov1)', img: padCanvas(ov1, -25, 0, 0, 0), expectType: 'overload' },
      { name: '底部黑条+30px(ov1)', img: padCanvas(ov1, 0, 30, 0, 0), expectType: 'overload' },
    ];

    for (const v of variants) {
      const res = recognizeTechPartScreenshot(v.img);
      expect(res.ok, `${v.name}: ${res.error}`).toBe(true);
      expect(res.pageType, v.name).toBe(v.expectType);
      if (v.expectType === 'resonance') {
        expect(res.techId, v.name).toBe('Energy Guidance System');
        expect(res.mode, v.name).toBe('Drone Mode');
        expect(res.rarity, v.name).toBe('Eternal');
        expect(res.slots, v.name).toEqual(['Eternal', 'Eternal', 'Eternal']);
        expect(res.totalResonance, v.name).toBe(3600);
        expect(res.multiplier, v.name).toBe(1.2);
      } else {
        expect(res.techId, v.name).toBe('Exo-radicator');
        expect(res.mode, v.name).toBe('Laser Mode');
        expect(res.overload, v.name).toBe(1);
      }
    }
  });

  it('回归 3：亮度 ±20、RGB 噪声 σ=15 与过载页上滑 40px/60px 稳定性', () => {
    const epic123 = loadRgbaGzFixture('tech-slots-epic123-473x1024.rgba.gz');
    const drone = loadRgbaGzFixture('tech-res-drone-473x1024.rgba.gz');
    const ov1 = loadRgbaGzFixture('tech-ov-laser-1-473x1024.rgba.gz');
    const ov18 = loadRgbaGzFixture('tech-ov-lightning-18-473x1024.rgba.gz');

    // 亮度 -20 / +20 下 tech-slots-epic123 保持 ['Epic3','Epic2','Epic1']
    for (const delta of [-20, 20]) {
      const rEpic = recognizeTechPartScreenshot(shiftBrightness(epic123, delta));
      expect(rEpic.ok, `epic123 bright ${delta}: ${rEpic.error}`).toBe(true);
      expect(rEpic.slots, `epic123 bright ${delta}`).toEqual(['Epic3', 'Epic2', 'Epic1']);
      expect(rEpic.totalResonance).toBe(540);
      expect(rEpic.multiplier).toBe(1.2);

      const rOv1 = recognizeTechPartScreenshot(shiftBrightness(ov1, delta));
      expect(rOv1.ok, `ov1 bright ${delta}: conf=${rOv1.confidence.toFixed(4)} ${rOv1.error}`).toBe(true);
      expect(rOv1.overload, `ov1 bright ${delta}`).toBe(1);

      const rOv18 = recognizeTechPartScreenshot(shiftBrightness(ov18, delta));
      expect(rOv18.ok, `ov18 bright ${delta}: ${rOv18.error}`).toBe(true);
      expect(rOv18.overload, `ov18 bright ${delta}`).toBe(18);
    }

    // RGB 噪声 σ=15 下谐振页与过载页准确通过
    const rNoiseDrone = recognizeTechPartScreenshot(addGaussianNoise(drone, 15, 101));
    expect(rNoiseDrone.ok, `noise drone: conf=${rNoiseDrone.confidence.toFixed(4)} ${rNoiseDrone.error}`).toBe(true);
    expect(rNoiseDrone.techId).toBe('Energy Guidance System');
    expect(rNoiseDrone.totalResonance).toBe(3600);
    expect(rNoiseDrone.multiplier).toBe(1.2);

    const rNoiseSoccer = recognizeTechPartScreenshot(addGaussianNoise(epic123, 15, 202));
    expect(rNoiseSoccer.ok, `noise epic123: ${rNoiseSoccer.error}`).toBe(true);
    expect(rNoiseSoccer.mode).toBe('Soccer Mode');
    expect(rNoiseSoccer.totalResonance).toBe(540);

    const rNoiseOv1 = recognizeTechPartScreenshot(addGaussianNoise(ov1, 15, 303));
    expect(rNoiseOv1.ok, `noise ov1: ${rNoiseOv1.error}`).toBe(true);
    expect(rNoiseOv1.overload).toBe(1);

    // 过载页上滑 40px / 60px：顶部残卡被过滤，不误报假等级
    for (const dy of [40, 60]) {
      const scrolledOv1 = recognizeTechPartScreenshot(scrollOverloadListUp(ov1, dy));
      expect(scrolledOv1.ok, `ov1 scroll ${dy}: ${scrolledOv1.error}`).toBe(true);
      expect(scrolledOv1.overload, `ov1 scroll ${dy}`).toBe(1);

      const scrolledOv18 = recognizeTechPartScreenshot(scrollOverloadListUp(ov18, dy));
      expect(scrolledOv18.ok, `ov18 scroll ${dy}: ${scrolledOv18.error}`).toBe(true);
      expect(scrolledOv18.overload, `ov18 scroll ${dy}`).toBe(18);
    }
  });

  it('回归 4：负样本拒识（擦除标题栏文字模拟非双生配件 + 非科技截图均返回 unknown）', () => {
    // 1. 遮挡顶部黄色标题栏文字，模拟非双生科技配件或无标题截图
    const occluded = clonePixels(loadRgbaGzFixture('tech-res-drone-473x1024.rgba.gz'));
    fillRect(occluded, 100, 58, 365, 86, [238, 178, 35]);
    const rOcc = recognizeTechPartScreenshot(occluded);
    expect(rOcc.ok).toBe(false);
    expect(rOcc.pageType).toBe('unknown');
    expect(rOcc.techId).toBeNull();
    expect(rOcc.mode).toBeNull();

    // 2. 现有非科技夹具（核心存量、详细属性、载具）必须返回 unknown，绝不误报 quality
    const nonTechFixtures: Array<[string, number, number]> = [
      ['core-stock-464x507.rgba.gz', 464, 507],
      ['detailed-stats-p1-473x1024.rgba.gz', 473, 1024],
      ['detailed-stats-p2-473x1024.rgba.gz', 473, 1024],
      ['detailed-stats-v2-p1-613x960.rgba.gz', 613, 960],
      ['detailed-stats-v2-p2-606x960.rgba.gz', 606, 960],
      ['mount-stats-doomsteed-473x1024.rgba.gz', 473, 1024],
    ];
    for (const [file, w, h] of nonTechFixtures) {
      const r = recognizeTechPartScreenshot(loadRgbaGzFixture(file, w, h));
      expect(r.ok, file).toBe(false);
      expect(r.pageType, file).toBe('unknown');
      expect(r.techId, file).toBeNull();
    }
  });

  it('回归 5：闭环防篡改（篡改 totalBox 不破坏倍率；擦除小数点不飙升至 5.0×）', () => {
    // 1. 将 tech-res-drone 的 totalBox (3600) 篡改为 assistBox 的内容 (3000)，保持 assist=3000 与 mult=1.2 完好
    const tamperedTotal = clonePixels(loadRgbaGzFixture('tech-res-drone-473x1024.rgba.gz'));
    copyRect(tamperedTotal, 138, 860, 82, 28, 22, 860);
    const rTampered = recognizeTechPartScreenshot(tamperedTotal);
    expect(rTampered.ok, rTampered.error).toBe(true);
    expect(rTampered.assistEnergy).toBe(3000);
    expect(rTampered.multiplier).toBe(1.2);
    expect(rTampered.multChips).toBe(1);
    expect(rTampered.totalResonance).toBe(3600);
    expect(rTampered.warnings.length).toBeGreaterThan(0);

    // 2. 擦除 tech-res-drone 倍率框 1.2 中的小数点（让 OCR 读成 12），不得飙升至 5.0×
    const erasedDot = clonePixels(loadRgbaGzFixture('tech-res-drone-473x1024.rgba.gz'));
    // 定位倍率框内的小数点区域并涂成框底色（1.2 的小数点位于中间偏下）
    const [bgR, bgG, bgB] = [
      erasedDot.data[(862 * 473 + 255) * 4],
      erasedDot.data[(862 * 473 + 255) * 4 + 1],
      erasedDot.data[(862 * 473 + 255) * 4 + 2],
    ];
    // 擦除 x∈[301..306], y∈[875..881]（仅覆盖 1 与 2 之间的小数点，保持 12 完整）
    fillRect(erasedDot, 301, 875, 306, 881, [bgR, bgG, bgB]);
    const rErased = recognizeTechPartScreenshot(erasedDot);
    expect(rErased.ok, rErased.error).toBe(true);
    expect(rErased.multiplier).toBe(1.2);
    expect(rErased.multChips).toBe(1);
    expect(rErased.totalResonance).toBe(3600);
  });

  it('回归 6：mergeTechScreenshotResults 同配件双形态冲突与重复页签产出清晰 warnings', () => {
    const droneRes = recognizeTechPartScreenshot(
      loadRgbaGzFixture('tech-res-drone-473x1024.rgba.gz'),
    );
    const forcefieldRes = {
      ...droneRes,
      mode: 'Forcefield Mode' as const,
    };

    const merged = mergeTechScreenshotResults([droneRes, forcefieldRes]);
    expect(merged.failedCount).toBe(0);
    expect(merged.parts).toHaveLength(1);
    expect(merged.parts[0].patch.mode).toBe('Forcefield Mode');
    expect(merged.parts[0].patch.overload).toBeUndefined();
    expect(merged.parts[0].warnings.some((w) => w.includes('不同形态'))).toBe(true);
    expect(merged.parts[0].warnings.some((w) => w.includes('多张谐振能量截图'))).toBe(true);
  });

  it('回归 7：其余 5 种双生形态（力场/守卫者/榴莲/回旋镖/板砖）通过标题文字 100% 识别（含缩放到 739×1600 与亮度/噪声扰动）', () => {
    const extraModes = [
      {
        file: 'tech-qual-forcefield-473x1024.rgba.gz',
        techId: 'Energy Guidance System',
        mode: 'Forcefield Mode',
        rarity: 'Eternal',
      },
      {
        file: 'tech-qual-guardian-473x1024.rgba.gz',
        techId: 'Exo-radicator',
        mode: 'Guardian Mode',
        rarity: 'Eternal',
      },
      {
        file: 'tech-qual-durian-473x1024.rgba.gz',
        techId: 'Quantum Nanobot',
        mode: 'Durian Mode',
        rarity: 'Legend',
      },
      {
        file: 'tech-qual-boomerang-473x1024.rgba.gz',
        techId: 'Phase Driver',
        mode: 'Boomerang Mode',
        rarity: 'Eternal',
      },
      {
        file: 'tech-qual-brick-473x1024.rgba.gz',
        techId: 'Hi-Gravity Pulser',
        mode: 'Brick Mode',
        rarity: 'Eternal',
      },
    ] as const;

    for (const c of extraModes) {
      const raw = loadRgbaGzFixture(c.file);
      for (const [label, img] of [
        ['raw', raw],
        ['739x1600', resizeBilinear(raw, 739, 1600)],
        ['bright-20', shiftBrightness(raw, -20)],
        ['noise15', addGaussianNoise(raw, 15, 77)],
      ] as const) {
        const res = recognizeTechPartScreenshot(img);
        expect(res.pageType, `${c.file} [${label}]`).toBe('quality');
        expect(res.techId, `${c.file} [${label}]`).toBe(c.techId);
        expect(res.mode, `${c.file} [${label}]`).toBe(c.mode);
        expect(res.rarity, `${c.file} [${label}]`).toBe(c.rarity);
        expect(res.confidence, `${c.file} [${label}]`).toBeGreaterThan(0.8);
      }
    }
  });
});
