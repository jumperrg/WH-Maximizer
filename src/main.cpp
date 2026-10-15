#include <Arduino.h>
#include "button.h"
#include "config.h"
#include "display.h"
#include "midi_out.h"
#include "sequence.h"

#define BUTTON1_GPIO 35 // right button (GPIO35 has no internal pull-up, the board has an external one)
#define BUTTON2_GPIO 0  // left button
#define SERIAL_LINE_MAX 8192

DebouncedButton buttons[] = {
    { BUTTON1_GPIO, "right" },
    { BUTTON2_GPIO, "left" },
};

SequencePlayer player;
float currentValue = 0;
String serialLine;

// (re)starts a sequence from the beginning, also when another one is still running
void play (const char *name) {
    std::vector<Keyframe> keyframes;
    String error;
    if (!buildKeyframes (configSequence (name), currentValue, keyframes, error)) {
        Serial.println (String ("cannot play '") + name + "': " + error);
        return;
    }
    player.start (std::move (keyframes));
}

void printHelp () {
    Serial.println ("commands:");
    Serial.println ("  {json}       merge into the config and save it, e.g.");
    Serial.println ("               {\"sequences\":{\"up\":[{\"jump\":0},{\"ramp\":127,\"ms\":500}]},\"buttons\":{\"left\":\"up\"}}");
    Serial.println ("  get          print the current config");
    Serial.println ("  play <name>  play a sequence");
    Serial.println ("  default      delete the saved config, go back to the built-in one");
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

void setup () {
    Serial.begin (115200);
    serialLine.reserve (256);

    displayBegin ();
    configBegin ();
    midiBegin ();
    for (DebouncedButton &b : buttons)
        b.begin ();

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

    if (player.update (currentValue)) {
        midiSendValue (roundValue (currentValue));
        displayShow (currentValue);
    }
}
