#include "config.h"
#include "sequence.h"
#include <LittleFS.h>

#define CONFIG_PATH "/config.json"
#define DEFAULT_MIDI_CHANNEL 1
#define DEFAULT_MIDI_CC 11 // Whammy treadle position

// data/config.json, embedded via board_build.embed_txtfiles in platformio.ini
extern const char defaultConfigJson[] asm ("_binary_data_config_json_start");

static JsonDocument config;

static bool validInt (JsonVariantConst v, int lo, int hi) {
    return v.isNull () || (v.is<int> () && v.as<int> () >= lo && v.as<int> () <= hi);
}

static bool validate (JsonDocument &doc, String &error) {
    if (!doc["midi"].isNull () && !doc["midi"].is<JsonObject> ()) {
        error = "'midi' must be an object";
        return false;
    }
    if (!validInt (doc["midi"]["channel"], 1, 16)) {
        error = "'midi.channel' must be 1..16";
        return false;
    }
    if (!validInt (doc["midi"]["cc"], 0, 127)) {
        error = "'midi.cc' must be 0..127";
        return false;
    }

    JsonObject sequences = doc["sequences"];
    if (sequences.isNull ()) {
        error = "'sequences' must be an object";
        return false;
    }
    std::vector<Keyframe> keyframes;
    for (JsonPair seq : sequences) {
        if (!buildKeyframes (seq.value (), 0, keyframes, error)) {
            error = "sequence '" + String (seq.key ().c_str ()) + "': " + error;
            return false;
        }
    }
    if (!doc["buttons"].isNull () && !doc["buttons"].is<JsonObject> ()) {
        error = "'buttons' must be an object";
        return false;
    }
    for (JsonPair button : doc["buttons"].as<JsonObject> ()) {
        const char *seq = button.value ();
        if (seq == nullptr || sequences[seq].isNull ()) {
            error = "button '" + String (button.key ().c_str ()) + "': unknown sequence";
            return false;
        }
    }
    return true;
}

static bool parseAndValidate (JsonDocument &doc, const char *json, String &error) {
    DeserializationError err = deserializeJson (doc, json);
    if (err) {
        error = String ("JSON: ") + err.c_str ();
        return false;
    }
    return validate (doc, error);
}

static void loadDefault () {
    String error;
    if (!parseAndValidate (config, defaultConfigJson, error))
        Serial.println ("built-in config is invalid: " + error);
}

static void save () {
    File f = LittleFS.open (CONFIG_PATH, "w");
    if (!f) {
        Serial.println ("cannot write " CONFIG_PATH);
        return;
    }
    serializeJson (config, f);
    f.close ();
}

// also mounts LittleFS for the other modules (Wi-Fi settings, web UI files)
void configBegin () {
    if (!LittleFS.begin (true)) { // true = format on first use
        Serial.println ("LittleFS mount failed, using built-in config");
        loadDefault ();
        return;
    }
    File f = LittleFS.open (CONFIG_PATH, "r");
    if (!f) {
        Serial.println ("no " CONFIG_PATH ", using built-in config");
        loadDefault ();
        return;
    }
    String json = f.readString ();
    f.close ();
    String error;
    if (parseAndValidate (config, json.c_str (), error)) {
        Serial.println ("loaded " CONFIG_PATH);
    } else {
        Serial.println (CONFIG_PATH " is invalid (" + error + "), using built-in config");
        loadDefault ();
    }
}

bool configMerge (const char *json, String &error) {
    JsonDocument changes;
    DeserializationError err = deserializeJson (changes, json);
    if (err) {
        error = String ("JSON: ") + err.c_str ();
        return false;
    }
    if (!changes.is<JsonObject> ()) {
        error = "expected a JSON object";
        return false;
    }

    JsonDocument candidate = config;
    for (JsonPair section : changes.as<JsonObject> ()) {
        String name = section.key ().c_str ();
        if ((name != "sequences" && name != "buttons" && name != "midi") || !section.value ().is<JsonObject> ()) {
            error = "only 'midi', 'sequences' and 'buttons' objects can be changed";
            return false;
        }
        for (JsonPair entry : section.value ().as<JsonObject> ()) {
            String key = entry.key ().c_str ();
            if (entry.value ().isNull ())
                candidate[name].remove (key);
            else
                candidate[name][key] = entry.value ();
        }
    }
    if (!validate (candidate, error))
        return false;

    config = candidate;
    save ();
    return true;
}

bool configReplace (const char *json, String &error) {
    JsonDocument candidate;
    if (!parseAndValidate (candidate, json, error))
        return false;
    config = candidate;
    save ();
    return true;
}

void configRestoreDefault () {
    LittleFS.remove (CONFIG_PATH);
    loadDefault ();
}

void configPrint (Print &out) {
    serializeJsonPretty (config, out);
    out.println ();
}

void configToString (String &out) {
    serializeJson (config, out);
}

JsonArrayConst configSequence (const char *name) {
    return config["sequences"][name];
}

int configSequenceNumber (const char *name) {
    int number = 1;
    for (JsonPair seq : config["sequences"].as<JsonObject> ()) {
        if (strcmp (seq.key ().c_str (), name) == 0)
            return number;
        number++;
    }
    return 0;
}

int configSequenceCount () {
    return config["sequences"].as<JsonObjectConst> ().size ();
}

const char *configSequenceName (int number) {
    for (JsonPairConst seq : config["sequences"].as<JsonObjectConst> ())
        if (--number == 0)
            return seq.key ().c_str ();
    return nullptr;
}

const char *configButtonSequence (const char *button) {
    return config["buttons"][button];
}

int configMidiChannel () {
    return config["midi"]["channel"] | DEFAULT_MIDI_CHANNEL;
}

int configMidiCC () {
    return config["midi"]["cc"] | DEFAULT_MIDI_CC;
}
