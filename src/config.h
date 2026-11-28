#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>

// Config = { "midi": { "channel": 1..16, "cc": 0..127 },
//            "tempo": { "tapLatency": -1000..1000 ms, the beat comes this long after a tap (< 0: before it) },
//            "buttons": { "<button>": "<sequence>" or "tap" (tap tempo) },
//            "sequences": { "<sequence>": [ [ms, value], ... ] or { "division": 1..8, "points": [ [ms, value], ... ] } } }
// (see sequence.h; ms are at REFERENCE_BPM, tempo.h)
// Loaded from /config.json on LittleFS; falls back to data/config.json embedded in the firmware.

void configBegin ();
// merges "midi" / "buttons" / "sequences" entries from json into the config (a null value removes an entry),
// validates the result, applies it and saves it to flash
bool configMerge (const char *json, String &error);
// replaces the whole config (validated) and saves it to flash
bool configReplace (const char *json, String &error);
void configRestoreDefault ();
void configPrint (Print &out);
void configToString (String &out); // compact JSON

JsonVariantConst configSequence (const char *name);    // points or { division, points }, null if it does not exist
int configSequenceNumber (const char *name);           // 1-based position in "sequences" (preset number), 0 if missing
int configSequenceCount ();
const char *configSequenceName (int number);           // by 1-based preset number, nullptr if out of range
const char *configButtonSequence (const char *button); // nullptr if the button is not mapped
int configMidiChannel ();                              // 1..16
int configMidiCC ();                                   // 0..127
int configTapLatency ();                               // ms, -1000..1000
