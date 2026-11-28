#pragma once
#include <Arduino.h>
#include <vector>
#include "sequence.h"

void displayBegin ();
void displayShow (float value); // value 0 .. VALUE_MAX; redraws only what changed in the picture
// small status lines: top (IP address / Wi-Fi), bottom (preset); shown with the next displayShow ()
void displaySetStatus (const String &top, const String &bottom);
// sequence panel at the bottom (boards with SEQUENCE_PANEL_HEIGHT in platformio.ini, ignored otherwise):
// graph of the playing sequence and a playhead at ms since its start (-1 = no playhead)
void displaySetSequence (const std::vector<Keyframe> &keyframes);
void displaySetPosition (long ms);
// preset arrows on the left and right side (boards with PRESET_ARROWS): -1 = (x, y) is on the left one, 1 = right, 0 = none
int displayArrowAt (int x, int y);
