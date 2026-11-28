#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>

// implemented in main.cpp, used by the serial and web interfaces

// (re)starts a sequence from the beginning; false + error if it cannot be played
bool appPlay (const char *name, String &error);
// same with points that are not (or not yet) in the config, e.g. the sequence being edited in the web UI
bool appPlayPoints (const char *name, JsonArrayConst points, String &error);
float appValue ();          // current value 0..127
const char *appPreset ();   // name of the last played sequence, "" if none
int appPresetNumber ();     // its 1-based position in the config, 0 if none
