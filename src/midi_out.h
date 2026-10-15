#pragma once

void midiBegin ();
// sends a control change (channel / cc from the config) when the value (0..127) differs from the last one sent
void midiSendValue (int value);
