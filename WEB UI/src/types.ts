// Mirrors the firmware config (data/config.json, src/sequence.h)

/** a number, or [min, max] = random in that range (resolved on every start) */
export type Num = number | [number, number];

export interface Step {
  jump?: Num; // set the value immediately
  ramp?: Num; // go linearly to the value ...
  ms?: number; // ... in ms
  rate?: number; // ... or at rate values per second
  hold?: Num; // stay at the value for hold ms afterwards
  count?: Num; // repeat the step
}

export interface Config {
  midi?: { channel?: number; cc?: number };
  buttons?: Record<string, string>;
  sequences: Record<string, Step[]>;
}

export const VALUE_MAX = 127;
export const MAX_KEYFRAMES = 256;
export const DEFAULT_MIDI_CHANNEL = 1;
export const DEFAULT_MIDI_CC = 11;
/** buttons the firmware knows (src/main.cpp) */
export const DEVICE_BUTTONS = ['right', 'left'];
