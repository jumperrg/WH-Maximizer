#pragma once
#include <Arduino.h>

void displayBegin ();
void displayShow (float value); // value 0 .. VALUE_MAX; redraws only when the picture changes
// small status lines: top (IP address / Wi-Fi), bottom (preset); shown with the next displayShow ()
void displaySetStatus (const String &top, const String &bottom);
