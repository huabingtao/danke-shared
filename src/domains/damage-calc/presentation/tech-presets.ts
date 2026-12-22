import {
  ALL_TECH_PARTS,
  BASE_TECHS,
  LINKED_TECHS,
  PASSIVE_SKILLS,
  RESONANCE_CHIP_STEPS_NORMAL,
  RESONANCE_CHIP_STEPS_TWIN,
  TECH_PART_META,
  TWINBORN_TECHS,
  type ActiveSkillId,
  type PassiveSkillId,
  type TechModeId,
  type TechPartId,
  type TechSlotRarity,
  type TwinbornTechId,
} from '../constants/tech-database';
import {
  calcResonance,
  getLockedPassives,
  getOverloadLimitInfo,
  resolveAvailableActiveSkills,
} from '../engine/tech-eval';
import type { TechModeBound, TechOptimizedBuildResult } from '../optimizer/tech-stage2-skills';
import type { TechEntryConfig } from '../types/account-profile';

export type TechPresetKey = 'A' | 'B' | 'C' | 'D' | 'E';
export const TECH_PRESET_KEYS: readonly TechPresetKey[] = ['A', 'B', 'C', 'D', 'E'] as const;

export type TechPresetMap = Record<TechPartId, TechEntryConfig>;

export interface DamageCalcCollapsedState {
  equip: boolean;
  tech: boolean;
  skills: boolean;
  survivors?: boolean;
  matrix?: boolean;
  survivorRoster?: boolean;
  collectibles?: boolean;
  collectibleCustomSets?: boolean;
  collectibleRoster?: boolean;
  pets?: boolean;
  mounts?: boolean;
  guild?: boolean;
}

export interface TechOptConfigState {
  enabledForms: Record<string, boolean>;
  limitMode: 'basic' | 'advanced';
  bounds: Record<string, TechModeBound>;
  fodder: Record<Exclude<TechSlotRarity, 'None'>, number>;
  chips: number;
  activeSkillLimit: number;
  speedMode: 'fast' | 'normal';
  fodderStrategy: 'excess' | 'manual' | 'smart';
  reservedLegends: number;
  skillStates: Partial<Record<ActiveSkillId, 'enabled' | 'forced' | 'disabled'>>;
  lastResults: TechOptimizedBuildResult[];
}

function getMultFromChipSteps(isTwin: boolean, multChips: number): number {
  const steps = isTwin ? RESONANCE_CHIP_STEPS_TWIN : RESONANCE_CHIP_STEPS_NORMAL;
  for (let i = steps.length - 1; i >= 0; i--) {
    if (steps[i].chips <= multChips) return steps[i].mult;
  }
  return 1.0;
}

function makePart(
  techId: TechPartId,
  deployed: boolean,
  mode: TechModeId,
  rarity: 'Legend' | 'Eternal',
  slots: [TechSlotRarity, TechSlotRarity, TechSlotRarity],
  multChips: number,
  overload: number,
): TechEntryConfig {
  const isTwin = TECH_PART_META[techId].type === 'twin';
  const mult = getMultFromChipSteps(isTwin, multChips);
  const resonance = calcResonance(slots, mult);
  const maxOv = isTwin ? getOverloadLimitInfo(resonance).max : 0;
  return {
    deployed,
    mode,
    rarity,
    slots,
    multChips,
    manualAssist: true,
    resonance,
    overload: Math.min(maxOv, Math.max(0, overload)),
  };
}

export function createDefaultTechPreset(variant: TechPresetKey = 'A'): TechPresetMap {
  const preset: TechPresetMap = {
    'Energy Guidance System': makePart(
      'Energy Guidance System',
      true,
      'Drone Mode',
      'Eternal',
      ['Legend', 'Legend', 'Legend'],
      0,
      0,
    ),
    'Antimatter Maintainer': makePart(
      'Antimatter Maintainer',
      true,
      'Rocket Mode',
      'Legend',
      ['Legend', 'Legend', 'Epic3'],
      1,
      0,
    ),
    'Quantum Nanobot': makePart(
      'Quantum Nanobot',
      true,
      'Soccer Mode',
      'Legend',
      ['Legend', 'Legend', 'Legend'],
      0,
      0,
    ),
    'Phase Driver': makePart(
      'Phase Driver',
      true,
      'Lightning Mode',
      'Eternal',
      ['Eternal', 'Eternal', 'Eternal'],
      9,
      6,
    ),
    'Exo-radicator': makePart(
      'Exo-radicator',
      true,
      'Laser Mode',
      'Eternal',
      ['Eternal', 'Eternal', 'Legend2'],
      2,
      1,
    ),
    'Hi-Gravity Pulser': makePart(
      'Hi-Gravity Pulser',
      true,
      'Molotov Mode',
      'Legend',
      ['Eternal', 'Legend4', 'Legend'],
      2,
      0,
    ),
    'Energy Diffuser': makePart(
      'Energy Diffuser',
      false,
      'Molotov',
      'Legend',
      ['Legend', 'Legend', 'Legend'],
      0,
      0,
    ),
    'Hi-Maintainer': makePart(
      'Hi-Maintainer',
      false,
      'Rocket',
      'Legend',
      ['Legend', 'Legend', 'Legend'],
      0,
      0,
    ),
    'Precision Device': makePart(
      'Precision Device',
      false,
      'Drone',
      'Legend',
      ['Legend', 'Legend', 'Legend'],
      0,
      0,
    ),
    'Antimatter Generator': makePart(
      'Antimatter Generator',
      false,
      'Drill',
      'Legend',
      ['Legend', 'Legend', 'Legend'],
      0,
      0,
    ),
  };

  if (variant === 'B') {
    preset['Energy Guidance System'] = makePart(
      'Energy Guidance System',
      true,
      'Drone Mode',
      'Eternal',
      ['Eternal', 'Eternal', 'Legend2'],
      4,
      2,
    );
    preset['Phase Driver'] = makePart(
      'Phase Driver',
      true,
      'Lightning Mode',
      'Eternal',
      ['Eternal', 'Legend4', 'Legend'],
      4,
      2,
    );
  } else if (variant === 'C') {
    preset['Antimatter Maintainer'] = makePart(
      'Antimatter Maintainer',
      true,
      'Drill Shot Mode',
      'Legend',
      ['Eternal', 'Legend2', 'Legend'],
      2,
      0,
    );
  }

  return preset;
}

export function createDefaultTechPresets(): Record<TechPresetKey, TechPresetMap> {
  return {
    A: createDefaultTechPreset('A'),
    B: createDefaultTechPreset('B'),
    C: createDefaultTechPreset('C'),
    D: createDefaultTechPreset('D'),
    E: createDefaultTechPreset('E'),
  };
}

export function createDefaultSkillsState(techs: TechPresetMap): Record<string, boolean> {
  const skills: Record<string, boolean> = {
    'Drone Mode': Boolean(techs['Energy Guidance System']?.deployed),
    'Lightning Mode': Boolean(techs['Phase Driver']?.deployed),
    'Laser Mode': Boolean(techs['Exo-radicator']?.deployed),
    'Molotov Mode': Boolean(techs['Hi-Gravity Pulser']?.deployed),
    'Energy Cube': true,
    'HP Bullet': true,
    'Exo Bracer': false,
    'Ammo Thruster': false,
    'HE Fuel': true,
  };
  const locked = getLockedPassives(techs, skills);
  for (const p of locked) skills[p] = true;
  return skills;
}

export function createDefaultTechOptConfig(): TechOptConfigState {
  const enabledForms: Record<string, boolean> = {};
  const bounds: Record<string, TechModeBound> = {};
  for (const tw of TWINBORN_TECHS) {
    const modes = TECH_PART_META[tw].modes;
    modes.forEach((m, idx) => {
      enabledForms[m] = idx === 0;
      bounds[m] = { minResonance: 0, maxResonance: 15000, minOverload: 0, maxOverload: 18 };
    });
  }
  return {
    enabledForms,
    limitMode: 'basic',
    bounds,
    fodder: {
      Eternal: 6,
      Legend4: 1,
      Legend3: 0,
      Legend2: 1,
      Legend1: 0,
      Legend: 9,
      Epic3: 1,
      Epic2: 0,
      Epic1: 0,
      Epic: 0,
    },
    chips: 45,
    activeSkillLimit: 5,
    speedMode: 'normal',
    fodderStrategy: 'smart',
    reservedLegends: 0,
    skillStates: {},
    lastResults: [],
  };
}

/**
 * 不可变更新单个科技配件：自动计算谐振能量、执行 LINKED_TECHS 互斥卸下、并夹紧过载等级上限
 */
export function applyTechPartUpdate(
  techs: TechPresetMap,
  techId: TechPartId,
  patch: Partial<TechEntryConfig>,
): TechPresetMap {
  const next: TechPresetMap = {} as TechPresetMap;
  for (const id of ALL_TECH_PARTS) {
    const cur = techs[id];
    next[id] = {
      ...cur,
      slots: cur?.slots ? ([...cur.slots] as [TechSlotRarity, TechSlotRarity, TechSlotRarity]) : ['None', 'None', 'None'],
    };
  }

  const isTwin = TECH_PART_META[techId].type === 'twin';
  const merged: TechEntryConfig = {
    ...next[techId],
    ...patch,
  };

  const manualAssist = merged.manualAssist !== false;
  merged.manualAssist = manualAssist;
  if (manualAssist) {
    const slots = merged.slots ?? ['None', 'None', 'None'];
    const mult = getMultFromChipSteps(isTwin, merged.multChips ?? 0);
    merged.resonance = calcResonance(slots, mult);
  } else {
    merged.resonance = Math.max(0, Math.min(20000, Math.round(merged.resonance ?? 0)));
  }

  const maxOv = isTwin ? getOverloadLimitInfo(merged.resonance).max : 0;
  merged.overload = Math.max(0, Math.min(maxOv, Math.floor(merged.overload ?? 0)));
  next[techId] = merged;

  // 启用时强制卸下互斥配件
  if (patch.deployed === true) {
    for (const conflictId of LINKED_TECHS[techId] ?? []) {
      if (next[conflictId]) {
        next[conflictId] = { ...next[conflictId], deployed: false };
      }
    }
  }

  return next;
}

/**
 * 将谐振优化器选中的结果无损应用到当前预设与技能状态（纯双生口径）：
 * - 回填优化出的双生配件形态/品质/槽位/芯片倍率/过载；
 * - 未参与本次优化的双生配件置为未出战；
 * - 全部传统普通配件（BASE_TECHS）统一置为未出战，确保应用后重算与优化器 res.score 严格 1:1 一致；
 * - 同步更新主动技能勾选、Exo Bracer / Ammo Thruster 等全部被动状态及锁定被动。
 */
export function applyTechOptimizeResultToState(
  currentTechs: TechPresetMap,
  currentSkills: Record<string, boolean>,
  result: TechOptimizedBuildResult,
): { techs: TechPresetMap; skills: Record<string, boolean> } {
  const nextTechs: TechPresetMap = {} as TechPresetMap;
  for (const id of ALL_TECH_PARTS) {
    const cur = currentTechs[id];
    nextTechs[id] = {
      ...cur,
      slots: cur?.slots ? ([...cur.slots] as [TechSlotRarity, TechSlotRarity, TechSlotRarity]) : ['None', 'None', 'None'],
    };
  }

  for (const baseId of BASE_TECHS) {
    if (nextTechs[baseId]) {
      nextTechs[baseId] = { ...nextTechs[baseId], deployed: false };
    }
  }

  const optimizedTwinSet = new Set<TwinbornTechId>(result.parts.map((p) => p.techId));
  for (const tw of TWINBORN_TECHS) {
    if (!optimizedTwinSet.has(tw)) {
      nextTechs[tw] = { ...nextTechs[tw], deployed: false };
    }
  }

  for (const part of result.parts) {
    nextTechs[part.techId] = {
      deployed: true,
      mode: part.mode,
      rarity: part.rarity,
      slots: [...part.slots] as [TechSlotRarity, TechSlotRarity, TechSlotRarity],
      multChips: part.multChips,
      manualAssist: true,
      resonance: part.resonance,
      overload: part.overload,
    };
    for (const conflictId of LINKED_TECHS[part.techId] ?? []) {
      if (nextTechs[conflictId]) {
        nextTechs[conflictId] = { ...nextTechs[conflictId], deployed: false };
      }
    }
  }

  const nextSkills: Record<string, boolean> = {
    ...currentSkills,
    Molotov: false,
    Rocket: false,
    Drone: false,
    Drill: false,
  };
  const available = resolveAvailableActiveSkills(nextTechs);
  const chosenSet = new Set<string>(result.activeSkills);
  for (const sk of available) {
    nextSkills[sk] = chosenSet.has(sk);
  }
  for (const p of PASSIVE_SKILLS) {
    nextSkills[p] = Boolean(result.passives[p]);
  }
  const locked = getLockedPassives(nextTechs, nextSkills);
  for (const p of locked) {
    nextSkills[p] = true;
  }

  return { techs: nextTechs, skills: nextSkills };
}
