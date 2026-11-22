#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>

// Wi-Fi settings: /wifi.json saved on LittleFS, or else data/wifi.json built into the firmware (all fields optional):
//   { "ssid": "home", "password": "secret",          -> client mode, joins this network
//     "hostname": "whammy",                          -> http://whammy.local
//     "apSsid": "WhammyMini", "apPassword": "..." }  -> access point settings
// Without "ssid" (or when joining fails for 20 s) the board opens its own access point.

void wifiBegin ();  // call after configBegin () (needs LittleFS)
void wifiLoop ();   // non-blocking, call every loop

String wifiStatusText ();             // short text for the display
void wifiStatus (JsonObject out);     // mode, ssid, ip, hostname for the web API

// merges the fields of json into /wifi.json and restarts Wi-Fi (shortly after, so an HTTP answer still gets out)
bool wifiSave (const char *json, String &error);
// forgets the network -> access point mode (saved, so the built-in data/wifi.json is not used either)
void wifiForget ();
// deletes the saved /wifi.json -> back to the built-in data/wifi.json
void wifiRestoreDefault ();
