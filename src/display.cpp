#include "display.h"
#include "sequence.h"
#include <TFT_eSPI.h> // Hardware-specific library, configured via build_flags in platformio.ini

#define BAR_COLOR TFT_RED
#define BG_COLOR TFT_BLACK
#define NUMBER_COLOR TFT_WHITE
#define STATUS_COLOR TFT_LIGHTGREY
// STATUS_FONT (TFT_eSPI font number) and NUMBER_SIZE (text size of the number) per board: build_flags in platformio.ini
#define STATUS_MARGIN 4
#define STRIP_ROWS 16 // the screen is drawn in strips of this many rows: 320 x 16 x 16 bit = 10 KB of internal RAM

static TFT_eSPI tft = TFT_eSPI ();
// off-screen buffer for one strip: each changed strip is drawn complete (bar, number, status) and pushed in one go
// -> no flicker, and only the rows that changed go over SPI (a full 320x480 frame takes ~60 ms)
static TFT_eSprite strip = TFT_eSprite (&tft);

#define STRIP_COUNT ((TFT_HEIGHT + STRIP_ROWS - 1) / STRIP_ROWS)
static bool stripDirty[STRIP_COUNT];

static int barHeight = 0, number = 0;
static int lastBarHeight = -1;
static int lastNumber = -1;
static int numberHeight, statusHeight; // pixels
static String statusTop, statusBottom;
static bool statusChanged = true;

void displayBegin () {
    tft.init ();
    tft.setRotation (2); // orientation

    pinMode (TFT_BL, OUTPUT);
    digitalWrite (TFT_BL, TFT_BACKLIGHT_ON); // turn on back-light

    tft.fillScreen (BG_COLOR);

    if (strip.createSprite (TFT_WIDTH, STRIP_ROWS) == nullptr)
        Serial.println ("not enough memory for the strip sprite");
    strip.setTextSize (NUMBER_SIZE);
    numberHeight = strip.fontHeight (7);
    strip.setTextSize (1);
    statusHeight = strip.fontHeight (STATUS_FONT);
}

void displaySetStatus (const String &top, const String &bottom) {
    if (top == statusTop && bottom == statusBottom)
        return;
    statusTop = top;
    statusBottom = bottom;
    statusChanged = true;
}

// marks the strips that contain rows y0 .. y1 - 1
static void markRows (int y0, int y1) {
    y0 = max (y0, 0);
    y1 = min (y1, TFT_HEIGHT);
    for (int s = y0 / STRIP_ROWS; s * STRIP_ROWS < y1; s++)
        stripDirty[s] = true;
}

// draws the strip starting at screen row y0 (everything is drawn shifted by -y0, the sprite clips it) and pushes it
static void drawStrip (int y0) {
    int rows = min (STRIP_ROWS, TFT_HEIGHT - y0);
    strip.fillSprite (BG_COLOR);
    // bar fills the full width and grows upwards from the bottom
    strip.fillRect (0, TFT_HEIGHT - barHeight - y0, TFT_WIDTH, barHeight, BAR_COLOR);
    // no background colour -> text is transparent over bar and background
    strip.setTextFont (7);           // 7-segment, 48 px high, "127" is ~96 px wide -> fits in 135
    strip.setTextSize (NUMBER_SIZE); // scaled: x3 = 144 px high, ~288 px wide -> fits in 320
    strip.setTextDatum (MC_DATUM);   // x,y = middle centre
    strip.setTextColor (NUMBER_COLOR);
    strip.drawNumber (number, TFT_WIDTH / 2, TFT_HEIGHT / 2 - y0);

    strip.setTextFont (STATUS_FONT);
    strip.setTextSize (1);
    strip.setTextColor (STATUS_COLOR);
    strip.setTextDatum (TC_DATUM);
    strip.drawString (statusTop, TFT_WIDTH / 2, STATUS_MARGIN - y0);
    strip.setTextDatum (BC_DATUM);
    strip.drawString (statusBottom, TFT_WIDTH / 2, TFT_HEIGHT - STATUS_MARGIN - y0);
    strip.pushSprite (0, y0, 0, 0, TFT_WIDTH, rows);
}

void displayShow (float value) {
    barHeight = (int) (value * TFT_HEIGHT / VALUE_MAX + 0.5f);
    number = roundValue (value);
    if (barHeight == lastBarHeight && number == lastNumber && !statusChanged)
        return;

    if (lastBarHeight < 0) {
        markRows (0, TFT_HEIGHT); // first frame: everything
    } else {
        // band between the old and the new top of the bar (includes any text over it)
        markRows (TFT_HEIGHT - max (barHeight, lastBarHeight), TFT_HEIGHT - min (barHeight, lastBarHeight));
        if (number != lastNumber)
            markRows ((TFT_HEIGHT - numberHeight) / 2 - 1, (TFT_HEIGHT + numberHeight) / 2 + 1);
        if (statusChanged) {
            markRows (0, STATUS_MARGIN + statusHeight + 1);
            markRows (TFT_HEIGHT - STATUS_MARGIN - statusHeight - 1, TFT_HEIGHT);
        }
    }

    tft.startWrite (); // keeps the SPI bus for all strips
    for (int s = 0; s < STRIP_COUNT; s++) {
        if (stripDirty[s]) {
            drawStrip (s * STRIP_ROWS);
            stripDirty[s] = false;
        }
    }
    tft.endWrite ();

    lastBarHeight = barHeight;
    lastNumber = number;
    statusChanged = false;
}
