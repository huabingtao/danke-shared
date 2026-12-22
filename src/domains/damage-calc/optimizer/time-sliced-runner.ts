import { nowMs } from '../utils/now';

export interface TimeSliceOptions {
  /** 单次占用主线程上限（ms，默认 12ms 保障小程序 60fps 触控响应） */
  chunkMs?: number;
  /** 暂停轮询间隔（ms，默认 40ms） */
  pausePollMs?: number;
  /** 返回 true 时立即中止任务并返回 null */
  isCancelled?: () => boolean;
  /** 返回 true 时挂起在当前断点，恢复 false 后继续执行 */
  isPaused?: () => boolean;
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * 零依赖合作式时间片 Generator 执行器（100% 复用 nowMs，严禁裸调用 performance.now）
 */
export async function runGeneratorTimeSliced<TResult>(
  createGenerator: () => Generator<void, TResult, void>,
  options: TimeSliceOptions = {},
): Promise<TResult | null> {
  const chunkMs = options.chunkMs ?? 12;
  const pausePollMs = options.pausePollMs ?? 40;
  const isCancelled = options.isCancelled;
  const isPaused = options.isPaused;

  const gen = createGenerator();

  while (true) {
    if (isCancelled?.()) return null;

    while (isPaused?.()) {
      if (isCancelled?.()) return null;
      await delayMs(pausePollMs);
    }

    const sliceStart = nowMs();
    let sliceSteps = 0;
    while (true) {
      if (isCancelled?.()) return null;
      const step = gen.next();
      if (step.done) {
        return step.value;
      }
      sliceSteps++;
      if (chunkMs <= 0 || sliceSteps >= 65536) {
        break;
      }
      if ((sliceSteps & 15) === 0) {
        const elapsed = nowMs() - sliceStart;
        if (!(elapsed >= 0) || elapsed >= chunkMs) {
          break;
        }
      }
    }

    await delayMs(0);
  }
}
