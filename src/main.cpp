#include <Arduino.h>
#include "app.h"
#include "button.h"
#include "config.h"
#include "display.h"
#include "midi_out.h"
#include "sequence.h"
#include "web_ui.h"
#include "wifi_manager.h"

#define BUTTON1_GPIO 35 // right button (GPIO35 has no internal pull-up, the board has an external one)
#define BUTTON2_GPIO 0  // left button
#define SERIAL_LINE_MAX 8192
#define STATUS_UPDATE_MS 250
#define PRESET_NAME_MAX 12 // characters that fit next to "P12 " in the status font

DebouncedButton buttons[] = {
    { BUTTON1_GPIO, "right" },
    { BUTTON2_GPIO, "left" },
};

SequencePlayer player;
float currentValue = 0;
String currentPreset;
String serialLine;

// ---------- app.h ----------

// (re)starts a sequence from the beginning, also when another one is still running
bool appPlay (const char *name, String &error) {
    std::vector<Keyframe> keyframes;
    if (!buildKeyframes (configSequence (name), currentValue, keyframes, error)) {
        error = String ("cannot play '") + name + "': " + error;
        return false;
    }
    player.start (std::move (keyframes));
    currentPreset = name;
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

void printHelp () {
    Serial.println ("commands:");
    Serial.println ("  {json}       merge into the config and save it, e.g.");
    Serial.println ("               {\"sequences\":{\"up\":[{\"jump\":0},{\"ramp\":127,\"ms\":500}]},\"buttons\":{\"left\":\"up\"}}");
    Serial.println ("  get          print the current config");
    Serial.println ("  play <name>  play a sequence");
    Serial.println ("  default      delete the saved config, go back to the built-in one");
    Serial.println ("  wifi         Wi-Fi status");
    Serial.println ("  wifi {json}  save Wi-Fi settings and reconnect, e.g. wifi {\"ssid\":\"home\",\"password\":\"secret\"}");
    Serial.println ("  wifi ap      forget the network, use the access point");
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
        name.trim ();
        play (name.c_str ());
    } else if (line == "default") {
        configRestoreDefault ();
        Serial.println ("ok, built-in config restored");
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

// ---------- display status ----------

String presetText () {
    int number = appPresetNumber ();
    if (number == 0)
        return "P-";
    String name = currentPreset.length () > PRESET_NAME_MAX ? currentPreset.substring (0, PRESET_NAME_MAX) : currentPreset;
    return "P" + String (number) + " " + name;
}

void updateStatus () {
    static unsigned long last = 0;
    if (millis () - last < STATUS_UPDATE_MS)
        return;
    last = millis ();
    displaySetStatus (wifiStatusText (), presetText ());
}

// ---------- main ----------

void setup () {
    Serial.begin (115200);
    serialLine.reserve (256);

    displayBegin ();
    configBegin (); // mounts LittleFS
    midiBegin ();
    wifiBegin ();
    webBegin ();
    for (DebouncedButton &b : buttons)
        b.begin ();

    displaySetStatus (wifiStatusText (), presetText ());
    displayShow (currentValue);
    midiSendValue (roundValue (currentValue));
    printHelp ();
}

void loop () {
    for (DebouncedButton &b : buttons) {
        if (b.pressed ()) {
            const char *seq = configButtonSequence (b.name);
            Serial.println (String (b.name) + " pressed -> " + (seq ? seq : "(not mapped)"));
            if (seq)
                play (seq);
        }
    }

    readSerial ();
    wifiLoop ();
    webLoop ();

    if (player.update (currentValue))
        midiSendValue (roundValue (currentValue));
    updateStatus ();
    displayShow (currentValue); // redraws only when the value or the status changed
}
