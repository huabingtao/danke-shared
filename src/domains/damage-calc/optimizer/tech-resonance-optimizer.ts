import {
  RESONANCE_OVERLOAD_CHIPS_CUMULATED,
  RESONANCE_OVERLOAD_ENERGY,
  RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED,
  TECH_PART_META,
  TWINBORN_TECHS,
  type ActiveSkillId,
  type TechModeId,
  type TechSlotRarity,
  type TwinbornTechId,
} from '../constants/tech-database';
import type { CombatContext, LoadoutMap } from '../engine/multiplier';
import type { TechEntryConfig } from '../types/account-profile';
import { nowMs } from '../utils/now';
import {
  countAvailableLegends,
  getMaxLegend,
  pickSmartReserveCandidates,
  reserveLegends,
  sliceFodderPool,
} from './tech-fodder';
import { runStage1ResonanceGenerator } from './tech-stage1-resonance';
import {
  runStage2SkillsGenerator,
  type TechModeBound,
  type TechOptimizedBuildResult,
} from './tech-stage2-skills';
import { runGeneratorTimeSliced, type TimeSliceOptions } from './time-sliced-runner';

export type TechOptimizePhase = 'fodder' | 'resonance' | 'skills';

export interface TechOptimizeProgress {
  phase: TechOptimizePhase;
  percent: number;
  phasePercent: number;
  stepText?: string;
}

export interface TechOptimizeRequest {
  loadout: LoadoutMap;
  context: CombatContext;
  currentTechs: Record<string, TechEntryConfig>;
  currentSkills: Record<string, boolean>;
  enabledModes: TechModeId[];
  limitMode: 'basic' | 'advanced';
  modeBounds?: Partial<Record<TechModeId, TechModeBound>>;
  fodderInventory: Partial<Record<TechSlotRarity, number>>;
  chips: number;
  activeSkillLimit: number;
  skillsMap: Partial<Record<ActiveSkillId, 'enabled' | 'forced' | 'disabled'>>;
  speedMode: 'fast' | 'normal';
  strategy: 'optimize';
  fodderStrategy: 'excess' | 'manual' | 'smart';
  reservedLegends?: number;
  topN?: number;
  runtimeProfile?: 'miniapp' | 'web';
  onProgress?: (progress: TechOptimizeProgress) => void;
  onPartial?: (topBuilds: TechOptimizedBuildResult[]) => void;
}

function computeOverloadReserveBounds(
  chips: number,
  extraLegends: number,
  modesPerTwin: TechModeId[][],
  limitMode: 'basic' | 'advanced',
  modeBounds?: Partial<Record<TechModeId, TechModeBound>>,
): { minReserve: number; maxReserve: number } {
  const n = modesPerTwin.length;
  // 单个配件在 extraLegends 约束下最高可花费过载芯片
  let maxSingleChip = 0;
  for (let lv = 18; lv >= 0; lv--) {
    if (RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[lv] <= extraLegends) {
      maxSingleChip = RESONANCE_OVERLOAD_CHIPS_CUMULATED[lv];
      break;
    }
  }

  let sumMaxOvChips = 0;
  let sumMinOvChips = 0;
  for (const modes of modesPerTwin) {
    let twinMax = 0;
    let twinMin = Infinity;
    for (const m of modes) {
      const b = limitMode === 'advanced' ? modeBounds?.[m] : undefined;
      const hiLv = Math.min(18, Math.max(0, Math.floor(b?.maxOverload ?? 18)));
      const loLv = Math.min(hiLv, Math.max(0, Math.floor(b?.minOverload ?? 0)));
      const hiC = RESONANCE_OVERLOAD_CHIPS_CUMULATED[hiLv];
      const loC = RESONANCE_OVERLOAD_CHIPS_CUMULATED[loLv];
      if (hiC > twinMax) twinMax = hiC;
      if (loC < twinMin) twinMin = loC;
    }
    sumMaxOvChips += twinMax;
    sumMinOvChips += Number.isFinite(twinMin) ? twinMin : 0;
  }

  // 取消 50% 芯片预留启发式上限，允许单核极限过载（如 18 级过载消耗 63 芯片）分配更多芯片
  const maxReserve = Math.floor(
    Math.min(chips, Math.max(Math.min(n * maxSingleChip, sumMaxOvChips), sumMinOvChips)),
  );
  const minReserve = Math.min(sumMinOvChips, maxReserve);
  return { minReserve, maxReserve };
}

function validateAndCollectTwins(req: TechOptimizeRequest): {
  activeTwins: TwinbornTechId[];
  modesPerTwin: TechModeId[][];
  globalMinRes: number;
  globalMaxRes: number;
  modeThresholds: number[];
} | null {
  if (req.chips <= 0 || req.enabledModes.length === 0 || req.activeSkillLimit <= 0) {
    return null;
  }

  // 检查强锁技能数量是否超过上限
  let forcedCount = 0;
  for (const st of Object.values(req.skillsMap)) {
    if (st === 'forced') forcedCount++;
  }
  if (forcedCount > req.activeSkillLimit) return null;

  const enabledSet = new Set<TechModeId>(req.enabledModes);
  const activeTwins: TwinbornTechId[] = [];
  const modesPerTwin: TechModeId[][] = [];

  for (const tw of TWINBORN_TECHS) {
    const meta = TECH_PART_META[tw];
    const picked = meta.modes.filter((m) => enabledSet.has(m));
    if (picked.length > 0) {
      activeTwins.push(tw);
      modesPerTwin.push(picked);
    }
  }
  if (activeTwins.length === 0) return null;

  let globalMinRes = Infinity;
  let globalMaxRes = 0;
  const thresholdSet = new Set<number>();

  if (req.limitMode === 'advanced' && req.modeBounds) {
    for (const modes of modesPerTwin) {
      let anyValid = false;
      for (const m of modes) {
        const b = req.modeBounds[m];
        const minR = b?.minResonance ?? 0;
        const maxR = b?.maxResonance ?? 15000;
        const minO = b?.minOverload ?? 0;
        const maxO = b?.maxOverload ?? 18;
        if (minR > maxR || minO > maxO) continue;
        anyValid = true;
        if (minR < globalMinRes) globalMinRes = minR;
        if (maxR > globalMaxRes) globalMaxRes = maxR;
        thresholdSet.add(minR);
        thresholdSet.add(maxR + 1);
        if (minO > 0) thresholdSet.add(RESONANCE_OVERLOAD_ENERGY[minO] ?? 3000);
      }
      if (!anyValid) return null;
    }
  } else {
    globalMinRes = 0;
    globalMaxRes = 15000;
  }

  if (!Number.isFinite(globalMinRes) || globalMinRes > globalMaxRes) return null;

  return {
    activeTwins,
    modesPerTwin,
    globalMinRes,
    globalMaxRes,
    modeThresholds: Array.from(thresholdSet).sort((a, b) => a - b),
  };
}

function* runSingleReservePass(
  req: TechOptimizeRequest,
  prepared: NonNullable<ReturnType<typeof validateAndCollectTwins>>,
  reservedTarget: number,
  speedOverride: 'fast' | 'normal',
  runtimeProfile: 'miniapp' | 'web',
  startTimeMs: number,
  progressRange: { base: number; span: number; stepText?: string; isProbe?: boolean },
): Generator<void, TechOptimizedBuildResult[], void> {
  const { activeTwins, modesPerTwin, globalMinRes, globalMaxRes, modeThresholds } = prepared;
  const { remaining, reserved } = reserveLegends(req.fodderInventory, reservedTarget);
  const { parts, extraLegends } = sliceFodderPool(remaining, activeTwins.length, reserved);
  const { minReserve, maxReserve } = computeOverloadReserveBounds(
    req.chips,
    extraLegends,
    modesPerTwin,
    req.limitMode,
    req.modeBounds,
  );

  const stage1Weight = 0.25;
  const frontier = yield* runStage1ResonanceGenerator({
    robotCount: activeTwins.length,
    parts,
    chips: req.chips,
    extraLegends,
    minOverloadReserve: minReserve,
    maxOverloadReserve: maxReserve,
    globalMinResonance: globalMinRes,
    globalMaxResonance: globalMaxRes,
    modeThresholds,
    speedMode: speedOverride,
    runtimeProfile,
    isProbe: Boolean(progressRange.isProbe),
    onProgress: (p) => {
      req.onProgress?.({
        phase: progressRange.isProbe ? 'fodder' : 'resonance',
        phasePercent: p,
        percent: Math.min(
          100,
          Math.round(progressRange.base + progressRange.span * stage1Weight * (p / 100)),
        ),
        stepText: progressRange.stepText,
      });
    },
  });

  if (frontier.length === 0) return [];

  // 探测轮次与小程序快速模式按 chipRemainder 分层限流前沿数，避免移动端 Stage 2 长时间阻塞
  let stage2Frontier = frontier;
  const stage2Cap = progressRange.isProbe
    ? 64
    : runtimeProfile === 'miniapp' && speedOverride === 'fast'
      ? 64
      : 0;
  if (stage2Cap > 0 && frontier.length > stage2Cap) {
    const perBucket = progressRange.isProbe ? 16 : 12;
    const byRem = new Map<number, number>();
    stage2Frontier = [];
    for (const f of frontier) {
      const c = byRem.get(f.chipRemainder) ?? 0;
      if (c < perBucket) {
        byRem.set(f.chipRemainder, c + 1);
        stage2Frontier.push(f);
        if (stage2Frontier.length >= stage2Cap) break;
      }
    }
  }

  const stage2Res = yield* runStage2SkillsGenerator({
    loadout: req.loadout,
    context: req.context,
    currentTechs: req.currentTechs,
    currentSkills: req.currentSkills,
    activeTwins,
    modesPerTwin,
    limitMode: req.limitMode,
    modeBounds: req.modeBounds,
    frontier: stage2Frontier,
    totalChipsBudget: req.chips,
    totalExtraLegends: extraLegends,
    activeSkillLimit: req.activeSkillLimit,
    skillsMap: req.skillsMap,
    speedMode: speedOverride,
    topN: req.topN ?? 5,
    runtimeProfile,
    startTimeMs,
    onProgress: (p) => {
      req.onProgress?.({
        phase: progressRange.isProbe ? 'fodder' : 'skills',
        phasePercent: p,
        percent: Math.min(
          100,
          Math.round(
            progressRange.base + progressRange.span * (stage1Weight + (1 - stage1Weight) * (p / 100)),
          ),
        ),
        stepText: progressRange.stepText,
      });
    },
    onPartial:
      progressRange.isProbe || runtimeProfile === 'miniapp' ? undefined : req.onPartial,
  });

  return stage2Res.map((item) => ({ ...item, reservedLegends: reservedTarget }));
}

/**
 * 两阶段谐振优化器完整 Generator（支持 excess / manual / smart 6点探测）
 */
export function* createTechResonanceOptimizerGenerator(
  req: TechOptimizeRequest,
): Generator<void, TechOptimizedBuildResult[], void> {
  const startTimeMs = nowMs();
  const prepared = validateAndCollectTwins(req);
  if (!prepared) {
    req.onProgress?.({ phase: 'skills', percent: 100, phasePercent: 100 });
    return [];
  }

  const runtimeProfile = req.runtimeProfile ?? 'miniapp';

  if (req.fodderStrategy === 'excess' || req.fodderStrategy === 'manual') {
    const reserved = req.fodderStrategy === 'manual' ? Math.max(0, Math.floor(req.reservedLegends ?? 0)) : 0;
    return yield* runSingleReservePass(
      req,
      prepared,
      reserved,
      req.speedMode,
      runtimeProfile,
      startTimeMs,
      { base: 0, span: 100 },
    );
  }

  // smart 模式：使用 mod 23070.E 的 6 点均匀 + ±1 邻域探测（避免移动端 30 轮全扫）
  const maxUseful = Math.min(
    getMaxLegend(req.chips, prepared.activeTwins.length),
    countAvailableLegends(req.fodderInventory),
  );
  if (maxUseful <= 0) {
    return yield* runSingleReservePass(
      req,
      prepared,
      0,
      req.speedMode,
      runtimeProfile,
      startTimeMs,
      { base: 0, span: 100 },
    );
  }

  const initialProbes = pickSmartReserveCandidates(0, maxUseful);
  const tested = new Map<number, TechOptimizedBuildResult[]>();
  let bestReserve = 0;
  let bestProbeScore = -Infinity;
  let bestProbeResults: TechOptimizedBuildResult[] = [];
  const totalSteps = Math.min(6, initialProbes.length + 2);
  let stepIdx = 0;

  for (const r of initialProbes) {
    stepIdx++;
    const res = yield* runSingleReservePass(
      req,
      prepared,
      r,
      'fast',
      runtimeProfile,
      startTimeMs,
      {
        base: Math.round(((stepIdx - 1) / totalSteps) * 65),
        span: Math.round(65 / totalSteps),
        stepText: `${stepIdx}/${totalSteps}`,
        isProbe: true,
      },
    );
    tested.set(r, res);
    if (res.length > 0) {
      const topScore = res[0].score;
      const isBetter =
        topScore > bestProbeScore * (1 + 1e-9) ||
        (Math.abs(topScore - bestProbeScore) <= Math.max(Math.abs(topScore), Math.abs(bestProbeScore)) * 1e-9 &&
          r < bestReserve);
      if (isBetter) {
        bestProbeScore = topScore;
        bestReserve = r;
        bestProbeResults = res;
      }
    }
  }

  // 在最优点 ±1 邻域补探最多 2 点
  for (const neighbor of [bestReserve - 1, bestReserve + 1]) {
    if (neighbor < 0 || neighbor > maxUseful || tested.has(neighbor)) continue;
    stepIdx++;
    const res = yield* runSingleReservePass(
      req,
      prepared,
      neighbor,
      'fast',
      runtimeProfile,
      startTimeMs,
      {
        base: Math.round(((stepIdx - 1) / totalSteps) * 65),
        span: Math.round(65 / totalSteps),
        stepText: `${stepIdx}/${totalSteps}`,
        isProbe: true,
      },
    );
    tested.set(neighbor, res);
    if (res.length > 0) {
      const topScore = res[0].score;
      const isBetter =
        topScore > bestProbeScore * (1 + 1e-9) ||
        (Math.abs(topScore - bestProbeScore) <= Math.max(Math.abs(topScore), Math.abs(bestProbeScore)) * 1e-9 &&
          neighbor < bestReserve);
      if (isBetter) {
        bestProbeScore = topScore;
        bestReserve = neighbor;
        bestProbeResults = res;
      }
    }
  }

  // 最终以用户所选速度模式对最优点精算 1 遍
  let finalResults = yield* runSingleReservePass(
    req,
    prepared,
    bestReserve,
    req.speedMode,
    runtimeProfile,
    startTimeMs,
    { base: 65, span: 25 },
  );

  // 若最优方案实际消耗的额外红0少于预留量，把没用完的红0退回给槽位重排
  if (finalResults.length > 0 && finalResults[0].extraLegendsUsed < bestReserve) {
    const trimmedReserve = Math.max(0, finalResults[0].extraLegendsUsed);
    const trimmedResults = yield* runSingleReservePass(
      req,
      prepared,
      trimmedReserve,
      req.speedMode,
      runtimeProfile,
      startTimeMs,
      { base: 90, span: 10 },
    );
    if (trimmedResults.length > 0 && trimmedResults[0].score >= finalResults[0].score * (1 - 1e-9)) {
      finalResults = trimmedResults;
    }
  }

  if (finalResults.length === 0 || (bestProbeResults.length > 0 && bestProbeResults[0].score > finalResults[0].score)) {
    return bestProbeResults;
  }
  return finalResults;
}

/** 异步时间片执行入口（微信小程序与 Web 端统一调用） */
export async function runTechResonanceOptimizerAsync(
  req: TechOptimizeRequest,
  options?: TimeSliceOptions,
): Promise<TechOptimizedBuildResult[] | null> {
  return runGeneratorTimeSliced(() => createTechResonanceOptimizerGenerator(req), options);
}

/** 同步执行入口（供单测与轻量场景直接调用） */
export function optimizeTechResonanceSync(req: TechOptimizeRequest): TechOptimizedBuildResult[] {
  const gen = createTechResonanceOptimizerGenerator(req);
  let step = gen.next();
  while (!step.done) step = gen.next();
  return step.value;
}
