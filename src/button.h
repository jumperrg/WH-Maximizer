#pragma once
#include <Arduino.h>

#define BOUNCING_MS 5 // 1 ms should be enough, take 5 ms to be on the safe side

class DebouncedButton {
public:
    DebouncedButton (uint8_t pin, const char *name) : pin (pin), name (name) {}

    void begin () {
        pinMode (pin, INPUT_PULLUP);
        lastState = lastReportedState = digitalRead (pin);
        lastChange = millis ();
    }

    // call every loop; returns true once per (debounced) press
    bool pressed () {
        uint8_t newState = digitalRead (pin);
        if (newState != lastState) {
            lastState = newState;
            lastChange = millis ();
        } else if (lastReportedState != lastState && millis () - lastChange >= BOUNCING_MS) {
            lastReportedState = lastState;
            return lastState == LOW;
        }
        return false;
    }

    const uint8_t pin;
    const char *const name;

private:
    uint8_t lastState;
    uint8_t lastReportedState;
    unsigned long lastChange;
};
