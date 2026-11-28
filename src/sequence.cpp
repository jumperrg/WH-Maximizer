#include "sequence.h"

bool buildKeyframes (JsonArrayConst points, float startValue, std::vector<Keyframe> &out, String &error) {
    out.clear ();
    if (points.isNull ()) {
        error = "sequence must be an array of [ms, value] points";
        return false;
    }

    out.push_back ({ 0, startValue });
    int index = 0;
    for (JsonVariantConst point : points) {
        String where = "point " + String (index++) + ": ";
        JsonArrayConst p = point.as<JsonArrayConst> ();
        if (p.size () != 2 || !p[0].is<float> () || !p[1].is<float> ()) {
            error = where + "must be [ms, value]";
            return false;
        }
        float t = p[0], value = p[1];
        if (t < out.back ().t) {
            error = where + "time must be >= " + String (out.back ().t) + " ms (the previous point)";
            return false;
        }
        if (value < 0 || value > VALUE_MAX) {
            error = where + "value must be 0.." + String (VALUE_MAX);
            return false;
        }
        out.push_back ({ (unsigned long) t, value });
        if (out.size () > MAX_KEYFRAMES - 1) { // room for the return to 0
            error = "too many points (max " + String (MAX_KEYFRAMES - 2) + ")";
            return false;
        }
    }
    if (out.back ().value != 0) // every sequence ends at 0
        out.push_back ({ out.back ().t, 0 });
    return true;
}

void SequencePlayer::start (std::vector<Keyframe> &&newKeyframes, long delayMs) {
    keyframes = std::move (newKeyframes);
    lastMs = millis () + delayMs;
    positionMs = 0;
    segment = 1;
    active = !keyframes.empty ();
}

bool SequencePlayer::update (float &value, float speed) {
    if (!active)
        return false;

    unsigned long now = millis ();
    if ((long) (now - lastMs) < 0)
        return false; // waits for its step
    positionMs += (now - lastMs) * speed; // a tempo change only changes the speed from here on
    lastMs = now;
    float t = positionMs;
    size_t current = keyframes.size (); // segment that contains t, size () = past the last keyframe
    for (size_t i = 1; i < keyframes.size (); i++) {
        if (t < keyframes[i].t) {
            current = i;
            break;
        }
    }
    // keyframes passed since the last update are reported once, so the top / bottom of a ramp
    // is always reached (on the screen and over MIDI), even when an update comes a bit late
    if (current > segment && segment < keyframes.size ()) {
        while (segment + 1 < current && keyframes[segment + 1].t == keyframes[segment].t)
            segment++; // keyframes at the same time: only the last one is a real value
        value = keyframes[segment].value;
        segment = current;
        return true;
    }
    segment = current;

    if (current == keyframes.size ()) {
        value = keyframes.back ().value;
        active = false;
        return true; // report the final value once
    }
    const Keyframe &a = keyframes[current - 1], &b = keyframes[current];
    value = a.value + (b.value - a.value) * (t - a.t) / (b.t - a.t); // b.t > t >= a.t
    return true;
}
