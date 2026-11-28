// Mirrors the firmware config (data/config.json, src/sequence.h)

/** [ms since the start, value 0..127]; straight lines between points, two points at the same time = a jump */
export type Point = [number, number];

/** on the beat grid: starts on the next step (division steps per beat), points snap to the steps */
export interface GridSequence {
  division?: number; // 1..DIVISION_MAX
  points: Point[];
}
/** plain points (start at once), or points on the beat grid */
export type Sequence = Point[] | GridSequence;

export interface Config {
  midi?: { channel?: number; cc?: number };
  /** tapLatency: ms the beat comes after a tap (< 0: before it) */
  tempo?: { tapLatency?: number };
  buttons?: Record<string, string>; // sequence name, or "tap" (TAP_BUTTON_NAME): tap tempo
  sequences: Record<string, Sequence>;
}

export const VALUE_MAX = 127;
export const MAX_KEYFRAMES = 256;
export const DIVISION_MAX = 8;
export const MAX_POINTS = MAX_KEYFRAMES - 2; // + the start keyframe and the return to 0
export const DEFAULT_MIDI_CHANNEL = 1;
export const DEFAULT_MIDI_CC = 11;
/** buttons the firmware knows (src/main.cpp) */
export const DEVICE_BUTTONS = ['right', 'left'];
