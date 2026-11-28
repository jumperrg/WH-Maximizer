// Port of the firmware's tap tempo (src/tempo.cpp) - keep the constants in sync.

/** sequences are written in ms at this tempo and play faster / slower with the tempo */
export const REFERENCE_BPM = 120;
export const BPM_MIN = 30;
export const BPM_MAX = 300;
/** a button mapped to this name in "buttons" is the tap tempo button, not a sequence */
export const TAP_BUTTON_NAME = 'tap';

const TAP_TIMEOUT_MS = 2000; // a longer pause starts a new tap series
const TAP_AVERAGE = 4; // the tempo is the average of the last intervals between taps
const TAP_DEBOUNCE_MS = ((60000 / BPM_MAX) * 3) / 4; // a tap sooner than this after the last one is a bounce
export const TAP_LATENCY_MAX = 1000;

export const clampBpm = (bpm: number) => Math.min(BPM_MAX, Math.max(BPM_MIN, bpm));

/** ms of one beat at REFERENCE_BPM */
export const BEAT_MS = 60000 / REFERENCE_BPM;

/** note lengths for the arp: ms at REFERENCE_BPM */
export const NOTE_VALUES: { label: string; ms: number }[] = [
  { label: '1/4', ms: BEAT_MS },
  { label: '1/8', ms: BEAT_MS / 2 },
  { label: '1/8 T', ms: BEAT_MS / 3 },
  { label: '1/16', ms: BEAT_MS / 4 },
  { label: '1/16 quint.', ms: BEAT_MS / 5 },
  { label: '1/16 T (sext.)', ms: BEAT_MS / 6 },
  { label: '1/32 sept.', ms: BEAT_MS / 7 },
  { label: '1/32', ms: BEAT_MS / 8 },
];

/** steps per beat (a sequence's division) */
export const DIVISIONS: { division: number; label: string }[] = [
  { division: 1, label: '1/4' },
  { division: 2, label: '1/8' },
  { division: 3, label: '1/8 T' },
  { division: 4, label: '1/16' },
  { division: 5, label: '1/16 quint.' },
  { division: 6, label: '1/16 T (sext.)' },
  { division: 7, label: '1/32 sept.' },
  { division: 8, label: '1/32' },
];

/** step length in ms at REFERENCE_BPM, 0 = no grid */
export const stepMs = (division: number) => (division ? BEAT_MS / division : 0);

/** the division whose step is this long (an arp's note length), 0 if none */
export function divisionOf(noteMs: number) {
  const d = DIVISIONS.find((d) => Math.abs(stepMs(d.division) - noteMs) < 0.5);
  return d ? d.division : 0;
}

export class TapTempo {
  private last = -Infinity;
  private intervals: number[] = [];

  /** null on the first tap of a series (it only sets the beat), undefined for a bounce (ignored) */
  tap(now = performance.now()): number | null | undefined {
    const interval = now - this.last;
    if (interval < TAP_DEBOUNCE_MS) return undefined;
    this.last = now;
    if (interval > TAP_TIMEOUT_MS) {
      this.intervals = [];
      return null;
    }
    this.intervals = [interval, ...this.intervals].slice(0, TAP_AVERAGE);
    const sum = this.intervals.reduce((a, b) => a + b, 0);
    return clampBpm((60000 * this.intervals.length) / sum);
  }
}

/** "1.5 beats" etc. for a sequence length in ms (at REFERENCE_BPM) */
export function formatBeats(ms: number) {
  const beats = Math.round((ms / BEAT_MS) * 100) / 100;
  return `${beats} beat${beats === 1 ? '' : 's'}`;
}
