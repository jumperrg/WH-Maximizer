#include "sequence.h"

// number or [min, max] (random, inclusive)
static bool readNumber (JsonVariantConst v, float &out, const char *what, String &error) {
    if (v.is<float> ()) {
        out = v.as<float> ();
        return true;
    }
    JsonArrayConst range = v.as<JsonArrayConst> ();
    if (range.size () == 2 && range[0].is<int> () && range[1].is<int> ()) {
        int lo = range[0], hi = range[1];
        if (lo > hi)
            std::swap (lo, hi);
        out = random (lo, hi + 1);
        return true;
    }
    error = String ("'") + what + "' must be a number or [min, max]";
    return false;
}

static bool readValue (JsonVariantConst v, float &out, const char *what, String &error) {
    if (!readNumber (v, out, what, error))
        return false;
    out = constrain (out, 0, VALUE_MAX);
    return true;
}

bool buildKeyframes (JsonArrayConst steps, float startValue, std::vector<Keyframe> &out, String &error) {
    out.clear ();
    if (steps.isNull ()) {
        error = "sequence must be an array of steps";
        return false;
    }

    float t = 0;
    float value = startValue;
    out.push_back ({ 0, value, false });

    int stepIndex = 0;
    for (JsonVariantConst step : steps) {
        String where = "step " + String (stepIndex++) + ": ";
        if (!step.is<JsonObjectConst> ()) {
            error = where + "must be an object";
            return false;
        }
        bool hasJump = !step["jump"].isNull ();
        bool hasRamp = !step["ramp"].isNull ();
        bool hasHold = !step["hold"].isNull ();
        if (hasJump && hasRamp) {
            error = where + "'jump' and 'ramp' cannot be in the same step";
            return false;
        }
        if (!hasJump && !hasRamp && !hasHold) {
            error = where + "needs 'jump', 'ramp' or 'hold'";
            return false;
        }

        float count = 1;
        if (!step["count"].isNull () && !readNumber (step["count"], count, "count", error)) {
            error = where + error;
            return false;
        }

        for (int i = 0; i < (int) count; i++) {
            float target;
            if (hasJump) {
                if (!readValue (step["jump"], target, "jump", error)) {
                    error = where + error;
                    return false;
                }
                value = target;
                out.push_back ({ (unsigned long) t, value, false });
            } else if (hasRamp) {
                if (!readValue (step["ramp"], target, "ramp", error)) {
                    error = where + error;
                    return false;
                }
                float ms;
                if (step["ms"].is<float> () && step["ms"].as<float> () >= 0) {
                    ms = step["ms"];
                } else if (step["rate"].is<float> () && step["rate"].as<float> () > 0) {
                    ms = fabsf (target - value) * 1000 / step["rate"].as<float> ();
                } else {
                    error = where + "'ramp' needs 'ms' >= 0 or 'rate' > 0";
                    return false;
                }
                t += ms;
                value = target;
                out.push_back ({ (unsigned long) t, value, true });
            }
            if (hasHold) {
                float hold;
                if (!readNumber (step["hold"], hold, "hold", error) || hold < 0) {
                    error = where + "'hold' must be a number >= 0 or [min, max]";
                    return false;
                }
                t += hold;
                out.push_back ({ (unsigned long) t, value, false });
            }
            if (out.size () > MAX_KEYFRAMES) {
                error = "too many keyframes (max " + String (MAX_KEYFRAMES) + ")";
                return false;
            }
        }
    }
    return true;
}

void SequencePlayer::start (std::vector<Keyframe> &&newKeyframes) {
    keyframes = std::move (newKeyframes);
    startMs = millis ();
    segment = 1;
    active = !keyframes.empty ();
}

bool SequencePlayer::update (float &value) {
    if (!active)
        return false;

    unsigned long t = millis () - startMs;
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
    value = b.ramp ? a.value + (b.value - a.value) * (t - a.t) / (float) (b.t - a.t) : a.value;
    return true;
}
