#include "web_ui.h"
#include "app.h"
#include "config.h"
#include "wifi_manager.h"
#include <WebServer.h>

static WebServer server (80);

static void sendJson (int code, JsonDocument &doc) {
    String out;
    serializeJson (doc, out);
    server.send (code, "application/json", out);
}

static void sendOk () {
    server.send (200, "application/json", "{\"ok\":true}");
}

static void sendError (int code, const String &message) {
    JsonDocument doc;
    doc["error"] = message;
    sendJson (code, doc);
}

static String body () {
    return server.arg ("plain");
}

// the web UI: one gzipped HTML file from "WEB UI" (npm run build), embedded via board_build.embed_files in platformio.ini
extern const uint8_t indexHtmlGzStart[] asm ("_binary_data_index_html_gz_start");
extern const uint8_t indexHtmlGzEnd[] asm ("_binary_data_index_html_gz_end");

static void handleIndex () {
    server.sendHeader ("Content-Encoding", "gzip"); // the browser unpacks it
    server.sendHeader ("Cache-Control", "no-cache");
    server.send_P (200, "text/html", (const char *) indexHtmlGzStart, indexHtmlGzEnd - indexHtmlGzStart);
}

static void handleStatus () {
    JsonDocument doc;
    doc["value"] = appValue ();
    doc["preset"] = appPreset ();
    doc["presetNumber"] = appPresetNumber ();
    wifiStatus (doc["wifi"].to<JsonObject> ());
    sendJson (200, doc);
}

static void handleGetConfig () {
    String out;
    configToString (out);
    server.send (200, "application/json", out);
}

static void handlePostConfig () {
    String error;
    if (configReplace (body ().c_str (), error))
        sendOk ();
    else
        sendError (400, error);
}

static void handlePlay () {
    String error;
    String name = server.arg ("name");
    String points = body ();
    bool ok;
    if (points.isEmpty ()) {
        ok = appPlay (name.c_str (), error);
    } else { // the points of the sequence being edited, not the saved ones
        JsonDocument doc;
        DeserializationError parseError = deserializeJson (doc, points);
        if (parseError) {
            sendError (400, String ("points: ") + parseError.c_str ());
            return;
        }
        ok = appPlayPoints (name.c_str (), doc.as<JsonArrayConst> (), error);
    }
    if (ok)
        sendOk ();
    else
        sendError (400, error);
}

static void handleGetWifi () {
    JsonDocument doc;
    wifiStatus (doc.to<JsonObject> ());
    sendJson (200, doc);
}

static void handlePostWifi () {
    String error;
    if (wifiSave (body ().c_str (), error))
        sendOk ();
    else
        sendError (400, error);
}

static void handleForgetWifi () {
    wifiForget ();
    sendOk ();
}

static void handleNotFound () {
    String uri = server.uri ();
    if (uri.startsWith ("/api/")) {
        sendError (404, "unknown API " + uri);
        return;
    }
    if (server.method () == HTTP_GET && !uri.endsWith (".ico")) { // unknown pages (e.g. captive portal checks) -> the app
        handleIndex ();
        return;
    }
    server.send (404, "text/plain", "not found"); // favicon.ico etc.: would otherwise download the whole app
}

void webBegin () {
    server.enableCORS (true); // lets the dev server (npm run dev on a PC) use the API
    server.on ("/", HTTP_GET, handleIndex);
    server.on ("/api/status", HTTP_GET, handleStatus);
    server.on ("/api/config", HTTP_GET, handleGetConfig);
    server.on ("/api/config", HTTP_POST, handlePostConfig);
    server.on ("/api/play", HTTP_POST, handlePlay);
    server.on ("/api/wifi", HTTP_GET, handleGetWifi);
    server.on ("/api/wifi", HTTP_POST, handlePostWifi);
    server.on ("/api/wifi/forget", HTTP_POST, handleForgetWifi);
    server.onNotFound (handleNotFound);
    server.begin ();
}

void webLoop () {
    server.handleClient ();
}
