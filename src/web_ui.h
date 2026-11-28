#pragma once

// HTTP server on port 80: the configurator (built from "WEB UI", embedded in the firmware) and its JSON API
//   GET  /api/status           value, preset, Wi-Fi
//   GET  /api/config           current config
//   POST /api/config           replace the config (body = JSON), saved to flash
//   POST /api/play?name=<seq>  play a sequence; with a body (JSON array of [ms, value] points) these points instead of the saved ones
//   GET  /api/wifi             Wi-Fi status (no passwords)
//   POST /api/wifi             save Wi-Fi settings (body = JSON, see wifi_manager.h) and reconnect
//   POST /api/wifi/forget      delete the Wi-Fi settings -> access point
// POST bodies may be sent as text/plain, so browsers do not need a CORS preflight.

void webBegin (); // call after wifiBegin ()
void webLoop ();
