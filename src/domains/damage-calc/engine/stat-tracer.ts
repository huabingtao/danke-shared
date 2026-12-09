import type { StatKey } from '../constants/stat-keys';

/** 来源路径的一级：系统类别 + 实体 id（如 ['hero', 'Nezha', 'passive']） */
export type TraceSegment = string;

export interface StatTraceEntry {
  stat: StatKey | string;
  value: number;
  /** 完整来源路径，例如 ['hero', 'Nezha', 'passive'] 或 ['gear', 'Weapon', 'af.e', '3'] */
  path: readonly TraceSegment[];
  /** 可选的结构化元数据（等级、星数、阈值、覆盖率公式参数），只供展示层格式化，不参与计算 */
  meta?: Readonly<Record<string, number | string | boolean>>;
}

export interface StatTracer {
  /** 进入一个来源作用域（push），之后的 add/scale/set 都挂在该路径下 */
  enter(segment: TraceSegment, meta?: StatTraceEntry['meta']): void;
  leave(): void;
  /** 加法贡献 */
  add(
    stat: StatKey | string,
    value: number,
    leaf?: TraceSegment,
    meta?: StatTraceEntry['meta'],
  ): void;
  /** 乘法换算：把当前作用域内（scope='current'）或全局（'all'）已记录的该属性条目按比例缩放，保持守恒 */
  scale(stat: StatKey | string, factor: number, scope?: 'current' | 'all'): void;
  /** 覆盖赋值：清除作用域内该属性的已有条目，记录新值 */
  set(
    stat: StatKey | string,
    value: number,
    leaf?: TraceSegment,
    meta?: StatTraceEntry['meta'],
    scope?: 'current' | 'all',
  ): void;
  /** 上限 / 下限截断：记录一条「上限封顶 / 下限保底」的调整条目，数值 = 截断后 - 截断前 */
  clamp(stat: StatKey | string, before: number, after: number, reason: string): void;
}

interface MutableTraceEntry {
  stat: StatKey | string;
  value: number;
  path: readonly TraceSegment[];
  meta?: Readonly<Record<string, number | string | boolean>>;
}

function pathStartsWith(path: readonly TraceSegment[], prefix: readonly TraceSegment[]): boolean {
  if (path.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (path[i] !== prefix[i]) return false;
  }
  return true;
}

export class StatTraceCollector implements StatTracer {
  private readonly stack: TraceSegment[] = [];
  private readonly scopeMetaStack: (Readonly<Record<string, number | string | boolean>> | undefined)[] = [];
  private readonly _entries: MutableTraceEntry[] = [];

  get entries(): readonly StatTraceEntry[] {
    return this._entries;
  }

  enter(segment: TraceSegment, meta?: StatTraceEntry['meta']): void {
    this.stack.push(segment);
    this.scopeMetaStack.push(meta);
  }

  leave(): void {
    if (this.stack.length > 0) {
      this.stack.pop();
      this.scopeMetaStack.pop();
    }
  }

  private buildMeta(
    leafMeta?: StatTraceEntry['meta'],
  ): Readonly<Record<string, number | string | boolean>> | undefined {
    let merged: Record<string, number | string | boolean> | undefined;
    for (let i = 0; i < this.scopeMetaStack.length; i++) {
      const m = this.scopeMetaStack[i];
      if (!m) continue;
      if (!merged) merged = {};
      Object.assign(merged, m);
    }
    if (leafMeta) {
      if (!merged) merged = {};
      Object.assign(merged, leafMeta);
    }
    return merged;
  }

  add(
    stat: StatKey | string,
    value: number,
    leaf?: TraceSegment,
    meta?: StatTraceEntry['meta'],
  ): void {
    if (!Number.isFinite(value) || value === 0) return;
    const path = leaf !== undefined ? [...this.stack, leaf] : [...this.stack];
    this._entries.push({
      stat,
      value,
      path,
      meta: this.buildMeta(meta),
    });
  }

  scale(stat: StatKey | string, factor: number, scope: 'current' | 'all' = 'current'): void {
    if (!Number.isFinite(factor) || factor === 1) return;
    for (let i = 0; i < this._entries.length; i++) {
      const entry = this._entries[i];
      if (entry.stat !== stat) continue;
      if (scope === 'current' && !pathStartsWith(entry.path, this.stack)) continue;
      entry.value *= factor;
    }
  }

  set(
    stat: StatKey | string,
    value: number,
    leaf?: TraceSegment,
    meta?: StatTraceEntry['meta'],
    scope: 'current' | 'all' = 'current',
  ): void {
    for (let i = this._entries.length - 1; i >= 0; i--) {
      const entry = this._entries[i];
      if (entry.stat !== stat) continue;
      if (scope === 'current' && !pathStartsWith(entry.path, this.stack)) continue;
      this._entries.splice(i, 1);
    }
    this.add(stat, value, leaf, meta);
  }

  clamp(stat: StatKey | string, before: number, after: number, reason: string): void {
    if (!Number.isFinite(before) || !Number.isFinite(after)) return;
    const delta = after - before;
    if (delta === 0) return;
    this.add(stat, delta, reason, { before, after, reason });
  }
}

/**
 * 守恒校验辅助：按 stat 汇总所有 trace 条目的数值总和
 */
export function sumTraceByStat(entries: readonly StatTraceEntry[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!Number.isFinite(e.value)) continue;
    totals[e.stat] = (totals[e.stat] ?? 0) + e.value;
  }
  return totals;
}
