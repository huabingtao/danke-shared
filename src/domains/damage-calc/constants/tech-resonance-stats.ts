/**
 * 《弹壳特攻队》科技配件技能直伤公式与谐振/过载 DPS 系数表 (16 形态全量)
 * 1:1 复刻 sio-tools.exp0.dev mod 704548 (RESONANCE_STATS) + mod 102944 (modeKind / getter / overload)
 */

import { SKILL_TO_POOL_INDEX } from './sio-database';
import {
  TECH_COLLECTIBLE_SETS,
  type TechMainRarity,
  type TechModeId,
} from './tech-database';

export interface ResonanceStatOffset {
  mult?: number;
  h1?: number;
  h2?: number;
  h3?: number;
  h4?: number;
  h5?: number;
}

export type ResonanceDpsGetter = (
  pools: Float64Array,
  isEternal: number,
  h1: number,
  h2: number,
  h3: number,
  h4: number,
  h5: number
) => number;

export interface TechResonanceSetDef {
  collectibles: readonly string[];
  stars: {
    gold?: Record<number, ResonanceStatOffset>;
    red?: Record<number, ResonanceStatOffset>;
    goldEach?: Record<number, ResonanceStatOffset>;
    redEach?: Record<number, ResonanceStatOffset>;
    total?: Record<number, ResonanceStatOffset>;
  };
}

export interface TechResonanceStatDef {
  /** 1 = Drone, 2 = Soccer Mode, 0 = 其余形态 (对应 mod 102944 modeKind) */
  modeKind: 0 | 1 | 2;
  rarity: Record<TechMainRarity, number>;
  /** 阶梯绝对值/公式函数映射（非累加；floor 查找） */
  resonance: Record<number, number | ResonanceDpsGetter>;
  /** 过载增量偏移映射（Lv 0..18 累加；Drone Mode Lv 0 为 { h3: -1, h4: -1 }） */
  overload?: Record<number, ResonanceStatOffset>;
  /** 收藏品星级阶梯偏移（注意此处为阶梯 floor 查找，非累加） */
  collectibles?: Record<string, { stars: Record<number, ResonanceStatOffset> }>;
  sets?: Record<string, TechResonanceSetDef>;
}

const droneModeBaseFormula = (
  _pools: Float64Array,
  isEternal: number,
  h1: number,
  h2: number,
  h3: number,
  h4: number,
  h5: number
): number => 32.3 * h5 * (5 * h1 + 0.26034 * h3 * h4) * (h2 + (isEternal ? 1.255 : 1));

function makeForcefieldGetter(baseA: number, bTerm: number): ResonanceDpsGetter {
  return (_pools, _isEternal, h1, h2, h3) => {
    const A = baseA + h1 - 1;
    const extra = bTerm > 0 ? (2.5 * A * h2 * bTerm) / 3 : 0;
    return (
      (h3 * (2.5 * A * h2 * 6 + extra + 1.5 * A * h2 * 6 + (2.5 * A * h2 * 12) / 10)) / 27
    );
  };
}

const DRILL_SHOT_TIME = 2.4 / 0.9;
function makeDrillShotGetter(
  i: number,
  l: number,
  r: number,
  s: number,
  o: number,
  n: number
): ResonanceDpsGetter {
  return (_pools, isEternal, h1, h2, h3, h4, h5) => {
    const E = h1 + i;
    const T = h2 + l;
    const R = h4 + r;
    const C = h5 * h3;
    const main =
      (31.5 * (isEternal ? 2 : 1) * C * (E + 0.9 * s) * (1 + (o - 1) * 0.95) * 0.95) / 0.57;
    const sub =
      (6.3 * T * C * (1 + ((isEternal ? 10 : 1) + n - 2) * 0.95) * 0.95) / 0.57;
    const extra = (39.06 * R * h3) / 0.6;
    const eternalTail = isEternal ? (60.48 * h3 * 3) / DRILL_SHOT_TIME : 0;
    return main + sub + extra + eternalTail;
  };
}

const ROCKET_MODE_DENOM = 20 / 3 + 17 / 3 + 16 / 3 + 33.5 / 3 + 4.5;
function makeRocketModeGetter(
  baseM1: number,
  baseM2: number,
  c1: number,
  c2: number,
  c3: number
): ResonanceDpsGetter {
  return (_pools, _isEternal, h1, h2, h3) => {
    const m1 = baseM1 + h1 - 1;
    const m2 = baseM2 + h2 - 1;
    return (
      (h3 * ((20 * m1) / 3 + (17 * m1) / 3 + (c1 * m2) / 3 + (c2 * m2) / 3 + (c3 * m2) / 3)) /
      ROCKET_MODE_DENOM
    );
  };
}

const LIGHTNING_EC_IDX = SKILL_TO_POOL_INDEX['Lightning Mode']['Energy Cube'];
function makeLightningGetter(t: number, s: number, o: number): ResonanceDpsGetter {
  const twoThirds = 2 / 3;
  const oneThird = 1 / 3;
  return (pools, isEternal, h1, h2, h3) => {
    const d = h1 + t;
    const g = h2 + s;
    const D = 1 + o;
    const R = isEternal ? 2 : 1;
    const E = pools[LIGHTNING_EC_IDX];
    const T = E / (1.578 * E + 2.92);
    pools[LIGHTNING_EC_IDX] = T;
    return (
      (90 * d * (0.9 * g + 0.1) * (2 + twoThirds * R + D + oneThird * R * D) +
        90 * d * h3 * 2.7 +
        1.8 * d * 4.5) *
      T
    );
  };
}

function makeBoomerangGetter(kTerm: number, dOffset: number): ResonanceDpsGetter {
  return (_pools, _isEternal, h1, h2, h3) =>
    (((24 + 12 * h3 * (kTerm + h2 - 1) + 240) / 5) * (h1 + dOffset)) / 86.4;
}

const LASER_S = 1 / 7.03;
const LASER_CAP = 1 / 4.53 / LASER_S;
const LASER_AT_IDX = SKILL_TO_POOL_INDEX['Laser Mode']['Ammo Thruster'];
const LASER_EB_IDX = SKILL_TO_POOL_INDEX['Laser Mode']['Exo Bracer'];
const LASER_HF_IDX = SKILL_TO_POOL_INDEX['Laser Mode']['HE Fuel'];
const LASER_EC_IDX = SKILL_TO_POOL_INDEX['Laser Mode']['Energy Cube'];

function evalLaserMode(
  pools: Float64Array,
  isEternal: number,
  h1: number,
  h2: number,
  h3: number
): number {
  const r = isEternal ? 1.1 : 1;
  const n = pools[LASER_EC_IDX];
  const D = pools[LASER_AT_IDX] - 1;
  const E = pools[LASER_EB_IDX] - 1;
  const T = pools[LASER_HF_IDX] - 1;
  const R = 641.68 * r * (h1 + r) * LASER_S;
  const C = 237.44 * r * h2 * LASER_S;
  const h = R + C;
  const k = 6 * 15.59 * h3 * LASER_S + 89 * isEternal * LASER_S;
  const u = 1 / (h + k);
  const y = 1 / (1 + D);
  const v = 1 + 0.25 * T;
  pools[LASER_EB_IDX] = ((1 / (1 + 0.8 * E)) * h + k) * u;
  pools[LASER_AT_IDX] = (h * y + k) * u;
  pools[LASER_HF_IDX] = (h * v + k) * u;
  const L = y * v;
  const p = R * L * (1 / (1 + E)) + C * L * (1 / (1 + 0.6 * E)) + k;
  const capped = Math.min(n, LASER_CAP);
  pools[LASER_EC_IDX] = capped;
  return p * capped;
}

function makeLaserGetter(d1: number, d2: number, d3: number): ResonanceDpsGetter {
  return (pools, isEternal, h1, h2, h3) =>
    evalLaserMode(pools, isEternal, h1 + d1, h2 + d2, h3 + d3);
}

const BRICK_E = 1 / 2.034;
const BRICK_T = 1 / 1.04 / BRICK_E;
const BRICK_R = 1 / 1.015;
const BRICK_EC_IDX = SKILL_TO_POOL_INDEX['Brick Mode']['Energy Cube'];

function evalBrickMode(
  pools: Float64Array,
  isEternal: number,
  h1: number,
  h2: number,
  h3: number,
  h4: number,
  h5: number
): number {
  const o = pools[BRICK_EC_IDX];
  const n = 0.4 * (8 + 2 * isEternal);
  const c = n < 3 ? n : 3;
  const m =
    (6 * (1 + 1.72 * isEternal + h1 - 1) * n +
      4.525 * h5 * n +
      4.163 * h2 * c +
      2.772 * h3 * c) *
    BRICK_E;
  const d = 6.9 * h4 * BRICK_R;
  const g = m * Math.min(o, BRICK_T) + d;
  pools[BRICK_EC_IDX] = g / (m + d);
  return g;
}

function makeBrickGetter(d1: number, d2: number, d3: number, d4: number): ResonanceDpsGetter {
  return (pools, isEternal, h1, h2, h3, h4, h5) =>
    evalBrickMode(pools, isEternal, h1 + d1, h2 + d2, h3 + d3, h4 + d4, h5);
}

const MOLOTOV_K = 1 / 8.034;
const MOLOTOV_U = 1 / 6.022 / MOLOTOV_K;
const MOLOTOV_V = 70.2 / 1.015;
const MOLOTOV_EC_IDX = SKILL_TO_POOL_INDEX['Molotov Mode']['Energy Cube'];

function evalMolotovMode(
  pools: Float64Array,
  h1: number,
  h2: number,
  h3: number,
  h4: number
): number {
  const r = pools[MOLOTOV_EC_IDX];
  const s = (72 * h1 * 10 + 100 * h2 * h3) * MOLOTOV_K;
  const o = MOLOTOV_V * h4;
  const n = s * Math.min(r, MOLOTOV_U) + o;
  pools[MOLOTOV_EC_IDX] = n / (s + o);
  return n;
}

function makeMolotovGetter(d1: number, d2: number, d3: number): ResonanceDpsGetter {
  return (pools, _isEternal, h1, h2, h3, h4) =>
    evalMolotovMode(pools, h1 + d1, h2 + d2, h3 + d3, h4);
}

/**
 * 1:1 复刻 mod 704548 RESONANCE_STATS_RAW 全部 16 形态数据与函数
 */
export const RESONANCE_STATS: Record<TechModeId, TechResonanceStatDef> = {
  Drone: {
    modeKind: 1,
    rarity: { Legend: 335, Eternal: 335 * 1.1 },
    resonance: {
      0: 1,
      100: 1.0421,
      200: 1.0532,
      300: 1.14,
      450: 1.1834,
      600: 1.211,
      900: 1.2544,
      1200: 1.2875,
      1650: 1.3222,
      2100: 1.4093,
      2550: 1.5655,
      3000: 1.7686,
      4500: 1.9371,
      6000: 2.0282,
      7500: 2.1001,
      9000: 2.2302,
    },
    collectibles: {
      'Instellar Transition Matrix Design': {
        stars: {
          3: { h1: 0.05 },
          5: { h2: 0.05 },
          10: { h1: 0.15, h2: 0.15 },
        },
      },
      'Dark Matter Construct': {
        stars: { 3: { h2: 0.05 }, 5: { h2: 0.15 }, 10: { h2: 0.3 } },
      },
      'Hydraulic Flipper': {
        stars: {
          3: { h2: 0.03 },
          5: { h1: 0.03 },
          10: { h1: 0.08, h2: 0.08 },
        },
      },
    },
  },
  Molotov: {
    modeKind: 0,
    rarity: { Legend: 1.2 * 12, Eternal: 20.88 },
    resonance: {
      0: 1,
      100: 1.315,
      200: 1.3173,
      300: 1.4868,
      450: 1.5736,
      600: 1.706,
      900: 1.8706,
      1200: 2.1666,
      1650: 2.17,
      2100: 2.532,
      2550: 2.6818,
      3000: 2.9407,
      4500: 3.3775,
      6000: 3.5608,
      7500: 4.1119,
      9000: 4.2607,
    },
    collectibles: {
      'Mystical Halo': {
        stars: { 0: { mult: 0 }, 3: { mult: 0.1 }, 10: { mult: 0.25 } },
      },
      'Cyber Totem': {
        stars: { 0: { mult: 1 }, 3: { mult: 1.2 }, 10: { mult: 1.6 } },
      },
    },
  },
  Drill: {
    modeKind: 0,
    rarity: { Legend: 52, Eternal: 130 },
    resonance: {},
    collectibles: {
      'Eye of True Vision': {
        stars: { 0: { mult: 0 }, 3: { mult: 0.15 }, 5: { mult: 0.3 }, 10: { mult: 0.6 } },
      },
      'Aquarius Starlight': {
        stars: { 0: { mult: 0 }, 3: { mult: 0.02 }, 5: { mult: 0.04 }, 10: { mult: 0.08 } },
      },
      'Wildfire Furnace': {
        stars: { 0: { mult: 0 }, 3: { mult: 0.06 }, 5: { mult: 0.12 }, 10: { mult: 0.24 } },
      },
    },
  },
  Rocket: {
    modeKind: 0,
    rarity: { Legend: 30, Eternal: 45 },
    resonance: {
      0: 1,
      100: 1.0912,
      200: 1.1594,
      300: 1.3249,
      450: 1.4667,
      600: 1.6135,
      900: 1.7633,
      1200: 1.9409,
      1650: 2.1031,
      2100: 2.2733,
      2550: 2.4555,
      3000: 2.6746,
      4500: 2.751,
      6000: 2.9992,
      7500: 3.1767,
      9000: 3.3298,
    },
    collectibles: {
      'Super Circuit Board': {
        stars: { 0: { mult: 0 }, 3: { mult: 0.25 }, 5: { mult: 0.3125 }, 10: { mult: 0.96875 } },
      },
      'Life Hourglass': {
        stars: { 0: { mult: 0 }, 3: { mult: 0.1 }, 5: { mult: 0.25 }, 10: { mult: 0.45 } },
      },
    },
  },
  'Durian Mode': {
    modeKind: 0,
    rarity: {
      Legend: 24.34,
      Eternal: 6 * 1.2 * 12 + 17.28 + 17.28 + 1.2 * 18 + 0.68,
    },
    resonance: {
      0: 1,
      100: 1.034627199,
      200: 1.072326166,
      300: 1.153652723,
      450: 2.218604468,
      600: 1.874685674,
      900: 2.307369785,
      1200: 2.340983189,
      1650: 2.438524155,
      3000: 2.588885563,
      6000: 2.646225691,
      7500: 2.73425976,
      9000: 2.822293829,
      10500: 2.910327897,
      12000: 2.965054231,
      13500: 3.250155599,
      15000: 3.294923122,
    },
    overload: {},
    collectibles: {
      'Pyrocore Orb': {
        stars: { 0: { mult: 0 }, 3: { mult: 0.1 }, 5: { mult: 0.23 }, 10: { mult: 0.23 + 0.2 } },
      },
    },
    sets: {
      'Close to Creation': {
        collectibles: TECH_COLLECTIBLE_SETS['Close to Creation'],
        stars: {
          goldEach: { 3: { mult: 1.1 * 0.04 } },
          redEach: { 3: { mult: 1 } },
          total: { 25: { mult: 1 } },
        },
      },
    },
  },
  'Soccer Mode': {
    modeKind: 2,
    rarity: {
      Legend: 370 / 4.5,
      Eternal: 400 / 4.5 + 200 / 4.5,
    },
    resonance: {
      0: 1,
      300: 1.371925,
      900: 1.74385,
      7500: 2.115775,
    },
    overload: { 1: {} },
    collectibles: {},
    sets: {
      'Open Void Gate': {
        collectibles: TECH_COLLECTIBLE_SETS['Open Void Gate'],
        stars: {
          goldEach: { 3: { h1: 3.5 / 4.5 / (2.5 / 4.5) - 1 } },
          redEach: { 3: { mult: 0.3 } },
          total: { 25: { mult: 0.45 } },
        },
      },
    },
  },
  'Drone Mode': {
    modeKind: 0,
    rarity: { Legend: 1, Eternal: 1 },
    resonance: {
      0: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 0, h2 + 0, h3 + 0, h4 + 0, h5),
      450: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 0, h2 + 0, h3 + 1, h4 + 2, h5),
      600: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 0, h2 + 0.1, h3 + 1, h4 + 2, h5),
      900: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 0.3, h2 + 0.1, h3 + 1, h4 + 2, h5),
      1650: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 0.3, h2 + 0.2, h3 + 1, h4 + 2, h5),
      3000: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 0.6, h2 + 0.2, h3 + 1, h4 + 2, h5),
      4500: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 0.6, h2 + 0.25, h3 + 1, h4 + 2, h5),
      6000: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 0.9, h2 + 0.25, h3 + 1, h4 + 2, h5),
      9000: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 1.2, h2 + 0.25, h3 + 1, h4 + 2, h5),
      12000: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 1.5, h2 + 0.25, h3 + 1, h4 + 2, h5),
      13500: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 1.5, h2 + 0.3, h3 + 1, h4 + 2, h5),
      15000: (pools, e, h1, h2, h3, h4, h5) => droneModeBaseFormula(pools, e, h1 + 1.8, h2 + 0.35, h3 + 2, h4 + 2, h5),
    },
    overload: {
      0: { h3: -1, h4: -1 },
      1: { h1: 0.1 },
      3: { h3: 1 },
      4: { h1: 0.2 },
      6: { h4: 1 },
      7: { h1: 0.3 },
      9: { h3: 2 },
      10: { h1: 0.4 },
      12: { h5: 0.05, h3: 1 },
      13: { h1: 0.5 },
      15: { h5: 0.05, h4: 1 },
      16: { h1: 0.6 },
      18: { h5: 0.1, h3: 1 },
    },
    sets: {
      'Transgalactic Tentacle': {
        collectibles: TECH_COLLECTIBLE_SETS['Transgalactic Tentacle'],
        stars: {
          gold: { 10: { h1: 0.05, h2: 0.05 }, 20: { h1: 0.05, h2: 0.05 } },
          red: { 10: { h1: 0.1, h2: 0.1 }, 20: { h1: 0.1, h2: 0.1 } },
        },
      },
    },
    collectibles: {
      'Dark Matter Construct': {
        stars: { 3: { h1: 0.05 }, 5: { h1: 0.15 }, 10: { h1: 0.3 } },
      },
    },
  },
  'Forcefield Mode': {
    modeKind: 0,
    rarity: { Legend: 24, Eternal: 27 },
    resonance: {
      0: makeForcefieldGetter(1, 0),
      100: makeForcefieldGetter(7.6, 0),
      450: makeForcefieldGetter(8.6, 0),
      1200: makeForcefieldGetter(8.6, 1.05),
      1650: makeForcefieldGetter(9.1, 1.05),
      4500: makeForcefieldGetter(9.1, 1.1),
      6000: makeForcefieldGetter(9.6, 1.1),
      9000: makeForcefieldGetter(9.6, 1.2),
      10500: makeForcefieldGetter(11.1, 1.2),
      13500: makeForcefieldGetter(11.1, 1.5),
    },
    overload: {
      1: { h3: 0.1 },
      3: { h1: 0.1 },
      4: { h3: 0.2 },
      6: { h1: 0.2 },
      7: { h3: 0.3 },
      9: { h1: 0.3 },
      10: { h3: 0.4 },
      12: { h1: 0.5 },
      13: { h3: 0.6 },
      15: { h1: 0.7 },
      16: { h3: 0.8 },
      18: { h1: 0.8 },
    },
    sets: {
      'Impression Idols': {
        collectibles: TECH_COLLECTIBLE_SETS['Impression Idols'],
        stars: {
          gold: { 10: { h1: 0.21 }, 20: { h1: 0.21 } },
          red: { 10: { h1: 0.21, h2: 0.25 }, 20: { h1: 0.21 } },
        },
      },
    },
  },
  'Drill Shot Mode': {
    modeKind: 0,
    rarity: { Legend: 1, Eternal: 1 },
    resonance: {
      0: makeDrillShotGetter(0, 0, 0, 0, 1, 1),
      100: makeDrillShotGetter(0.18, 0, 0, 0, 1, 1),
      200: makeDrillShotGetter(0.18, 0, 0, 0, 1, 1),
      300: makeDrillShotGetter(0.18, 0.18, 0, 0, 1, 1),
      450: makeDrillShotGetter(0.18, 0.18, 0, 0, 1, 1),
      600: makeDrillShotGetter(0.18, 0.18, 0.4, 0, 1, 1),
      900: makeDrillShotGetter(0.18, 0.18, 0.4, 0, 1, 1),
      1200: makeDrillShotGetter(0.18, 0.18, 0.4, 0.18, 1, 1),
      2100: makeDrillShotGetter(0.18, 0.18, 0.4, 0.18, 1.15, 1),
      3000: makeDrillShotGetter(0.18, 0.18, 0.4, 0.18, 1.15, 1.6),
      6000: makeDrillShotGetter(0.18, 0.18, 0.7, 0.18, 1.15, 1.6),
      9000: makeDrillShotGetter(0.18, 0.18, 0.7, 0.18, 1.15, 1.6),
      12000: makeDrillShotGetter(0.18, 0.78, 0.7, 0.18, 1.15, 1.6),
      13500: makeDrillShotGetter(0.18, 0.78, 0.7, 0.18, 1.15, 1.6),
      15000: makeDrillShotGetter(0.18, 0.78, 0.7, 0.18, 1.6, 1.6),
    },
    overload: {
      1: { h1: 0.4 },
      3: { h2: 0.4 },
      4: { h3: 0.1 },
      6: { h1: 0.9 },
      7: { h2: 0.9 },
      9: { h3: 0.2 },
      10: { h1: 1.3 },
      12: { h2: 1.3 },
      13: { h3: 0.3 },
      15: { h1: 1.8 },
      16: { h2: 1.8 },
      18: { h3: 0.4 },
    },
    sets: {
      'Multiverse Perspective': {
        collectibles: TECH_COLLECTIBLE_SETS['Multiverse Perspective'],
        stars: {
          gold: {
            10: { h1: 0.1, h2: 0.1, h4: 0.15 },
            20: { h1: 0.18, h2: 0.18, h4: 0.25 },
          },
          red: {
            10: { h1: 0.18, h2: 0.18, h4: 0.25 },
            20: { h1: 0.25, h2: 0.25, h4: 0.35 },
          },
        },
      },
    },
    collectibles: {
      'Aquarius Starlight': {
        stars: { 0: { h5: 0 }, 3: { h5: 0.02 }, 5: { h5: 0.04 }, 10: { h5: 0.08 } },
      },
    },
  },
  'Rocket Mode': {
    modeKind: 0,
    rarity: {
      Legend: 20 / 3 + 17 / 3 + 16 / 3 + 33.5 / 3,
      Eternal: 20 / 3 + 17 / 3 + 16 / 3 + 33.5 / 3 + 4.5,
    },
    resonance: {
      0: makeRocketModeGetter(1, 1, 16, 33.5, 13.5),
      100: makeRocketModeGetter(1.5, 1, 16, 33.5, 13.5),
      450: makeRocketModeGetter(1.5, 1.1, 1.6 * 14, 46.9, 40.5),
      2100: makeRocketModeGetter(1.5, 1.1, 28.8, 6.7 * 9, 67.5),
      6000: makeRocketModeGetter(2.1, 1.1, 28.8, 6.7 * 9, 67.5),
      15000: makeRocketModeGetter(2.7, 1.35, 28.8, 6.7 * 9, 67.5),
    },
    overload: {
      1: { h1: 0.5 },
      3: { h2: 0.5 },
      4: { h3: 0.3 },
      6: { h1: 1 },
      7: { h2: 1 },
      9: { h3: 0.5 },
      10: { h1: 1.5 },
      12: { h2: 1.5 },
      13: { h3: 0.7 },
      15: { h1: 2 },
      16: { h2: 2 },
      18: { h3: 0.9 },
    },
    sets: {
      'Hyperrift Tech': {
        collectibles: TECH_COLLECTIBLE_SETS['Hyperrift Tech'],
        stars: {
          gold: { 10: { h1: 0.24 }, 20: { h1: 0.48 } },
          red: { 10: { h1: 0.36 }, 20: { h2: 0.25 } },
        },
      },
    },
  },
  'Lightning Mode': {
    modeKind: 0,
    rarity: { Legend: 1, Eternal: 1 },
    resonance: {
      0: makeLightningGetter(0, 0, 0),
      100: makeLightningGetter(0.1, 0, 0),
      300: makeLightningGetter(0.1, 0.14, 0),
      600: makeLightningGetter(0.1, 0.14, 0.36),
      900: makeLightningGetter(0.1, 0.14, 0.36),
      1200: makeLightningGetter(0.16, 0.14, 0.36),
      2100: makeLightningGetter(0.16, 0.24, 0.36),
      3000: makeLightningGetter(0.21, 0.24, 0.36),
      4500: makeLightningGetter(0.21, 0.24, 0.36),
      6000: makeLightningGetter(0.21, 0.24, 0.61),
      7500: makeLightningGetter(0.21, 0.24, 0.61),
      10500: makeLightningGetter(0.41, 0.24, 0.61),
      12000: makeLightningGetter(0.41, 0.24, 0.61),
      13500: makeLightningGetter(0.41, 0.54, 0.61),
      15000: makeLightningGetter(0.41, 0.54, 0.61),
    },
    overload: {
      1: { h2: 0.2 },
      3: { h1: 0.2 },
      4: { h3: 0.5 },
      6: { h2: 0.6 },
      7: { h1: 0.4 },
      9: { h3: 1 },
      10: { h2: 1 },
      12: { h1: 0.6 },
      13: { h3: 1.5 },
      15: { h1: 0.8 },
      16: { h2: 1.5 },
      18: { h1: 1 },
    },
    sets: {
      "Rewriting the Stars' Memories": {
        collectibles: TECH_COLLECTIBLE_SETS["Rewriting the Stars' Memories"],
        stars: {
          gold: { 10: { h1: 0.09 }, 20: { h1: 0.09 } },
          red: { 10: { h1: 0.09 }, 20: { h1: 0.17 } },
        },
      },
    },
    collectibles: {
      'Pisces Starlight': {
        stars: { 0: { h1: 0 }, 3: { h1: 0.02 }, 5: { h1: 0.04 }, 10: { h1: 0.07 } },
      },
    },
  },
  'Boomerang Mode': {
    modeKind: 0,
    rarity: { Legend: 38.4, Eternal: 86.4 },
    resonance: {
      0: makeBoomerangGetter(14, 0),
      100: makeBoomerangGetter(17, 0),
      300: makeBoomerangGetter(17, 0.25),
      1650: makeBoomerangGetter(17, 0.45),
      4500: makeBoomerangGetter(17, 0.65),
      10500: makeBoomerangGetter(20, 0.65),
      13500: makeBoomerangGetter(20, 1.15),
    },
    overload: {
      1: { h3: 0.1 },
      3: { h2: 3 },
      4: { h1: 0.2 },
      6: { h3: 0.2 },
      7: { h2: 3 },
      9: { h1: 0.3 },
      10: { h3: 0.3 },
      12: { h2: 3 },
      13: { h1: 0.4 },
      15: { h3: 0.4 },
      16: { h2: 3 },
      18: { h1: 0.5 },
    },
    sets: {
      Goldfinger: {
        collectibles: TECH_COLLECTIBLE_SETS.Goldfinger,
        stars: { gold: { 20: { h1: 0.3 } } },
      },
    },
  },
  'Guardian Mode': {
    modeKind: 0,
    rarity: { Legend: 1, Eternal: 1 },
    resonance: { 0: 1 },
    overload: {
      1: {},
      3: {},
      4: {},
      6: {},
      7: {},
      9: {},
      10: {},
      12: {},
      13: {},
      15: {},
      16: {},
      18: {},
    },
  },
  'Laser Mode': {
    modeKind: 0,
    rarity: { Legend: 1, Eternal: 1 },
    resonance: {
      0: makeLaserGetter(1, 0, 0),
      100: makeLaserGetter(1, 1, 0),
      200: makeLaserGetter(1, 1, 1),
      1200: makeLaserGetter(1, 1.25, 1),
      1650: makeLaserGetter(1, 1.25, 1.25),
      2100: makeLaserGetter(1.15, 1.25, 1.25),
      2550: makeLaserGetter(1.15, 1.5, 1.25),
      4500: makeLaserGetter(1.15, 1.5, 1.5),
      7500: makeLaserGetter(1.3, 1.5, 1.5),
      10500: makeLaserGetter(1.3, 1.5, 2.3),
      13500: makeLaserGetter(1.665, 1.5, 2.3),
    },
    overload: {
      1: { h3: 0.5, h2: 0.5 },
      2: {},
      3: { h1: 0.5 },
      4: { mult: 0.2 },
      5: {},
      6: { h3: 0.5, h1: 0.5 },
      7: { h2: 0.5, h1: 0.5 },
      8: {},
      9: { mult: 0.25 },
      10: { h3: 1, h2: 1 },
      11: {},
      12: { h1: 1 },
      13: { h3: 1, mult: 0.15 },
      14: {},
      15: { h2: 1, mult: 0.15 },
      16: { h1: 0.8, mult: 0.15 },
      17: {},
      18: { mult: 0.3 },
    },
    sets: {
      'Try all possibilities': {
        collectibles: TECH_COLLECTIBLE_SETS['Try all possibilities'],
        stars: { red: { 10: { mult: 0.04 } } },
      },
    },
  },
  'Brick Mode': {
    modeKind: 0,
    rarity: { Legend: 1, Eternal: 1 },
    resonance: {
      0: makeBrickGetter(0, -1, -1, -1),
      100: makeBrickGetter(0, 0, -1, -1),
      300: makeBrickGetter(0, 0, -1, 0),
      600: makeBrickGetter(0, 1, -1, 0),
      900: makeBrickGetter(0, 1, -1, 1),
      1200: makeBrickGetter(0, 1, 0, 1),
      1650: makeBrickGetter(0, 1.35, 0, 1),
      2100: makeBrickGetter(0, 1.35, 0, 1.5),
      2550: makeBrickGetter(0, 1.35, 0.5, 1.5),
      3000: makeBrickGetter(0, 1.35, 0.5, 2),
      6000: makeBrickGetter(0, 2, 0.5, 2),
      9000: makeBrickGetter(0, 2, 1.5, 2),
      10500: makeBrickGetter(0.7, 2, 1.5, 2),
      13500: makeBrickGetter(0.7, 5.65, 1.5, 2),
    },
    overload: {
      1: { h5: 0.4 },
      3: { h1: 0.4 },
      4: { mult: 0.1, h2: 0.5, h3: 0.5 },
      6: { mult: 0.1, h5: 0.6 },
      7: { h1: 0.6, mult: 0.1 },
      9: { mult: 0.1, h2: 0.5, h4: 0.5 },
      10: { mult: 0.1, h5: 0.6 },
      12: { mult: 0.1, h3: 0.5, h4: 0.5 },
      13: { h1: 0.6, mult: 0.1 },
      15: { mult: 0.1, h2: 0.5, h3: 0.5, h4: 0.5 },
      16: { mult: 0.1, h5: 0.8 },
      18: { h1: 0.8, mult: 0.1 },
    },
    sets: {
      'Brewing Recipe': {
        collectibles: TECH_COLLECTIBLE_SETS['Brewing Recipe'],
        stars: {
          gold: { 10: { mult: 0.05 }, 20: { mult: 0.1 } },
          red: { 10: { mult: 0.05 }, 20: { mult: 0.1 } },
        },
      },
    },
  },
  'Molotov Mode': {
    modeKind: 0,
    rarity: { Legend: 1, Eternal: 1 },
    resonance: {
      0: makeMolotovGetter(0, 0, 0),
      300: makeMolotovGetter(0.142, 0, 0),
      900: makeMolotovGetter(0.284, 0, 0),
      1200: makeMolotovGetter(0.284, 0, 1),
      2550: makeMolotovGetter(0.374, 0, 1),
      4500: makeMolotovGetter(0.374, 0.2, 1),
      10500: makeMolotovGetter(0.6597, 0.2, 1),
      13500: makeMolotovGetter(0.9454, 0.2, 1),
    },
    overload: {
      1: { h2: 0.5 },
      3: { h4: 0.5 },
      4: { h1: 0.5 },
      6: { mult: 0.1 },
      7: { h2: 0.5, h4: 0.5 },
      9: { h1: 0.5 },
      10: { h2: 0.5, mult: 0.1 },
      12: { mult: 0.1, h4: 0.5 },
      13: { h1: 0.5, mult: 0.1 },
      15: { h2: 0.5, mult: 0.1 },
      16: { mult: 0.1, h4: 0.5 },
      18: { h1: 0.5, mult: 0.15 },
    },
  },
};

/**
 * 1:1 复刻 mod 102944 阶梯向下取整查找 (RESONANCE_STATS.resonance & collectibles.stars)
 */
export function lookupResonanceDpsStep<T>(
  stepMap: Record<number, T> | undefined,
  threshold: number
): T | undefined {
  if (!stepMap) return undefined;
  const nums = Object.keys(stepMap)
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const len = nums.length;
  if (len === 0 || threshold < nums[0]) return undefined;
  for (let i = len - 1; i >= 0; i--) {
    if (nums[i] <= threshold) {
      return stepMap[nums[i]];
    }
  }
  return undefined;
}

/**
 * 计算指定形态在过载等级 lv (0..18) 下的累计偏移 { mult, h1..h5 }
 */
export function getCumulativeResonanceOverload(
  mode: TechModeId,
  overloadLevel: number
): Required<ResonanceStatOffset> {
  const overloadMap = RESONANCE_STATS[mode]?.overload;
  const out: Required<ResonanceStatOffset> = {
    mult: 0,
    h1: 0,
    h2: 0,
    h3: 0,
    h4: 0,
    h5: 0,
  };
  if (!overloadMap) return out;

  const safeLv = Number.isFinite(overloadLevel) ? overloadLevel : 0;
  const clampedLv = Math.max(0, Math.min(18, Math.floor(safeLv)));
  for (const [k, delta] of Object.entries(overloadMap)) {
    const lv = Number(k);
    if (!Number.isFinite(lv) || lv > clampedLv || !delta) continue;
    out.mult += delta.mult ?? 0;
    out.h1 += delta.h1 ?? 0;
    out.h2 += delta.h2 ?? 0;
    out.h3 += delta.h3 ?? 0;
    out.h4 += delta.h4 ?? 0;
    out.h5 += delta.h5 ?? 0;
  }
  return out;
}
