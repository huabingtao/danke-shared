import { describe, expect, it } from 'vitest';
import {
  mergeCollectibleRecognitions,
  recognizeCollectibleScreenshot,
} from '../src/domains/damage-calc/recognition/collectible-screenshot';
import { COLLECTIBLE_ICON_TEMPLATES } from '../src/domains/damage-calc/recognition/collectible-icon-templates';

describe('collectible-screenshot recognition', () => {
  it('uses real non-shard icon template for Shellverse (not full square box)', () => {
    const entry = COLLECTIBLE_ICON_TEMPLATES.find(([id]) => id === 'Shellverse');
    expect(entry).toBeDefined();
    const b64 = entry![3];
    const raw = Buffer.from(b64, 'base64');
    let fgCount = 0;
    for (let i = 0; i < 14 * 14; i++) {
      if ((raw[i >> 3] & (1 << (i & 7))) !== 0) fgCount++;
    }
    // Real Shellverse walnut icon has ~137 foreground pixels; old shard box had ~180+
    expect(fgCount).toBeGreaterThan(90);
    expect(fgCount).toBeLessThan(160);
  });

  it('returns empty safely on undersized buffers', () => {
    const res = recognizeCollectibleScreenshot({
      width: 100,
      height: 100,
      data: new Uint8ClampedArray(100 * 100 * 4),
    });
    expect(res.items).toEqual([]);
    expect(res.detectedRows).toBe(0);
    expect(res.scannedCells).toBe(0);
  });

  it('merges duplicate items across overlapping screenshots by lowest distance', () => {
    const merged = mergeCollectibleRecognitions([
      {
        items: [
          {
            id: 'Human Genome Mapping',
            nameZh: '人类基因图谱',
            rarity: 'Legend',
            stars: 3,
            maxStars: 10,
            distance: 0.21,
            confidence: 0.72,
          },
        ],
        detectedRows: 5,
        scannedCells: 20,
        skippedLowRarity: 0,
        imageWidth: 444,
        imageHeight: 960,
      },
      {
        items: [
          {
            id: 'Human Genome Mapping',
            nameZh: '人类基因图谱',
            rarity: 'Legend',
            stars: 3,
            maxStars: 10,
            distance: 0.1368,
            confidence: 0.94,
          },
        ],
        detectedRows: 5,
        scannedCells: 20,
        skippedLowRarity: 0,
        imageWidth: 444,
        imageHeight: 960,
      },
    ]);
    expect(merged.items).toHaveLength(1);
    expect(merged.items[0].distance).toBe(0.1368);
    expect(merged.items[0].sourceImageIndex).toBe(1);
    expect(merged.matchedImages).toBe(2);
    expect(merged.totalScannedCells).toBe(40);
  });
});
