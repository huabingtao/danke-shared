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
  buildUniqueSmartReservePoints,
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

export type TechOptimizePhase = 'fodder' | 'resonance' | 'skills' | 'compare';

export interface TechOptimizeProgress {
  phase: TechOptimizePhase;
  percent: number;
  phasePercent: number;
  stepText?: string;
  evaluated?: number;
  elapsedMs?: number;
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
  /** @deprecated 当前固定优化目标由 `context.calcMode` 驱动，保留该字段仅用于向后兼容 */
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
  if (
    !Number.isFinite(req.chips) ||
    req.chips <= 0 ||
    req.enabledModes.length === 0 ||
    !Number.isFinite(req.activeSkillLimit) ||
    req.activeSkillLimit <= 0
  ) {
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

function buildFrontierPlanKey(plan: {
  groups: readonly (readonly string[])[];
  chips: readonly number[];
  chipRemainder: number;
  legendRemainder: number;
  usableChipRemainder?: number;
  usableLegendRemainder?: number;
}): string {
  const gKey = plan.groups.map((g) => g.join(',')).join(';');
  const cRem = plan.usableChipRemainder ?? plan.chipRemainder;
  const lRem = plan.usableLegendRemainder ?? plan.legendRemainder;
  return `${gKey}|${plan.chips.join(',')}|${cRem}|${lRem}`;
}

function* runSingleReservePass(
  req: TechOptimizeRequest,
  prepared: NonNullable<ReturnType<typeof validateAndCollectTwins>>,
  reservedTarget: number,
  speedOverride: 'fast' | 'normal',
  runtimeProfile: 'miniapp' | 'web',
  startTimeMs: number,
  progressRange: {
    base: number;
    span: number;
    stepText?: string;
    isProbe?: boolean;
    stage1Phase?: TechOptimizePhase;
    stage2Phase?: (p: number) => TechOptimizePhase;
    seedTopResults?: readonly TechOptimizedBuildResult[];
    evaluatedPlanKeys?: Set<string>;
    skipEvaluated?: boolean;
  },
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
    isProbe: speedOverride === 'fast' && Boolean(progressRange.isProbe),
    onProgress: (p, evaluated) => {
      req.onProgress?.({
        phase: progressRange.stage1Phase ?? (progressRange.isProbe ? 'fodder' : 'resonance'),
        phasePercent: p,
        percent: Math.min(
          100,
          Math.round(progressRange.base + progressRange.span * stage1Weight * (p / 100)),
        ),
        stepText: progressRange.stepText,
        evaluated,
        elapsedMs: Math.max(0, Math.round(nowMs() - startTimeMs)),
      });
    },
  });

  if (frontier.length === 0) return [];

  // 探测轮次与快速模式按 usableChipRemainder 分桶轮询采样，避免低预留桶挤掉高过载预留桶
  let stage2Frontier = frontier;
  const stage2Cap = progressRange.isProbe
    ? 128
    : speedOverride === 'fast'
      ? runtimeProfile === 'miniapp'
        ? 96
        : 192
      : 0;
  if (stage2Cap > 0 && frontier.length > stage2Cap) {
    const perBucket = progressRange.isProbe ? 16 : runtimeProfile === 'miniapp' ? 12 : 24;
    const buckets = new Map<number, typeof frontier>();
    for (const f of frontier) {
      const remKey = f.usableChipRemainder ?? f.chipRemainder;
      const arr = buckets.get(remKey);
      if (arr) {
        if (arr.length < perBucket) arr.push(f);
      } else {
        buckets.set(remKey, [f]);
      }
    }
    const remKeys = Array.from(buckets.keys()).sort((a, b) => b - a);
    stage2Frontier = [];
    for (let idx = 0; idx < perBucket && stage2Frontier.length < stage2Cap; idx++) {
      let added = false;
      for (const k of remKeys) {
        const arr = buckets.get(k)!;
        if (idx < arr.length) {
          stage2Frontier.push(arr[idx]);
          added = true;
          if (stage2Frontier.length >= stage2Cap) break;
        }
      }
      if (!added) break;
    }
  }

  if (progressRange.evaluatedPlanKeys) {
    if (progressRange.skipEvaluated) {
      stage2Frontier = stage2Frontier.filter(
        (plan) => !progressRange.evaluatedPlanKeys!.has(buildFrontierPlanKey(plan)),
      );
      if (stage2Frontier.length === 0) {
        return progressRange.seedTopResults ? progressRange.seedTopResults.slice() : [];
      }
    } else {
      for (const plan of stage2Frontier) {
        progressRange.evaluatedPlanKeys.add(buildFrontierPlanKey(plan));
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
    seedTopResults: progressRange.seedTopResults,
    onProgress: (p, evaluated) => {
      req.onProgress?.({
        phase: progressRange.stage2Phase
          ? progressRange.stage2Phase(p)
          : progressRange.isProbe
            ? 'skills'
            : 'compare',
        phasePercent: p,
        percent: Math.min(
          100,
          Math.round(
            progressRange.base + progressRange.span * (stage1Weight + (1 - stage1Weight) * (p / 100)),
          ),
        ),
        stepText: progressRange.stepText,
        evaluated,
        elapsedMs: Math.max(0, Math.round(nowMs() - startTimeMs)),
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
    req.onProgress?.({ phase: 'compare', percent: 100, phasePercent: 100 });
    return [];
  }

  const runtimeProfile = req.runtimeProfile ?? 'miniapp';

  const singlePassStage2Phase = (p: number): TechOptimizePhase =>
    p < 25 ? 'resonance' : p < 65 ? 'skills' : 'compare';

  if (req.fodderStrategy === 'excess' || req.fodderStrategy === 'manual') {
    const reserved = req.fodderStrategy === 'manual' ? Math.max(0, Math.floor(req.reservedLegends ?? 0)) : 0;
    const res = yield* runSingleReservePass(
      req,
      prepared,
      reserved,
      req.speedMode,
      runtimeProfile,
      startTimeMs,
      { base: 0, span: 100, stage1Phase: 'fodder', stage2Phase: singlePassStage2Phase },
    );
    req.onProgress?.({ phase: 'compare', percent: 100, phasePercent: 100 });
    return res;
  }

  // smart 模式：自然溢出下界去重 + 最多 4 点初探 + 最多 3 点补探（±1 邻域 + Top-2 区间中点）
  const maxUseful = Math.min(
    getMaxLegend(req.chips, prepared.activeTwins.length),
    countAvailableLegends(req.fodderInventory),
  );
  const uniqueReserves =
    maxUseful > 0
      ? buildUniqueSmartReservePoints(req.fodderInventory, prepared.activeTwins.length, maxUseful)
      : [0];
  if (maxUseful <= 0 || uniqueReserves.length <= 1) {
    const res = yield* runSingleReservePass(
      req,
      prepared,
      uniqueReserves[0] ?? 0,
      req.speedMode,
      runtimeProfile,
      startTimeMs,
      { base: 0, span: 100, stage1Phase: 'fodder', stage2Phase: singlePassStage2Phase },
    );
    req.onProgress?.({ phase: 'compare', percent: 100, phasePercent: 100 });
    return res;
  }

  const getCanonicalReserveKey = (r: number): string => {
    const { remaining, reserved } = reserveLegends(req.fodderInventory, r);
    const { parts, extraLegends } = sliceFodderPool(remaining, prepared.activeTwins.length, reserved);
    return `${parts.join(',')}|${extraLegends}`;
  };

  const initialIndices = pickSmartReserveCandidates(0, uniqueReserves.length - 1);
  const testedIdx = new Set<number>();
  const testedCanonical = new Map<string, TechOptimizedBuildResult[]>();
  const initialScores: Array<{ idx: number; reserve: number; score: number }> = [];
  let bestIdx = initialIndices[0];
  let bestReserve = uniqueReserves[bestIdx];
  let bestProbeScore = -Infinity;
  let bestProbeResults: TechOptimizedBuildResult[] = [];

  const maxFollowups = Math.min(3, Math.max(0, uniqueReserves.length - initialIndices.length));
  const plannedTotalSteps = initialIndices.length + maxFollowups;
  let stepIdx = 0;

  for (const uIdx of initialIndices) {
    const r = uniqueReserves[uIdx];
    const canonKey = getCanonicalReserveKey(r);
    stepIdx++;
    const curStep = stepIdx;
    const stepBase = Math.round(((curStep - 1) / plannedTotalSteps) * 65);
    const stepEnd = Math.round((curStep / plannedTotalSteps) * 65);
    const cachedCanon = testedCanonical.get(canonKey);
    const res = cachedCanon
      ? cachedCanon
      : yield* runSingleReservePass(
          req,
          prepared,
          r,
          req.speedMode,
          runtimeProfile,
          startTimeMs,
          {
            base: stepBase,
            span: Math.max(1, stepEnd - stepBase),
            stepText: `${curStep}/${plannedTotalSteps}`,
            isProbe: true,
            stage1Phase: 'fodder',
            stage2Phase: (p) =>
              curStep <= Math.ceil(plannedTotalSteps / 2)
                ? p < 50
                  ? 'fodder'
                  : 'resonance'
                : p < 50
                  ? 'resonance'
                  : 'skills',
            seedTopResults: bestProbeResults.length > 0 ? bestProbeResults : undefined,
          },
        );
    if (!cachedCanon) testedCanonical.set(canonKey, res);
    testedIdx.add(uIdx);
    if (res.length > 0) {
      const topScore = res[0].score;
      initialScores.push({ idx: uIdx, reserve: r, score: topScore });
      const isBetter =
        topScore > bestProbeScore * (1 + 1e-9) ||
        (Math.abs(topScore - bestProbeScore) <= Math.max(Math.abs(topScore), Math.abs(bestProbeScore)) * 1e-9 &&
          r < bestReserve);
      if (isBetter) {
        bestProbeScore = topScore;
        bestIdx = uIdx;
        bestReserve = r;
        bestProbeResults = res;
      }
    }
  }

  // 补探阶段（最多 3 点）：最优点 ±1 邻域 + Top-2 区间中点加密（跳过等价规范状态）
  const followupCandidates: number[] = [];
  const pushFollowup = (idx: number) => {
    if (
      idx >= 0 &&
      idx < uniqueReserves.length &&
      !testedIdx.has(idx) &&
      !followupCandidates.includes(idx)
    ) {
      const canonKey = getCanonicalReserveKey(uniqueReserves[idx]);
      if (!testedCanonical.has(canonKey)) {
        followupCandidates.push(idx);
      }
    }
  };
  if (initialScores.length > 0) {
    pushFollowup(bestIdx - 1);
    pushFollowup(bestIdx + 1);
    if (initialScores.length >= 2) {
      const sortedInit = [...initialScores].sort((a, b) => {
        const diff = b.score - a.score;
        if (Math.abs(diff) > Math.max(Math.abs(a.score), Math.abs(b.score)) * 1e-9) {
          return diff;
        }
        return a.reserve - b.reserve;
      });
      const loIdx = Math.min(sortedInit[0].idx, sortedInit[1].idx);
      const hiIdx = Math.max(sortedInit[0].idx, sortedInit[1].idx);
      if (hiIdx - loIdx >= 2) {
        pushFollowup(Math.floor((loIdx + hiIdx) / 2));
        pushFollowup(Math.ceil((loIdx + hiIdx) / 2));
      }
    }
  }
  const followupIndices = followupCandidates.slice(0, 3);
  const actualTotalSteps = initialIndices.length + followupIndices.length;
  const initEndPct = Math.round((initialIndices.length / plannedTotalSteps) * 65);

  for (let fi = 0; fi < followupIndices.length; fi++) {
    const uIdx = followupIndices[fi];
    const r = uniqueReserves[uIdx];
    const canonKey = getCanonicalReserveKey(r);
    stepIdx++;
    const curStep = stepIdx;
    const stepBase = initEndPct + Math.round((fi / followupIndices.length) * (65 - initEndPct));
    const stepEnd = initEndPct + Math.round(((fi + 1) / followupIndices.length) * (65 - initEndPct));
    const cachedCanon = testedCanonical.get(canonKey);
    const res = cachedCanon
      ? cachedCanon
      : yield* runSingleReservePass(
          req,
          prepared,
          r,
          req.speedMode,
          runtimeProfile,
          startTimeMs,
          {
            base: stepBase,
            span: Math.max(1, stepEnd - stepBase),
            stepText: `${curStep}/${actualTotalSteps}`,
            isProbe: true,
            stage1Phase: 'fodder',
            stage2Phase: (p) => (p < 50 ? 'skills' : 'compare'),
            seedTopResults: bestProbeResults.length > 0 ? bestProbeResults : undefined,
          },
        );
    if (!cachedCanon) testedCanonical.set(canonKey, res);
    testedIdx.add(uIdx);
    if (res.length > 0) {
      const topScore = res[0].score;
      const isBetter =
        topScore > bestProbeScore * (1 + 1e-9) ||
        (Math.abs(topScore - bestProbeScore) <= Math.max(Math.abs(topScore), Math.abs(bestProbeScore)) * 1e-9 &&
          r < bestReserve);
      if (isBetter) {
        bestProbeScore = topScore;
        bestIdx = uIdx;
        bestReserve = r;
        bestProbeResults = res;
      }
    }
  }

  // 最终以用户所选速度模式对最优点精算 1 遍（继承探测阶段 Top-N 下界加速剪枝，并记录已评前沿）
  const finalEvaluatedKeys = new Set<string>();
  let finalResults = yield* runSingleReservePass(
    req,
    prepared,
    bestReserve,
    req.speedMode,
    runtimeProfile,
    startTimeMs,
    {
      base: 65,
      span: 25,
      stage1Phase: 'resonance',
      stage2Phase: (p) => (p < 40 ? 'skills' : 'compare'),
      seedTopResults: bestProbeResults.length > 0 ? bestProbeResults : undefined,
      evaluatedPlanKeys: finalEvaluatedKeys,
    },
  );

  // 若最优方案实际消耗的额外红0少于预留量，把没用完的红0退回给槽位重排（跳过终轮已评前沿并继承终轮下界）
  if (finalResults.length > 0 && finalResults[0].extraLegendsUsed < bestReserve) {
    const trimmedReserve = Math.max(0, finalResults[0].extraLegendsUsed);
    const trimmedResults = yield* runSingleReservePass(
      req,
      prepared,
      trimmedReserve,
      req.speedMode,
      runtimeProfile,
      startTimeMs,
      {
        base: 90,
        span: 10,
        stage1Phase: 'compare',
        stage2Phase: () => 'compare',
        seedTopResults: finalResults,
        evaluatedPlanKeys: finalEvaluatedKeys,
        skipEvaluated: true,
      },
    );
    if (trimmedResults.length > 0 && trimmedResults[0].score >= finalResults[0].score * (1 - 1e-9)) {
      finalResults = trimmedResults;
    }
  }

  req.onProgress?.({ phase: 'compare', percent: 100, phasePercent: 100 });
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
