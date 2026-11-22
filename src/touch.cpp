#include "touch.h"

#ifdef TOUCH_SDA_GPIO

#include <Wire.h>

#define FT6336_ADDRESS 0x38
#define FT6336_TD_STATUS 0x02 // low nibble: number of touch points (0..2)
#define TOUCH_POLL_MS 20      // also debounces: a touch has to be released for one poll before the next one counts

static bool lastTouched = false;
static unsigned long lastPoll = 0;

static bool readTouched () {
    Wire.beginTransmission (FT6336_ADDRESS);
    Wire.write (FT6336_TD_STATUS);
    if (Wire.endTransmission (false) != 0 || Wire.requestFrom (FT6336_ADDRESS, 1) != 1)
        return false;
    uint8_t points = Wire.read () & 0x0F;
    return points >= 1 && points <= 2; // 0x0F etc. = invalid
}

void touchBegin () {
    Wire.begin (TOUCH_SDA_GPIO, TOUCH_SCL_GPIO, 400000);
    Wire.beginTransmission (FT6336_ADDRESS);
    if (Wire.endTransmission () != 0)
        Serial.println ("touch controller not found");
}

bool touchPressed () {
    if (millis () - lastPoll < TOUCH_POLL_MS)
        return false;
    lastPoll = millis ();
    bool touched = readTouched ();
    bool pressed = touched && !lastTouched;
    lastTouched = touched;
    return pressed;
}

#else

void touchBegin () {}
bool touchPressed () { return false; }

#endif
