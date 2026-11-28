#pragma once
#include <Arduino.h>

// capacitive touch panel used as a button (WT32-SC01: FT6336U on I2C, TOUCH_SDA_GPIO / TOUCH_SCL_GPIO
// in platformio.ini). Boards without them get no touch, touchPressed () is then always false.

void touchBegin ();
// call every loop; returns true once per touch (finger down), with its screen coordinates
// (TOUCH_FLIP_X / TOUCH_FLIP_Y in platformio.ini if the touch panel is mirrored against the display)
bool touchPressed (int &x, int &y);
