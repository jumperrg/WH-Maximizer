// Port of the firmware's buildKeyframes / SequencePlayer (src/sequence.cpp) - keep the semantics in sync.
import { TAP_BUTTON_NAME, TAP_LATENCY_MAX } from './tempo';
import { Config, DIVISION_MAX, MAX_POINTS, Point, Sequence, VALUE_MAX } from './types';

export interface Keyframe {
  t: number; // ms since sequence start
  value: number; // 0 .. VALUE_MAX, reached linearly from the previous keyframe
  point: number; // index of the point, -1 for the start (the current value) and the return to 0
}

/** throws an Error with a firmware-like message when the points are invalid */
export function buildKeyframes(points: Point[], startValue: number): Keyframe[] {
  if (!Array.isArray(points)) throw new Error('sequence must be an array of [ms, value] points');
  const out: Keyframe[] = [{ t: 0, value: startValue, point: -1 }];
  points.forEach((p, index) => {
    const where = `point ${index}: `;
    if (!Array.isArray(p) || p.length !== 2 || !p.every((n) => typeof n === 'number' && Number.isFinite(n)))
      throw new Error(where + 'must be [ms, value]');
    const [t, value] = p;
    const prev = out[out.length - 1].t;
    if (t < prev) throw new Error(where + `time must be >= ${prev} ms (the previous point)`);
    if (value < 0 || value > VALUE_MAX) throw new Error(where + `value must be 0..${VALUE_MAX}`);
    out.push({ t: Math.trunc(t), value, point: index });
  });
  if (points.length > MAX_POINTS) throw new Error(`too many points (max ${MAX_POINTS})`);
  const last = out[out.length - 1];
  if (last.value !== 0) out.push({ t: last.t, value: 0, point: -1 }); // every sequence ends at 0
  return out;
}

export const seqPoints = (s: Sequence | undefined): Point[] => (Array.isArray(s) ? s : s?.points ?? []);
/** steps per beat, 0 = no grid */
export const seqDivision = (s: Sequence | undefined) => (s && !Array.isArray(s) ? s.division ?? 0 : 0);
/** plain points without a division (as older configs) */
export const makeSequence = (points: Point[], division: number): Sequence => (division ? { division, points } : points);

/** every sequence ends at 0: adds a [time of the last point, 0] point when the last one is above 0 */
export function endAtZero(points: Point[]): Point[] {
  const last = points[points.length - 1];
  return last && last[1] > 0 ? [...points, [last[0], 0]] : points;
}

/** value at time t (SequencePlayer::update) */
export function valueAt(keyframes: Keyframe[], t: number): number {
  for (let i = 1; i < keyframes.length; i++) {
    const a = keyframes[i - 1], b = keyframes[i];
    if (t < b.t) return a.value + ((b.value - a.value) * (t - a.t)) / (b.t - a.t); // b.t > t >= a.t
  }
  return keyframes[keyframes.length - 1].value;
}

export const roundValue = (v: number) => Math.floor(v + 0.5);

/** same checks as the firmware's validate(); returns error messages (empty = valid) */
export function validateConfig(config: Config): string[] {
  const errors: string[] = [];
  const intIn = (v: unknown, lo: number, hi: number) =>
    v === undefined || (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi);
  if (!intIn(config.midi?.channel, 1, 16)) errors.push("'midi.channel' must be 1..16");
  if (!intIn(config.midi?.cc, 0, 127)) errors.push("'midi.cc' must be 0..127");
  if (!intIn(config.tempo?.tapLatency, -TAP_LATENCY_MAX, TAP_LATENCY_MAX))
    errors.push(`'tempo.tapLatency' must be -${TAP_LATENCY_MAX}..${TAP_LATENCY_MAX} ms`);
  for (const [name, seq] of Object.entries(config.sequences ?? {})) {
    if (!Array.isArray(seq) && !intIn(seq?.division, 1, DIVISION_MAX))
      errors.push(`sequence '${name}': 'division' must be 1..${DIVISION_MAX}`);
    try {
      buildKeyframes(Array.isArray(seq) ? seq : seq?.points, 0);
    } catch (e) {
      errors.push(`sequence '${name}': ${(e as Error).message}`);
    }
  }
  for (const [button, seq] of Object.entries(config.buttons ?? {}))
    if (seq !== TAP_BUTTON_NAME && !config.sequences?.[seq]) errors.push(`button '${button}': unknown sequence`);
  return errors;
}
