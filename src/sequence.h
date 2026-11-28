#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include <vector>

#define VALUE_MAX 127
#define MAX_KEYFRAMES 256
#define DIVISION_MAX 8 // steps per beat: 1 = quarter notes, 2 = 8ths, 3 = 8th triplets, 4 = 16ths, 6 = sextuplets, 8 = 32nds

// A sequence is a list of points, or { "division": 1..DIVISION_MAX, "points": [...] }: then it starts on the
// next step of the beat (the tap tempo / the MIDI clock) and its points are meant to be on that grid.
inline JsonArrayConst sequencePoints (JsonVariantConst sequence) {
    return sequence.is<JsonObjectConst> () ? sequence["points"].as<JsonArrayConst> () : sequence.as<JsonArrayConst> ();
}
inline int sequenceDivision (JsonVariantConst sequence) { // 0 = none: starts at once
    return sequence["division"] | 0;
}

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
    // (re)starts from the beginning, replacing whatever was playing; delayMs > 0: starts that much later
    // (the value stays until then), < 0: started that long ago (a trigger that came just after a step)
    void start (std::vector<Keyframe> &&keyframes, long delayMs = 0);
    // value at the current time; returns false when nothing is playing.
    // speed: sequence ms per real ms since the last update (the tempo, 1 = as written)
    bool update (float &value, float speed = 1);
    // sequence ms since the start, -1 when nothing is playing
    long position () const { return active ? (long) positionMs : -1; }

private:
    std::vector<Keyframe> keyframes;
    unsigned long lastMs = 0; // millis () at the last update / when it starts
    float positionMs = 0;     // sequence time, advances with the speed
    size_t segment = 1; // keyframes[segment - 1 .. segment] at the last update; keyframes.size () = past the end
    bool active = false;
};
