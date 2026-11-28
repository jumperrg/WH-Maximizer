// Arpeggio presets: a scale as points, each note a flat line, jumping to the next one. The CC range 0..127 is the Whammy's shift range
// (12 or 24 semitones up), the same mapping as the semitone grid of the envelope.
import { MAX_POINTS, Point, VALUE_MAX } from './types';

/** semitones above the root within one octave */
export const SCALES = {
  pentatonicMajor: { label: 'Pentatonic major', notes: [0, 2, 4, 7, 9] },
  pentatonicMinor: { label: 'Pentatonic minor', notes: [0, 3, 5, 7, 10] },
  major: { label: 'Major', notes: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Minor', notes: [0, 2, 3, 5, 7, 8, 10] },
  majorTriad: { label: 'Major triad', notes: [0, 4, 7] },
  minorTriad: { label: 'Minor triad', notes: [0, 3, 7] },
} as const;

export type ScaleName = keyof typeof SCALES;
export type ArpDirection = 'up' | 'down' | 'upDown';

export interface ArpOptions {
  scale: ScaleName;
  range: 12 | 24; // semitones that CC 0..127 covers
  noteMs: number;
  direction: ArpDirection;
  repeats: number;
}

export const semitoneToValue = (semitone: number, range: number) => Math.round((semitone * VALUE_MAX) / range);

/** the scale's semitones from the root up to the top of the range (both included) */
function scaleSemitones(scale: ScaleName, range: number): number[] {
  const out: number[] = [];
  for (let octave = 0; octave * 12 <= range; octave++)
    for (const n of SCALES[scale].notes) if (octave * 12 + n <= range) out.push(octave * 12 + n);
  return out;
}

/** one pass: the first note and the notes every repeat adds (up-down returns to the root, so repeats share it) */
function arpPass({ scale, range, direction }: ArpOptions) {
  const up = scaleSemitones(scale, range);
  const down = [...up].reverse();
  const pass = direction === 'up' ? up : direction === 'down' ? down : [...up, ...down.slice(1)];
  return { pass, repeated: pass[0] === pass[pass.length - 1] ? pass.slice(1) : pass };
}

/** every note is two points (its start and end): repeats that fit the firmware's MAX_POINTS */
export function maxRepeats(options: ArpOptions) {
  const { pass, repeated } = arpPass(options);
  const maxNotes = Math.floor(MAX_POINTS / 2);
  return Math.max(1, 1 + Math.floor((maxNotes - pass.length) / repeated.length));
}

export function buildArp(options: ArpOptions): Point[] {
  const { pass, repeated } = arpPass(options);
  const semitones = [...pass];
  for (let i = 1; i < Math.min(options.repeats, maxRepeats(options)); i++) semitones.push(...repeated);
  return semitones.flatMap((s, i): Point[] => {
    const value = semitoneToValue(s, options.range);
    return [
      [i * options.noteMs, value],
      [(i + 1) * options.noteMs, value],
    ];
  });
}

export function arpName({ scale, direction }: ArpOptions) {
  return `arp_${scale}${direction === 'up' ? '' : '_' + direction}`;
}
