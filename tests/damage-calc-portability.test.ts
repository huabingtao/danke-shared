import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACTIVE_SKILLS,
  DAMAGE_CALC_ICONS,
  DAMAGE_CALC_TIER_ICONS,
  DEFAULT_COMBAT_CONTEXT,
  EE_BOSS_OPTIONS,
  PASSIVE_SKILLS,
  SIO_SLOT_DISPLAY_ORDER,
  SIO_SLOT_ORDER,
  SLOT_TRANSMUTE_CONDITIONS,
  TRANSMUTE_EFFECTS,
  WHITELISTED_GEARS,
  buildResultStatRows,
  createDefaultLoadout,
  evaluateLoadout,
  getActiveSkillIconPath,
  getPassiveSkillIconPath,
  getTechModeIconPath,
  nowMs,
  resolveDamageCalcGearIconPath,
  runGearCoreOptimizer,
  type WhitelistedGearId,
} from '../src/domains/damage-calc';

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('damage-calc runtime portability', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('nowMs falls back to Date.now when global performance is unavailable or null', () => {
    vi.stubGlobal('performance', undefined);
    const tsUndefined = nowMs();
    expect(typeof tsUndefined).toBe('number');
    expect(tsUndefined).toBeGreaterThan(0);

    vi.stubGlobal('performance', null);
    const tsNull = nowMs();
    expect(typeof tsNull).toBe('number');
    expect(tsNull).toBeGreaterThan(0);
  });

  it('runGearCoreOptimizer completes cleanly when global performance is undefined', () => {
    vi.stubGlobal('performance', undefined);
    const res = runGearCoreOptimizer({
      currentLoadout: createDefaultLoadout(),
      budget: {
        relicCores: 20,
        transmuteCores: 0,
        eCores: 99999,
        vCores: 99999,
        cCores: 99999,
      },
      topN: 2,
      generateCurve: false,
    });
    expect(res.topBuilds.length).toBeGreaterThan(0);
    expect(res.stats.mode).toBe('local');
    expect(res.stats.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it('shares a single canonical slot display order reference across exports', () => {
    expect(SIO_SLOT_DISPLAY_ORDER).toBe(SIO_SLOT_ORDER);
  });

  it('uses canonical /game-assets/ paths for all damage-calc icons', () => {
    const collected: string[] = [
      ...Object.values(DAMAGE_CALC_ICONS),
      ...Object.values(DAMAGE_CALC_TIER_ICONS),
      ...Object.values(WHITELISTED_GEARS).map((g) => g.iconUrl),
      ...EE_BOSS_OPTIONS.flatMap((b) => (b.icon ? [b.icon] : [])),
      ...TRANSMUTE_EFFECTS.map((e) => e.icon),
      ...Object.values(SLOT_TRANSMUTE_CONDITIONS).flatMap((list) =>
        (list ?? []).map((c) => c.icon)
      ),
    ];

    for (const gearId of Object.keys(WHITELISTED_GEARS) as WhitelistedGearId[]) {
      collected.push(resolveDamageCalcGearIconPath(gearId, 0));
    }
    for (const stars of [0, 9, 18, 27, 36, 45, 54]) {
      collected.push(resolveDamageCalcGearIconPath('Twin Lance', stars));
    }

    const loadout = createDefaultLoadout();
    const breakdown = evaluateLoadout(loadout, DEFAULT_COMBAT_CONTEXT);
    for (const row of buildResultStatRows(breakdown.finalStats, loadout)) {
      collected.push(row.icon);
    }

    expect(collected.length).toBeGreaterThan(40);
    for (const iconPath of collected) {
      expect(iconPath).toMatch(/^\/game-assets\/.+\.png$/);
      expect(iconPath).not.toContain('.webp');
      expect(iconPath).not.toContain('/sio-icons/');
      expect(iconPath).not.toContain('/wiki-assets/');
    }
  });

  it('resolves all 16 tech modes, 16 active skills, 5 passive skills and resonanceChip to real PNGs on disk', () => {
    const assetsPublicRoot = resolve(__dirname, '../../danke-assets/public');
    const paths = new Set<string>([DAMAGE_CALC_ICONS.resonanceChip]);
    for (const mode of ACTIVE_SKILLS) {
      paths.add(getTechModeIconPath(mode));
      paths.add(getActiveSkillIconPath(mode));
    }
    for (const passive of PASSIVE_SKILLS) {
      paths.add(getPassiveSkillIconPath(passive));
    }
    for (const iconPath of paths) {
      expect(iconPath).toMatch(/^\/game-assets\/.+\.png$/);
      const diskPath = join(assetsPublicRoot, iconPath);
      const buf = readFileSync(diskPath);
      expect(buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);
    }
  });

  it('contains no browser, Next.js, or Taro runtime dependencies in shared source', () => {
    const domainRoot = resolve(__dirname, '../src/domains/damage-calc');
    const files = collectTsFiles(domainRoot);
    expect(files.length).toBeGreaterThan(0);

    const forbidden = /\bwindow\b|localStorage|\bfetch\(|from\s+['"]next|@tarojs\//;
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      expect(content, `${file} should remain runtime-agnostic`).not.toMatch(forbidden);
    }
  });
});
