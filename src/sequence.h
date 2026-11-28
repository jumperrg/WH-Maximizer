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

// the value goes linearly from the previous keyframe to this one
struct Keyframe {
    unsigned long t; // ms since sequence start
    float value;     // 0 .. VALUE_MAX
};

// Turns a sequence into keyframes, starting from startValue (the current value) at 0 ms.
// A sequence is a list of [ms, value] points (ms since the start, not decreasing; value 0..127):
//   straight lines between the points; two points at the same time = a jump;
//   a first point after 0 ms = a glide from the current value;
//   at the time of the last point the value jumps to 0 (every sequence ends at 0)
bool buildKeyframes (JsonArrayConst points, float startValue, std::vector<Keyframe> &out, String &error);

class SequencePlayer {
public:
    // (re)starts from the beginning, replacing whatever was playing
    void start (std::vector<Keyframe> &&keyframes);
    // value at the current time; returns false when nothing is playing
    bool update (float &value);
    // ms since the start, -1 when nothing is playing
    long position () const { return active ? (long) (millis () - startMs) : -1; }

private:
    std::vector<Keyframe> keyframes;
    unsigned long startMs = 0;
    size_t segment = 1; // keyframes[segment - 1 .. segment] at the last update; keyframes.size () = past the end
    bool active = false;
};
