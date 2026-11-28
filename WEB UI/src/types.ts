// Mirrors the firmware config (data/config.json, src/sequence.h)

/** [ms since the start, value 0..127]; straight lines between points, two points at the same time = a jump */
export type Point = [number, number];

export interface Config {
  midi?: { channel?: number; cc?: number };
  buttons?: Record<string, string>;
  sequences: Record<string, Point[]>;
}

export const VALUE_MAX = 127;
export const MAX_KEYFRAMES = 256;
export const MAX_POINTS = MAX_KEYFRAMES - 2; // + the start keyframe and the return to 0
export const DEFAULT_MIDI_CHANNEL = 1;
export const DEFAULT_MIDI_CC = 11;
/** buttons the firmware knows (src/main.cpp) */
export const DEVICE_BUTTONS = ['right', 'left'];
