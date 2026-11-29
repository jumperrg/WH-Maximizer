#include "touch.h"

#ifdef TOUCH_SDA_GPIO

#include <Wire.h>

#ifndef DISPLAY_ROTATION
#define DISPLAY_ROTATION 2 // as in display.cpp
#endif

#define FT6336_ADDRESS 0x38
#define FT6336_TD_STATUS 0x02 // low nibble: number of touch points (0..2), followed by P1_XH, P1_XL, P1_YH, P1_YL
#define TOUCH_POLL_MS 10      // the time of a touch is known to this (and the loop time)
#define TOUCH_RELEASE_MS 60   // debounce: a touch ends only after no contact for this long, shorter gaps
                              // (the finger rolling / bouncing on the glass) belong to the same touch

enum TouchRead { TOUCH_NONE, TOUCH_DOWN, TOUCH_ERROR };

static bool touching = false;
static unsigned long lastPoll = 0, lastContact = 0;

static TouchRead readTouched (int &x, int &y) {
    Wire.beginTransmission (FT6336_ADDRESS);
    Wire.write (FT6336_TD_STATUS);
    if (Wire.endTransmission (false) != 0 || Wire.requestFrom (FT6336_ADDRESS, 5) != 5)
        return TOUCH_ERROR;
    uint8_t r[5];
    for (uint8_t &b : r)
        b = Wire.read ();
    uint8_t points = r[0] & 0x0F;
    if (points == 0)
        return TOUCH_NONE;
    if (points > 2) // 0x0F etc. = invalid
        return TOUCH_ERROR;
    int rx = ((r[1] & 0x0F) << 8) | r[2]; // in rotation 0: 0 .. TFT_WIDTH - 1, 0 .. TFT_HEIGHT - 1
    int ry = ((r[3] & 0x0F) << 8) | r[4];
    // to the screen coordinates of the display rotation (TFT_eSPI ST7796: 1 = MV, 2 = MY, 3 = MX MY MV)
    switch (DISPLAY_ROTATION) {
    case 1: x = ry; y = TFT_WIDTH - 1 - rx; break;
    case 2: x = TFT_WIDTH - 1 - rx; y = TFT_HEIGHT - 1 - ry; break;
    case 3: x = TFT_HEIGHT - 1 - ry; y = rx; break;
    default: x = rx; y = ry; break;
    }
#if DISPLAY_ROTATION % 2 == 1
    const int w = TFT_HEIGHT, h = TFT_WIDTH;
#else
    const int w = TFT_WIDTH, h = TFT_HEIGHT;
#endif
#ifdef TOUCH_FLIP_X
    x = w - 1 - x;
#endif
#ifdef TOUCH_FLIP_Y
    y = h - 1 - y;
#endif
    return TOUCH_DOWN;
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
    TouchRead read = readTouched (x, y);
    if (read == TOUCH_ERROR) // keeps the state: a glitch on the bus is neither a release nor a touch
        return false;
    if (read == TOUCH_NONE) {
        if (touching && millis () - lastContact >= TOUCH_RELEASE_MS)
            touching = false;
        return false;
    }
    lastContact = millis ();
    if (touching)
        return false;
    touching = true;
    return true;
}

#else

void touchBegin () {}
bool touchPressed (int &, int &) { return false; }

#endif
