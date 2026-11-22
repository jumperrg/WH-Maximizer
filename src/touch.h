#pragma once
#include <Arduino.h>

// capacitive touch panel used as a button (WT32-SC01: FT6336U on I2C, TOUCH_SDA_GPIO / TOUCH_SCL_GPIO
// in platformio.ini). Boards without them get no touch, touchPressed () is then always false.

void touchBegin ();
bool touchPressed (); // call every loop; returns true once per touch (finger down anywhere on the screen)
