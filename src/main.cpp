#include <Arduino.h>
#include "app.h"
#include "button.h"
#include "config.h"
#include "display.h"
#include "midi_out.h"
#include "sequence.h"
#include "tempo.h"
#include "touch.h"
#include "web_ui.h"
#include "wifi_manager.h"

#define SERIAL_LINE_MAX 8192
#define STATUS_UPDATE_MS 250
#ifndef PRESET_NAME_MAX // per board in platformio.ini
#define PRESET_NAME_MAX 12 // characters that fit next to "P12 " in the status font on the T-Display
#endif

// physical buttons only on boards that define their pins (build_flags in platformio.ini)
#ifdef BUTTON_RIGHT_GPIO
DebouncedButton buttons[] = {
    { BUTTON_RIGHT_GPIO, "right" },
    { BUTTON_LEFT_GPIO, "left" },
};
#define HAS_BUTTONS
#endif
#define TOUCH_BUTTON "touch" // the touch screen plays the sequence mapped to this button name
                             // (with PRESET_ARROWS: the selected preset, which starts as this one)

SequencePlayer player;
float currentValue = 0;
String currentPreset;  // last played sequence
String selectedPreset; // shown on the screen: the last played one, or the one picked with the arrows
bool previewing = false; // the panel shows the picked preset, not the playing one
String serialLine;

// ---------- app.h ----------

// (re)starts a sequence from the beginning, also when another one is still running
bool appPlay (const char *name, String &error) {
    return appPlaySequence (name, configSequence (name), error);
}

bool appPlaySequence (const char *name, JsonVariantConst sequence, String &error) {
    int division = sequenceDivision (sequence);
    if (division < 0 || division > DIVISION_MAX) {
        error = String ("cannot play '") + name + "': 'division' must be 1.." + String (DIVISION_MAX);
        return false;
    }
    std::vector<Keyframe> keyframes;
    if (!buildKeyframes (sequencePoints (sequence), currentValue, keyframes, error)) {
        error = String ("cannot play '") + name + "': " + error;
        return false;
    }
    displaySetSequence (keyframes);
    player.start (std::move (keyframes), division ? tempoMsToNextStep (division) : 0); // on the grid of the beat
    currentPreset = name;
    selectedPreset = currentPreset;
    previewing = false;
    return true;
}

float appValue () {
    return currentValue;
}

const char *appPreset () {
    return currentPreset.c_str ();
}

int appPresetNumber () {
    return currentPreset.isEmpty () ? 0 : configSequenceNumber (currentPreset.c_str ());
}

// ---------- serial commands ----------

void play (const char *name) {
    String error;
    if (!appPlay (name, error))
        Serial.println (error);
}

void buttonPressed (const char *button) {
    const char *seq = configButtonSequence (button);
    Serial.println (String (button) + " pressed -> " + (seq ? seq : "(not mapped)"));
    if (seq && strcmp (seq, TAP_BUTTON_NAME) == 0)
        tempoTap ();
    else if (seq)
        play (seq);
}

void printHelp () {
    Serial.println ("commands:");
    Serial.println ("  {json}       merge into the config and save it, e.g.");
    Serial.println ("               {\"sequences\":{\"up\":[[0,0],[500,127]]},\"buttons\":{\"left\":\"up\"}}");
    Serial.println ("  get          print the current config");
    Serial.println ("  play <name>  play a sequence");
    Serial.println ("  play <name> [points]  play these points (not saved) under that name, e.g. play test [[0,0],[500,127]]");
    Serial.println ("               or a sequence on the beat grid: play test {\"division\":4,\"points\":[[0,0],[125,127]]}");
    Serial.println ("  default      delete the saved config, go back to the built-in one");
    Serial.println ("  tap          tap tempo (or map a button to \"" TAP_BUTTON_NAME "\" in \"buttons\")");
    Serial.println ("  bpm [n]      print / set the tempo, sequences are written at " + String (REFERENCE_BPM) + " BPM");
    Serial.println ("  wifi         Wi-Fi status");
    Serial.println ("  wifi {json}  save Wi-Fi settings and reconnect, e.g. wifi {\"ssid\":\"home\",\"password\":\"secret\"}");
    Serial.println ("  wifi ap      forget the network, use the access point");
    Serial.println ("  wifi default delete the saved Wi-Fi settings, use the built-in data/wifi.json");
}

void handleWifiCommand (String args) {
    args.trim ();
    String error;
    if (args.isEmpty ()) {
        JsonDocument doc;
        wifiStatus (doc.to<JsonObject> ());
        serializeJson (doc, Serial);
        Serial.println ();
    } else if (args == "ap") {
        wifiForget ();
        Serial.println ("ok, switching to the access point");
    } else if (args == "default") {
        wifiRestoreDefault ();
        Serial.println ("ok, using the built-in data/wifi.json");
    } else {
        Serial.println (wifiSave (args.c_str (), error) ? "ok, saved, reconnecting" : "error: " + error);
    }
}

void handleCommand (String line) {
    line.trim ();
    String error;
    if (line.startsWith ("{")) {
        Serial.println (configMerge (line.c_str (), error) ? "ok, saved" : "error: " + error);
    } else if (line == "get") {
        configPrint (Serial);
    } else if (line.startsWith ("play ")) {
        String name = line.substring (5);
        int pointsAt = name.indexOf (" [");
        if (pointsAt < 0)
            pointsAt = name.indexOf (" {");
        if (pointsAt < 0) {
            name.trim ();
            play (name.c_str ());
            return;
        }
        JsonDocument doc;
        DeserializationError parseError = deserializeJson (doc, name.c_str () + pointsAt + 1);
        name = name.substring (0, pointsAt);
        name.trim ();
        if (parseError)
            Serial.println (String ("error: ") + parseError.c_str ());
        else if (!appPlaySequence (name.c_str (), doc.as<JsonVariantConst> (), error))
            Serial.println (error);
    } else if (line == "default") {
        configRestoreDefault ();
        Serial.println ("ok, built-in config restored");
    } else if (line == "tap") {
        tempoTap ();
    } else if (line == "bpm" || line.startsWith ("bpm ")) {
        String arg = line.substring (3);
        arg.trim ();
        if (!arg.isEmpty ()) {
            if (tempoClock ())
                Serial.println ("the tempo follows the MIDI clock");
            else
                tempoSetBpm (arg.toFloat ());
        }
        Serial.printf ("%.1f BPM%s\n", tempoBpm (), tempoClock () ? " (MIDI clock)" : "");
    } else if (line == "wifi" || line.startsWith ("wifi ")) {
        handleWifiCommand (line.substring (4));
    } else {
        printHelp ();
    }
}

// non-blocking: collects characters until the end of the line
void readSerial () {
    while (Serial.available ()) {
        char c = Serial.read ();
        if (c == '\n' || c == '\r') {
            if (serialLine.length () > 0)
                handleCommand (serialLine);
            serialLine = "";
        } else if (serialLine.length () < SERIAL_LINE_MAX) {
            serialLine += c;
        }
    }
}

// ---------- preset arrows ----------

// selects the previous (-1) / next (1) preset, wraps around; shows its graph without playing it
void selectPreset (int step) {
    int count = configSequenceCount ();
    if (count == 0)
        return;
    int number = configSequenceNumber (selectedPreset.c_str ()); // 0 if none / deleted
    number = number == 0 ? (step > 0 ? 1 : count) : (number - 1 + step + count) % count + 1;
    selectedPreset = configSequenceName (number);
    Serial.println ("selected preset " + String (number) + " " + selectedPreset);

    std::vector<Keyframe> keyframes;
    String error;
    if (buildKeyframes (sequencePoints (configSequence (selectedPreset.c_str ())), currentValue, keyframes, error))
        displaySetSequence (keyframes);
    else
        displaySetSequence ({});
    previewing = true;
}

void touchPressedAt (int x, int y) {
    if (int step = displayTempoStepAt (x, y)) {
        Serial.printf ("touch %d, %d (tempo %s)\n", x, y, step > 0 ? "up" : "down");
        if (tempoClock ())
            Serial.println ("the tempo follows the MIDI clock");
        else
            tempoSetBpm (roundf (tempoBpm ()) + step); // whole BPM
        return;
    }
    if (displayTapAt (x, y)) {
        Serial.printf ("touch %d, %d (tap)\n", x, y);
        tempoTap ();
        return;
    }
    int arrow = displayArrowAt (x, y);
    Serial.printf ("touch %d, %d%s\n", x, y, arrow < 0 ? " (left arrow)" : arrow > 0 ? " (right arrow)" : "");
#ifdef PRESET_ARROWS
    if (arrow != 0) {
        selectPreset (arrow);
    } else if (!selectedPreset.isEmpty ()) {
        String name = selectedPreset; // appPlay () assigns selectedPreset
        play (name.c_str ());
    }
#else
    buttonPressed (TOUCH_BUTTON);
#endif
}

// ---------- display status ----------

String presetText () {
    int number = selectedPreset.isEmpty () ? 0 : configSequenceNumber (selectedPreset.c_str ());
    if (number == 0)
        return "P-";
    String name = selectedPreset.length () > PRESET_NAME_MAX ? selectedPreset.substring (0, PRESET_NAME_MAX) : selectedPreset;
    return "P" + String (number) + " " + name;
}

// what a button does: its sequence, "TAP", "" when it is not mapped
String buttonLabel (const char *button) {
    const char *seq = configButtonSequence (button);
    if (seq == nullptr)
        return "";
    if (strcmp (seq, TAP_BUTTON_NAME) == 0)
        return "TAP";
    String label = seq;
    return label.length () > PRESET_NAME_MAX ? label.substring (0, PRESET_NAME_MAX) : label;
}

void updateStatus () {
    static unsigned long last = 0;
    if (millis () - last < STATUS_UPDATE_MS)
        return;
    last = millis ();
    displaySetStatus (wifiStatusText (), presetText ());
    displaySetButtonLabels (buttonLabel ("left"), buttonLabel ("right"));
}

// ---------- main ----------

void setup () {
    Serial.begin (115200);
    serialLine.reserve (256);

    displayBegin ();
    configBegin (); // mounts LittleFS
    midiBegin ();
    tempoBegin ();
    wifiBegin ();
    webBegin ();
#ifdef HAS_BUTTONS
    for (DebouncedButton &b : buttons)
        b.begin ();
#endif
    touchBegin ();
#ifdef PRESET_ARROWS
    if (const char *seq = configButtonSequence (TOUCH_BUTTON)) {
        selectedPreset = seq;
        selectPreset (0); // shows its graph
    } else {
        selectPreset (1); // first preset
    }
#endif

    displaySetStatus (wifiStatusText (), presetText ());
    displayShow (currentValue);
    midiSendValue (roundValue (currentValue));
    printHelp ();
}

void loop () {
#ifdef HAS_BUTTONS
    for (DebouncedButton &b : buttons)
        if (b.pressed ())
            buttonPressed (b.name);
#endif
    int x, y;
    if (touchPressed (x, y))
        touchPressedAt (x, y);

    readSerial ();
    tempoLoop ();
    wifiLoop ();
    webLoop ();

    if (player.update (currentValue, tempoScale ()))
        midiSendValue (roundValue (currentValue));
    displaySetPosition (previewing ? -1 : player.position ());
    updateStatus ();
    displaySetTempo ((int) (tempoBpm () + 0.5f), tempoClock (), tempoBeat ());
    displayShow (currentValue); // redraws only when the value or the status changed
}
