import { stepKind } from './sequence';
import { Step } from './types';

const KEY_ORDER: (keyof Step)[] = ['jump', 'ramp', 'ms', 'rate', 'hold', 'count'];

/** drops undefined fields and orders keys like data/config.json */
export function normalizeStep(step: Step): Step {
  const out: Step = {};
  for (const key of KEY_ORDER) if (step[key] !== undefined) (out as Record<string, unknown>)[key] = step[key];
  return out;
}

export function changeKind(step: Step, kind: 'jump' | 'ramp' | 'hold'): Step {
  const current = stepKind(step);
  if (current === kind) return step;
  const value = step.jump ?? step.ramp ?? 64;
  const { hold, count } = step;
  if (kind === 'jump') return normalizeStep({ jump: value, hold, count });
  if (kind === 'ramp') return normalizeStep({ ramp: value, ms: 500, hold, count });
  return normalizeStep({ hold: hold ?? 250, count });
}

export function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base}${i}`)) return `${base}${i}`;
}
