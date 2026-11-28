#pragma once
#include <Arduino.h>

// Tempo: tap tempo, or the MIDI clock (24 ticks per beat) received on MIDI in (MIDI_RX_GPIO) while it runs.
// Sequences are written in ms at REFERENCE_BPM and play faster / slower with the tempo.
#define REFERENCE_BPM 120
#define BPM_MIN 30
#define BPM_MAX 300
#define TAP_BUTTON_NAME "tap" // map a button to this name in the config ("buttons") to make it the tap button

void tempoBegin (); // after midiBegin () (it opens the UART)
void tempoLoop ();  // call every loop: follows the MIDI clock, falls back to the tap tempo when it stops
void tempoTap ();   // ignored while the MIDI clock runs, and when it comes too soon after the last one (a bounce)
void tempoSetBpm (float bpm); // clamped to BPM_MIN .. BPM_MAX; ignored while the MIDI clock runs
float tempoBpm ();
bool tempoClock (); // true while the tempo comes from the MIDI clock
// playback speed of the sequences: 1 at REFERENCE_BPM
inline float tempoScale () {
    return tempoBpm () / REFERENCE_BPM;
}
// true for a short moment on every beat (the blinking tap button); with taps the beats come
// configTapLatency () ms after them
bool tempoBeat ();
// ms until the next step of a beat split into division steps (to start a sequence on it);
// <= 0 when a step was just now (that many ms ago): a trigger a bit late still counts as on it
long tempoMsToNextStep (int division);
