#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include <vector>

#define VALUE_MAX 127
#define MAX_KEYFRAMES 256

// the whole number shown on the screen and sent over MIDI
inline int roundValue (float value) {
    return (int) (value + 0.5f);
}

// ramp: value changes linearly from the previous keyframe; otherwise it jumps at time t
struct Keyframe {
    unsigned long t; // ms since sequence start
    float value;     // 0 .. VALUE_MAX
    bool ramp;
};

// Turns a JSON step list into keyframes. Random values / counts are resolved here, so call it on every start.
// Steps (values 0..127; any number can also be [min, max] = random in that range):
//   { "jump": v }               set the value immediately
//   { "ramp": v, "ms": t }      go linearly to v in t ms
//   { "ramp": v, "rate": r }    go linearly to v at r values per second
//   "hold": t                   (any step) stay at the value for t ms afterwards; { "hold": t } alone = pause
//   "count": n                  (any step) repeat the step n times
bool buildKeyframes (JsonArrayConst steps, float startValue, std::vector<Keyframe> &out, String &error);

class SequencePlayer {
public:
    // (re)starts from the beginning, replacing whatever was playing
    void start (std::vector<Keyframe> &&keyframes);
    // value at the current time; returns false when nothing is playing
    bool update (float &value);

private:
    std::vector<Keyframe> keyframes;
    unsigned long startMs = 0;
    size_t segment = 1; // keyframes[segment - 1 .. segment] at the last update; keyframes.size () = past the end
    bool active = false;
};
