#include "wifi_manager.h"
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <WiFi.h>

#define WIFI_PATH "/wifi.json"
#define CONNECT_TIMEOUT_MS 20000
#define RESTART_DELAY_MS 500
#define DEFAULT_HOSTNAME "whammy"
#define DEFAULT_AP_PASSWORD "whammy123" // at least 8 characters, otherwise the access point is open

// data/wifi.json, embedded via board_build.embed_txtfiles in platformio.ini (created empty by
// scripts/default_wifi_json.py when missing); used while there is no /wifi.json on LittleFS
extern const char defaultWifiJson[] asm ("_binary_data_wifi_json_start");

enum class WifiMode { Off, Connecting, Station, AccessPoint };

static WifiMode mode = WifiMode::Off;
static unsigned long connectStart;
static unsigned long restartAt = 0; // deferred restart after wifiSave / wifiForget
static String staSsid, hostname, apSsid, apPassword;

static String defaultApSsid () {
    char name[24];
    snprintf (name, sizeof (name), "WhammyMini-%04X", (uint16_t) (ESP.getEfuseMac () >> 32));
    return name;
}

// /wifi.json saved on LittleFS, otherwise the built-in data/wifi.json
static bool readSettings (JsonDocument &doc) {
    DeserializationError err;
    const char *source;
    File f = LittleFS.open (WIFI_PATH, "r");
    if (f) {
        err = deserializeJson (doc, f);
        f.close ();
        source = WIFI_PATH;
    } else {
        err = deserializeJson (doc, defaultWifiJson);
        source = "built-in data/wifi.json";
    }
    if (err) {
        Serial.println (String (source) + " is invalid: " + err.c_str ());
        doc.clear ();
        return false;
    }
    return true;
}

static bool writeSettings (JsonDocument &settings) {
    File f = LittleFS.open (WIFI_PATH, "w");
    if (!f)
        return false;
    serializeJson (settings, f);
    f.close ();
    return true;
}

static String stringOr (JsonVariantConst v, const String &fallback) {
    const char *s = v;
    return s && *s ? String (s) : fallback;
}

static void startMdns () {
    MDNS.end ();
    if (MDNS.begin (hostname.c_str ()))
        MDNS.addService ("http", "tcp", 80);
}

static void startAccessPoint () {
    WiFi.disconnect (true);
    WiFi.mode (WIFI_AP);
    WiFi.softAP (apSsid.c_str (), apPassword.length () >= 8 ? apPassword.c_str () : nullptr);
    mode = WifiMode::AccessPoint;
    Serial.println ("Wi-Fi access point \"" + apSsid + "\", http://" + WiFi.softAPIP ().toString ());
    startMdns ();
}

static void start () {
    JsonDocument settings;
    readSettings (settings);
    hostname = stringOr (settings["hostname"], DEFAULT_HOSTNAME);
    apSsid = stringOr (settings["apSsid"], defaultApSsid ());
    apPassword = stringOr (settings["apPassword"], DEFAULT_AP_PASSWORD);
    staSsid = stringOr (settings["ssid"], "");

    if (staSsid.isEmpty ()) {
        startAccessPoint ();
        return;
    }
    WiFi.softAPdisconnect (true);
    WiFi.mode (WIFI_STA);
    WiFi.setHostname (hostname.c_str ());
    WiFi.begin (staSsid.c_str (), stringOr (settings["password"], "").c_str ());
    mode = WifiMode::Connecting;
    connectStart = millis ();
    Serial.println ("Wi-Fi connecting to \"" + staSsid + "\"");
}

void wifiBegin () {
    start ();
}

void wifiLoop () {
    if (restartAt && (long) (millis () - restartAt) >= 0) {
        restartAt = 0;
        start ();
        return;
    }
    if (mode != WifiMode::Connecting)
        return;
    if (WiFi.status () == WL_CONNECTED) {
        mode = WifiMode::Station;
        Serial.println ("Wi-Fi connected, http://" + WiFi.localIP ().toString () + " (http://" + hostname + ".local)");
        startMdns ();
    } else if (millis () - connectStart > CONNECT_TIMEOUT_MS) {
        Serial.println ("Wi-Fi: cannot join \"" + staSsid + "\", starting the access point");
        startAccessPoint ();
    }
}

String wifiStatusText () {
    switch (mode) {
    case WifiMode::Connecting: {
        static const char *dots[] = { "WiFi", "WiFi.", "WiFi..", "WiFi..." };
        return dots[(millis () / 400) % 4];
    }
    case WifiMode::Station:
        return WiFi.status () == WL_CONNECTED ? WiFi.localIP ().toString () : "WiFi lost";
    case WifiMode::AccessPoint:
        return "AP " + WiFi.softAPIP ().toString ();
    default:
        return "WiFi off";
    }
}

void wifiStatus (JsonObject out) {
    switch (mode) {
    case WifiMode::Connecting:
        out["mode"] = "connecting";
        out["ssid"] = staSsid;
        break;
    case WifiMode::Station:
        out["mode"] = "station";
        out["ssid"] = staSsid;
        out["ip"] = WiFi.localIP ().toString ();
        out["connected"] = WiFi.status () == WL_CONNECTED;
        break;
    case WifiMode::AccessPoint:
        out["mode"] = "ap";
        out["ssid"] = apSsid;
        out["ip"] = WiFi.softAPIP ().toString ();
        break;
    default:
        out["mode"] = "off";
    }
    out["hostname"] = hostname;
    out["savedSsid"] = staSsid; // network from /wifi.json, also when it could not be joined
}

bool wifiSave (const char *json, String &error) {
    JsonDocument changes;
    DeserializationError err = deserializeJson (changes, json);
    if (err || !changes.is<JsonObject> ()) {
        error = err ? String ("JSON: ") + err.c_str () : "expected a JSON object";
        return false;
    }
    static const char *const keys[] = { "ssid", "password", "hostname", "apSsid", "apPassword" };
    JsonDocument settings;
    readSettings (settings);
    for (JsonPair kv : changes.as<JsonObject> ()) {
        bool known = false;
        for (const char *k : keys)
            known |= strcmp (kv.key ().c_str (), k) == 0;
        if (!known || !(kv.value ().is<const char *> () || kv.value ().isNull ())) {
            error = "unknown or non-string field '" + String (kv.key ().c_str ()) + "'";
            return false;
        }
        settings[String (kv.key ().c_str ())] = kv.value (); // String key = copied
    }
    String apPass = settings["apPassword"] | "";
    if (!apPass.isEmpty () && apPass.length () < 8) {
        error = "'apPassword' needs at least 8 characters";
        return false;
    }

    if (!writeSettings (settings)) {
        error = "cannot write " WIFI_PATH;
        return false;
    }
    restartAt = millis () + RESTART_DELAY_MS;
    return true;
}

// saves an empty network (not deleting the file, that would bring back the built-in data/wifi.json)
void wifiForget () {
    JsonDocument settings;
    readSettings (settings);
    settings["ssid"] = "";
    settings.remove ("password");
    writeSettings (settings);
    restartAt = millis () + RESTART_DELAY_MS;
}

void wifiRestoreDefault () {
    LittleFS.remove (WIFI_PATH);
    restartAt = millis () + RESTART_DELAY_MS;
}
