#include "tempo.h"
#include "config.h"

#define TAP_TIMEOUT_MS 2000 // a longer pause starts a new tap series (= BPM_MIN)
#define TAP_AVERAGE 4       // the tempo is the average of the last intervals between taps
#define TAP_DEBOUNCE_MS (60000 / BPM_MAX * 3 / 4) // a tap sooner than this after the last one is a bounce
#define CLOCK_TICKS_PER_BEAT 24
#define CLOCK_WINDOW (2 * CLOCK_TICKS_PER_BEAT) // ticks the clock tempo is measured over
#define CLOCK_TIMEOUT_MS 500 // no tick for this long = the clock stopped (a tick every 500 ms = 5 BPM)
#define CLOCK_SMOOTHING 0.1f // low-pass on the measured clock tempo, against the jitter of the polling
#define BEAT_FLASH_MS 80
#define STEP_LATE_MS 30 // a trigger up to this late (at most a third of a step) still starts on the step it missed

#define MIDI_CLOCK 0xF8
#define MIDI_START 0xFA

static float manualBpm = REFERENCE_BPM; // tap tempo / set by a command
static unsigned long tapOriginMs = 0;   // start of a beat: the last tap + the latency
static unsigned long lastTapMs = 0;
static unsigned long tapIntervals[TAP_AVERAGE];
static int tapCount = 0; // intervals in tapIntervals

// written by the MIDI-in task, read by the loop
static volatile float clockBpm = 0;          // 0 = not measured yet
static volatile unsigned long lastTickMs = 0;
static volatile unsigned long clockBeatMs = 0; // last tick that started a beat

static bool clockActive = false;

// Polls MIDI in every ms in its own task: the loop can be blocked for tens of ms by a screen redraw,
// which would make the tick times (and the measured tempo) jumpy. Only the one-byte real-time messages
// are used, they can come anywhere in the stream, so nothing else has to be parsed.
static void midiInTask (void *) {
    unsigned long ticks[CLOCK_WINDOW + 1]; // micros () of the last ticks, ring buffer
    int count = 0, beatTick = 0;
    for (;;) {
        while (Serial2.available ()) {
            int b = Serial2.read ();
            unsigned long now = micros ();
            if (b == MIDI_START) {
                beatTick = 0; // the next tick is the first beat
            } else if (b == MIDI_CLOCK) {
                if (millis () - lastTickMs > CLOCK_TIMEOUT_MS)
                    count = 0; // the clock (re)started: old ticks do not count
                lastTickMs = millis ();
                if (beatTick == 0)
                    clockBeatMs = lastTickMs;
                beatTick = (beatTick + 1) % CLOCK_TICKS_PER_BEAT;

                ticks[count % (CLOCK_WINDOW + 1)] = now;
                count++;
                if (count > CLOCK_WINDOW) {
                    unsigned long span = now - ticks[count % (CLOCK_WINDOW + 1)]; // over CLOCK_WINDOW ticks
                    float bpm = 60e6f * CLOCK_WINDOW / CLOCK_TICKS_PER_BEAT / span;
                    clockBpm = clockBpm == 0 ? bpm : clockBpm + (bpm - clockBpm) * CLOCK_SMOOTHING;
                }
            }
        }
        vTaskDelay (1);
    }
}

void tempoBegin () {
    xTaskCreatePinnedToCore (midiInTask, "midiIn", 2048, nullptr, 2, nullptr, 0); // loop () runs on core 1
}

void tempoLoop () {
    bool active = clockBpm > 0 && millis () - lastTickMs <= CLOCK_TIMEOUT_MS;
    if (active == clockActive)
        return;
    clockActive = active;
    if (active) {
        Serial.printf ("MIDI clock: %.1f BPM\n", clockBpm);
    } else {
        manualBpm = constrain ((float) clockBpm, BPM_MIN, BPM_MAX); // keeps the last clock tempo
        tapOriginMs = clockBeatMs;
        clockBpm = 0;
        Serial.printf ("MIDI clock stopped, tempo %.1f BPM\n", manualBpm);
    }
}

void tempoTap () {
    if (clockActive) {
        Serial.println ("tap ignored, the tempo follows the MIDI clock");
        return;
    }
    unsigned long now = millis ();
    unsigned long interval = now - lastTapMs;
    if (interval < TAP_DEBOUNCE_MS)
        return;
    lastTapMs = now;
    tapOriginMs = now + configTapLatency ();
    if (interval > TAP_TIMEOUT_MS) {
        tapCount = 0; // first tap of a series: only sets the beat
        return;
    }
    memmove (tapIntervals + 1, tapIntervals, sizeof (tapIntervals) - sizeof (tapIntervals[0]));
    tapIntervals[0] = interval;
    tapCount = min (tapCount + 1, TAP_AVERAGE);
    unsigned long sum = 0;
    for (int i = 0; i < tapCount; i++)
        sum += tapIntervals[i];
    manualBpm = constrain (60000.0f * tapCount / sum, BPM_MIN, BPM_MAX);
    Serial.printf ("tap tempo: %.1f BPM\n", manualBpm);
}

void tempoSetBpm (float bpm) {
    if (clockActive)
        return;
    manualBpm = constrain (bpm, BPM_MIN, BPM_MAX);
}

float tempoBpm () {
    return clockActive ? clockBpm : manualBpm;
}

bool tempoClock () {
    return clockActive;
}

bool tempoBeat () {
    unsigned long period = (unsigned long) (60000 / tempoBpm ());
    unsigned long origin = clockActive ? clockBeatMs : tapOriginMs;
    long since = (long) (millis () - origin); // < 0 when the latency puts the beat after now
    return ((since % (long) period) + period) % period < BEAT_FLASH_MS;
}

long tempoMsToNextStep (int division) {
    float step = 60000.0f / tempoBpm () / max (division, 1);
    unsigned long origin = clockActive ? clockBeatMs : tapOriginMs;
    float phase = fmodf ((float) (long) (millis () - origin), step); // ms since the last step
    if (phase < 0)
        phase += step;
    if (phase <= min ((float) STEP_LATE_MS, step / 3))
        return -(long) phase;
    return (long) (step - phase + 0.5f);
}
