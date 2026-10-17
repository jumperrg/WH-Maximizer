#include "display.h"
#include "sequence.h"
#include <TFT_eSPI.h> // Hardware-specific library, configured via build_flags in platformio.ini

#define BAR_COLOR TFT_RED
#define BG_COLOR TFT_BLACK
#define NUMBER_COLOR TFT_WHITE
#define STATUS_COLOR TFT_LIGHTGREY
#define STATUS_FONT 2   // 16 px high
#define STATUS_MARGIN 4

static TFT_eSPI tft = TFT_eSPI ();
static TFT_eSprite frame = TFT_eSprite (&tft); // full-screen off-screen buffer, pushed in one go -> no flicker

static int lastBarHeight = -1;
static int lastNumber = -1;
static String statusTop, statusBottom;
static bool statusChanged = true;

void displayBegin () {
    tft.init ();
    tft.setRotation (2); // orientation = portrait

    pinMode (TFT_BL, OUTPUT);
    digitalWrite (TFT_BL, TFT_BACKLIGHT_ON); // turn on back-light

    tft.fillScreen (BG_COLOR);

    if (frame.createSprite (TFT_WIDTH, TFT_HEIGHT) == nullptr) // 135 x 240 x 16 bit = ~64 KB
        Serial.println ("not enough memory for the frame sprite");
}

void displaySetStatus (const String &top, const String &bottom) {
    if (top == statusTop && bottom == statusBottom)
        return;
    statusTop = top;
    statusBottom = bottom;
    statusChanged = true;
}

// bar fills the full width and grows upwards from the bottom
void displayShow (float value) {
    int barHeight = (int) (value * TFT_HEIGHT / VALUE_MAX + 0.5f);
    int number = roundValue (value);
    if (barHeight == lastBarHeight && number == lastNumber && !statusChanged)
        return;

    frame.fillSprite (BG_COLOR);
    frame.fillRect (0, TFT_HEIGHT - barHeight, TFT_WIDTH, barHeight, BAR_COLOR);
    // no background colour -> text is transparent over bar and background
    frame.setTextFont (7);         // 7-segment, 48 px high, "127" is ~96 px wide -> fits in 135
    frame.setTextDatum (MC_DATUM); // x,y = middle centre
    frame.setTextColor (NUMBER_COLOR);
    frame.drawNumber (number, TFT_WIDTH / 2, TFT_HEIGHT / 2);

    frame.setTextFont (STATUS_FONT);
    frame.setTextColor (STATUS_COLOR);
    frame.setTextDatum (TC_DATUM);
    frame.drawString (statusTop, TFT_WIDTH / 2, STATUS_MARGIN);
    frame.setTextDatum (BC_DATUM);
    frame.drawString (statusBottom, TFT_WIDTH / 2, TFT_HEIGHT - STATUS_MARGIN);
    frame.pushSprite (0, 0);

    lastBarHeight = barHeight;
    lastNumber = number;
    statusChanged = false;
}
