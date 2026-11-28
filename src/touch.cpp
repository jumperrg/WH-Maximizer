#include "touch.h"

#ifdef TOUCH_SDA_GPIO

#include <Wire.h>

#define FT6336_ADDRESS 0x38
#define FT6336_TD_STATUS 0x02 // low nibble: number of touch points (0..2), followed by P1_XH, P1_XL, P1_YH, P1_YL
#define TOUCH_POLL_MS 20      // also debounces: a touch has to be released for one poll before the next one counts

static bool lastTouched = false;
static unsigned long lastPoll = 0;

static bool readTouched (int &x, int &y) {
    Wire.beginTransmission (FT6336_ADDRESS);
    Wire.write (FT6336_TD_STATUS);
    if (Wire.endTransmission (false) != 0 || Wire.requestFrom (FT6336_ADDRESS, 5) != 5)
        return false;
    uint8_t r[5];
    for (uint8_t &b : r)
        b = Wire.read ();
    uint8_t points = r[0] & 0x0F;
    if (points < 1 || points > 2) // 0x0F etc. = invalid
        return false;
    x = ((r[1] & 0x0F) << 8) | r[2];
    y = ((r[3] & 0x0F) << 8) | r[4];
#ifdef TOUCH_FLIP_X
    x = TFT_WIDTH - 1 - x;
#endif
#ifdef TOUCH_FLIP_Y
    y = TFT_HEIGHT - 1 - y;
#endif
    return true;
}

void touchBegin () {
    Wire.begin (TOUCH_SDA_GPIO, TOUCH_SCL_GPIO, 400000);
    Wire.beginTransmission (FT6336_ADDRESS);
    if (Wire.endTransmission () != 0)
        Serial.println ("touch controller not found");
}

bool touchPressed (int &x, int &y) {
    if (millis () - lastPoll < TOUCH_POLL_MS)
        return false;
    lastPoll = millis ();
    bool touched = readTouched (x, y);
    bool pressed = touched && !lastTouched;
    lastTouched = touched;
    return pressed;
}

#else

void touchBegin () {}
bool touchPressed (int &, int &) { return false; }

#endif
