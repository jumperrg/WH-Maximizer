// Port of the firmware's buildKeyframes / SequencePlayer (src/sequence.cpp) - keep the semantics in sync.
import { Config, MAX_KEYFRAMES, Num, Step, VALUE_MAX } from './types';

export type KeyframeRole = 'start' | 'jump' | 'ramp' | 'hold';

export interface Keyframe {
  t: number; // ms since sequence start
  value: number; // 0 .. VALUE_MAX
  ramp: boolean; // ramp from the previous keyframe, otherwise jump at t
  step: number; // index of the step that produced it, -1 for the start
  role: KeyframeRole;
  range?: [number, number]; // random value range of a jump / ramp target
}

export type Rng = () => number; // 0 <= x < 1

/** small seeded RNG, so a preview stays the same while editing */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const isRange = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && Number.isInteger(v[0]) && Number.isInteger(v[1]);

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const clampValue = (v: number) => Math.min(VALUE_MAX, Math.max(0, v));

function readNumber(v: Num | undefined, what: string, rng: Rng): number {
  if (isNumber(v)) return v;
  if (isRange(v)) {
    const lo = Math.min(v[0], v[1]), hi = Math.max(v[0], v[1]);
    return lo + Math.floor(rng() * (hi - lo + 1)); // inclusive, like random (lo, hi + 1)
  }
  throw new Error(`'${what}' must be a number or [min, max]`);
}

function rangeOf(v: Num | undefined): [number, number] | undefined {
  return isRange(v) ? [clampValue(Math.min(...v)), clampValue(Math.max(...v))] : undefined;
}

export function stepKind(step: Step): 'jump' | 'ramp' | 'hold' {
  if (step.jump !== undefined) return 'jump';
  if (step.ramp !== undefined) return 'ramp';
  return 'hold';
}

/** throws an Error with a firmware-like message when the steps are invalid */
export function buildKeyframes(steps: Step[], startValue: number, rng: Rng): Keyframe[] {
  if (!Array.isArray(steps)) throw new Error('sequence must be an array of steps');
  const out: Keyframe[] = [{ t: 0, value: startValue, ramp: false, step: -1, role: 'start' }];
  let t = 0;
  let value = startValue;

  steps.forEach((step, index) => {
    const where = `step ${index}: `;
    try {
      if (typeof step !== 'object' || step === null || Array.isArray(step)) throw new Error('must be an object');
      const hasJump = step.jump !== undefined, hasRamp = step.ramp !== undefined, hasHold = step.hold !== undefined;
      if (hasJump && hasRamp) throw new Error("'jump' and 'ramp' cannot be in the same step");
      if (!hasJump && !hasRamp && !hasHold) throw new Error("needs 'jump', 'ramp' or 'hold'");

      const count = step.count === undefined ? 1 : readNumber(step.count, 'count', rng);
      for (let i = 0; i < Math.trunc(count); i++) {
        if (hasJump) {
          value = clampValue(readNumber(step.jump, 'jump', rng));
          out.push({ t, value, ramp: false, step: index, role: 'jump', range: rangeOf(step.jump) });
        } else if (hasRamp) {
          const target = clampValue(readNumber(step.ramp, 'ramp', rng));
          let ms: number;
          if (isNumber(step.ms) && step.ms >= 0) ms = step.ms;
          else if (isNumber(step.rate) && step.rate > 0) ms = (Math.abs(target - value) * 1000) / step.rate;
          else throw new Error("'ramp' needs 'ms' >= 0 or 'rate' > 0");
          t += ms;
          value = target;
          out.push({ t: Math.trunc(t), value, ramp: true, step: index, role: 'ramp', range: rangeOf(step.ramp) });
        }
        if (hasHold) {
          let hold: number;
          try {
            hold = readNumber(step.hold, 'hold', rng);
          } catch {
            hold = -1;
          }
          if (hold < 0) throw new Error("'hold' must be a number >= 0 or [min, max]");
          t += hold;
          out.push({ t: Math.trunc(t), value, ramp: false, step: index, role: 'hold' });
        }
        if (out.length > MAX_KEYFRAMES) throw new Error(`too many keyframes (max ${MAX_KEYFRAMES})`);
      }
    } catch (e) {
      const msg = (e as Error).message;
      throw new Error(msg.startsWith('too many') ? msg : where + msg);
    }
  });
  return out;
}

/** value at time t (SequencePlayer::update) */
export function valueAt(keyframes: Keyframe[], t: number): number {
  const last = keyframes[keyframes.length - 1];
  if (t >= last.t) return last.value;
  for (let i = keyframes.length - 1; i > 0; i--) {
    const a = keyframes[i - 1], b = keyframes[i];
    if (t >= a.t) return b.ramp ? a.value + ((b.value - a.value) * (t - a.t)) / (b.t - a.t) : a.value;
  }
  return keyframes[0].value;
}

export const roundValue = (v: number) => Math.floor(v + 0.5);

/** same checks as the firmware's validate(); returns error messages (empty = valid) */
export function validateConfig(config: Config): string[] {
  const errors: string[] = [];
  const intIn = (v: unknown, lo: number, hi: number) =>
    v === undefined || (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi);
  if (!intIn(config.midi?.channel, 1, 16)) errors.push("'midi.channel' must be 1..16");
  if (!intIn(config.midi?.cc, 0, 127)) errors.push("'midi.cc' must be 0..127");
  for (const [name, steps] of Object.entries(config.sequences ?? {})) {
    try {
      buildKeyframes(steps, 0, Math.random);
    } catch (e) {
      errors.push(`sequence '${name}': ${(e as Error).message}`);
    }
  }
  for (const [button, seq] of Object.entries(config.buttons ?? {}))
    if (!config.sequences?.[seq]) errors.push(`button '${button}': unknown sequence`);
  return errors;
}
