#include "display.h"
#include "sequence.h"
#include <TFT_eSPI.h> // Hardware-specific library, configured via build_flags in platformio.ini

#define BAR_COLOR TFT_RED
#define BG_COLOR TFT_BLACK
#define NUMBER_COLOR TFT_WHITE
#define STATUS_COLOR TFT_LIGHTGREY
#define PANEL_BG_COLOR 0x18C3     // very dark grey
#define PANEL_BORDER_COLOR 0x4208 // dark grey
#define GRAPH_AREA_COLOR 0x5000   // dark red
#define GRAPH_LINE_COLOR TFT_RED
#define PLAYHEAD_COLOR TFT_WHITE
#define ARROW_COLOR TFT_WHITE
#define ARROW_BUTTON_COLOR 0x2945  // dark grey slot behind the arrow
#define ARROW_RING_COLOR 0x7BEF    // its border
#define TAP_BEAT_COLOR TFT_RED     // TAP button on the beat
#define TAP_CLOCK_COLOR 0x03EF     // its border while the MIDI clock sets the tempo (dark cyan)
// per board (build_flags in platformio.ini): DISPLAY_ROTATION (TFT_eSPI rotation: 0 / 2 = portrait, 1 / 3 = landscape),
// STATUS_FONT (TFT_eSPI font number), NUMBER_SIZE (text size of the number),
// SEQUENCE_PANEL_HEIGHT (pixels, 0 / not set = no panel), PRESET_FONT (preset name, top left in the panel),
// PRESET_ARROWS (arrow buttons, tall slots, at both ends of the panel),
// TAP_BUTTON (tap tempo button with the BPM at the top right; without it only the BPM is shown there),
// BUTTON_LABEL_HEIGHT (pixels, 0 / not set = none: a row at the bottom with what the left / right buttons do)
#ifndef DISPLAY_ROTATION
#define DISPLAY_ROTATION 2
#endif
#define LANDSCAPE (DISPLAY_ROTATION % 2 == 1)
#if LANDSCAPE
#define SCREEN_W TFT_HEIGHT
#define SCREEN_H TFT_WIDTH
#else
#define SCREEN_W TFT_WIDTH
#define SCREEN_H TFT_HEIGHT
#endif
#ifndef SEQUENCE_PANEL_HEIGHT
#define SEQUENCE_PANEL_HEIGHT 0
#endif
#if !defined(BUTTON_LABEL_HEIGHT) || !defined(BUTTON_RIGHT_GPIO)
#undef BUTTON_LABEL_HEIGHT
#define BUTTON_LABEL_HEIGHT 0 // no labels for buttons the board does not have (pins not set)
#endif
#ifndef PRESET_FONT
#define PRESET_FONT STATUS_FONT
#endif
#define STATUS_MARGIN 4
#define PANEL_PADDING 4 // between the panel border and the graph
#define ARROW_WIDTH 40   // slot with fully rounded ends
#define ARROW_HEIGHT 60
#define ARROW_MARGIN 8   // from the screen edge to the slot
#define ARROW_TOUCH 70   // width of the touch area of each arrow from the screen edge
// TAP button: portrait = a box under the status line; landscape = a column at the right, from the top to the panel
#if LANDSCAPE && defined(TAP_BUTTON)
#define TAP_COLUMN
#endif
#ifndef TAP_WIDTH
#ifdef TAP_COLUMN
#define TAP_WIDTH 100
#else
#define TAP_WIDTH 84
#endif
#endif
#define TAP_HEIGHT 60    // portrait
#define TAP_MARGIN 8     // from the screen edge and the status line / the panel
#define TAP_TOUCH 16     // the touch area reaches this far around the button
#define TAP_RADIUS 10
#define STEP_HEIGHT 48   // landscape: the up / down (+1 / -1 BPM) buttons above and below the TAP button
#define STEP_GAP 6       // between them and the TAP button
#define LABEL_MARGIN 8   // button labels: from the screen edge
#define LABEL_PADDING 10 // text in the label
#ifdef PRESET_ARROWS
#define GRAPH_MARGIN (ARROW_MARGIN + ARROW_WIDTH + PANEL_PADDING) // graph between the arrows
#else
#define GRAPH_MARGIN (1 + PANEL_PADDING)
#endif
#define STRIP_ROWS 16   // the screen is drawn in strips of this many rows: 480 x 16 x 16 bit = 15 KB of internal RAM

static TFT_eSPI tft = TFT_eSPI ();
// off-screen buffer for one strip: each changed part of a strip is drawn complete (bar, number, status, panel)
// and pushed in one go -> no flicker, and only what changed goes over SPI (a full 320x480 frame takes ~60 ms)
static TFT_eSprite strip = TFT_eSprite (&tft);

#define STRIP_COUNT ((SCREEN_H + STRIP_ROWS - 1) / STRIP_ROWS)
static int16_t dirtyX0[STRIP_COUNT], dirtyX1[STRIP_COUNT]; // changed columns per strip, x0 >= x1 = nothing

// layout, set in displayBegin (); from the top: status line, meter (bar, number, tempo), panel, button labels
static int numberHeight, statusHeight, presetHeight; // pixels
static const int labelsTop = SCREEN_H - BUTTON_LABEL_HEIGHT;
static const int panelTop = labelsTop - SEQUENCE_PANEL_HEIGHT; // the panel ends at labelsTop
static int meterBottom; // the bar grows upwards from here to the top of the screen
static int contentWidth; // the number and the status line are centred in 0 .. contentWidth (left of the TAP column)
static int numberY;     // centre of the number
static int presetY;     // bottom of the preset line (no panel) / top of it (in the panel)
static int arrowY;      // centre of the arrows (middle of the panel)
static int tempoX, tempoY, tempoW, tempoH; // tempo box: the TAP button / the BPM text (with the step buttons)
static int tapY, tapH;                     // the TAP button in it

// current picture
static int barHeight = 0, number = 0;
static int lastBarHeight = -1;
static int lastNumber = -1;
static String statusTop, statusBottom;
static bool statusChanged = true;
static int tempoBpm = 0;
static bool tempoClock = false, tempoBeat = false;
static bool tempoChanged = true;
static String labelLeft, labelRight;
static bool labelsChanged = true;

// sequence panel
struct Point {
    int16_t x, y;
};
static std::vector<Point> graph;  // polyline in screen coordinates
static int16_t areaTop[SCREEN_W]; // top of the area under the line per column, > graphBottom () = none
static unsigned long graphMs = 0; // duration of the sequence
static int playheadX = -1, lastPlayheadX = -1; // -1 = none
static bool graphChanged = true;

static int graphLeft () { return GRAPH_MARGIN; }
static int graphRight () { return SCREEN_W - 1 - GRAPH_MARGIN; }
static int graphTop () { return presetY + presetHeight + PANEL_PADDING; } // below the preset name
static int graphBottom () { return labelsTop - 1 - PANEL_PADDING - 1; }

void displayBegin () {
    tft.init ();
    tft.setRotation (DISPLAY_ROTATION);

    pinMode (TFT_BL, OUTPUT);
    digitalWrite (TFT_BL, TFT_BACKLIGHT_ON); // turn on back-light

    tft.fillScreen (BG_COLOR);

    if (strip.createSprite (SCREEN_W, STRIP_ROWS) == nullptr)
        Serial.println ("not enough memory for the strip sprite");
    strip.setTextSize (NUMBER_SIZE);
    numberHeight = strip.fontHeight (7);
    strip.setTextSize (1);
    statusHeight = strip.fontHeight (STATUS_FONT);
    presetHeight = strip.fontHeight (PRESET_FONT);

    if (SEQUENCE_PANEL_HEIGHT > 0) {
        // preset name top left in the panel, the graph below it
        presetY = panelTop + 1 + PANEL_PADDING;
        meterBottom = panelTop - STATUS_MARGIN;
    } else {
        // preset name over the bottom of the bar
        presetY = labelsTop - STATUS_MARGIN;
        meterBottom = labelsTop;
    }
    arrowY = panelTop + SEQUENCE_PANEL_HEIGHT / 2;

    tempoW = TAP_WIDTH;
    tempoX = SCREEN_W - TAP_MARGIN - tempoW;
#ifdef TAP_COLUMN
    // landscape: a tall button at the right, the number and the status line centred left of it
    contentWidth = tempoX - TAP_MARGIN;
    tempoY = TAP_MARGIN;
    tempoH = meterBottom - TAP_MARGIN - tempoY;
    tapY = tempoY + STEP_HEIGHT + STEP_GAP; // up button above it, down button below it
    tapH = tempoH - 2 * (STEP_HEIGHT + STEP_GAP);
    numberY = (STATUS_MARGIN + statusHeight + meterBottom) / 2; // in the space under the status line
#else
    contentWidth = SCREEN_W;
    tempoY = STATUS_MARGIN + statusHeight + TAP_MARGIN;
#ifdef TAP_BUTTON
    tempoH = TAP_HEIGHT;
#else
    tempoH = statusHeight;
#endif
    tapY = tempoY;
    tapH = tempoH;
    numberY = LANDSCAPE ? (STATUS_MARGIN + statusHeight + meterBottom) / 2 : meterBottom / 2;
#endif
    displaySetSequence ({}); // empty panel until something plays
}

// marks the rectangle x0 .. x1 - 1, y0 .. y1 - 1 for redrawing
static void markRect (int x0, int y0, int x1, int y1) {
    x0 = max (x0, 0);
    x1 = min (x1, SCREEN_W);
    y0 = max (y0, 0);
    y1 = min (y1, SCREEN_H);
    if (x0 >= x1)
        return;
    for (int s = y0 / STRIP_ROWS; s * STRIP_ROWS < y1; s++) {
        dirtyX0[s] = min ((int) dirtyX0[s], x0);
        dirtyX1[s] = max ((int) dirtyX1[s], x1);
    }
}

static void markRows (int y0, int y1) {
    markRect (0, y0, SCREEN_W, y1);
}

void displaySetStatus (const String &top, const String &bottom) {
    if (top == statusTop && bottom == statusBottom)
        return;
    statusTop = top;
    statusBottom = bottom;
    statusChanged = true;
}

void displaySetTempo (int bpm, bool clock, bool beat) {
    if (bpm == tempoBpm && clock == tempoClock && beat == tempoBeat)
        return;
    tempoBpm = bpm;
    tempoClock = clock;
    tempoBeat = beat;
    tempoChanged = true;
}

void displaySetButtonLabels (const String &left, const String &right) {
    if (left == labelLeft && right == labelRight)
        return;
    labelLeft = left;
    labelRight = right;
    labelsChanged = true;
}

bool displayTapAt (int x, int y) {
#ifdef TAP_BUTTON
    if (displayTempoStepAt (x, y) != 0)
        return false;
    return x >= tempoX - TAP_TOUCH && y >= tempoY - TAP_TOUCH && y < tempoY + tempoH + TAP_TOUCH && y < panelTop;
#else
    return false;
#endif
}

int displayTempoStepAt (int x, int y) {
#ifdef TAP_COLUMN
    if (x < tempoX - TAP_TOUCH || y >= panelTop)
        return 0;
    if (y < tapY - STEP_GAP / 2) // the up button and above
        return 1;
    if (y >= tapY + tapH + STEP_GAP / 2) // the down button and below
        return -1;
#endif
    return 0;
}

#ifdef TAP_COLUMN
// slot with a triangle pointing up (dir = -1) or down (1)
static void drawStepButton (int x, int y, int dir) {
    strip.fillRoundRect (x, y, tempoW, STEP_HEIGHT, TAP_RADIUS, ARROW_BUTTON_COLOR);
    strip.drawRoundRect (x, y, tempoW, STEP_HEIGHT, TAP_RADIUS, ARROW_RING_COLOR);
    int cx = x + tempoW / 2, cy = y + STEP_HEIGHT / 2, half = STEP_HEIGHT * 14 / 48;
    int tip = cy + dir * STEP_HEIGHT * 9 / 48, back = cy - dir * STEP_HEIGHT * 6 / 48; // optically centred
    // greyed out while the MIDI clock sets the tempo (the buttons do nothing then)
    strip.fillTriangle (cx, tip, cx - half, back, cx + half, back, tempoClock ? ARROW_RING_COLOR : ARROW_COLOR);
}
#endif

// drawn shifted by (ox, oy)
static void drawTempo (int ox, int oy) {
    int x = tempoX + ox, y = tapY + oy, cx = x + tempoW / 2;
    strip.setTextSize (1);
#ifdef TAP_COLUMN
    drawStepButton (x, tempoY + oy, -1);
    drawStepButton (x, tapY + tapH + STEP_GAP + oy, 1);
#endif
#ifdef TAP_BUTTON
    // "TAP" (or "MIDI" while the clock sets the tempo) over the BPM; flashes on the beat
    int tempoH = tapH; // the TAP button only
    strip.fillRoundRect (x, y, tempoW, tempoH, TAP_RADIUS, tempoBeat ? TAP_BEAT_COLOR : ARROW_BUTTON_COLOR);
    strip.drawRoundRect (x, y, tempoW, tempoH, TAP_RADIUS, tempoClock ? TAP_CLOCK_COLOR : ARROW_RING_COLOR);
    strip.setTextColor (ARROW_COLOR);
    strip.setTextDatum (TC_DATUM);
    strip.setTextFont (2);
    strip.drawString (tempoClock ? "MIDI" : "TAP", cx, y + 6);
#if defined(TAP_COLUMN) && defined(LOAD_FONT6)
    // tall button: big BPM in the middle, "BPM" under it
    strip.setTextDatum (MC_DATUM);
    strip.setTextFont (6);
    strip.drawNumber (tempoBpm, cx, y + tempoH / 2);
    strip.setTextDatum (BC_DATUM);
    strip.setTextFont (2);
    strip.drawString ("BPM", cx, y + tempoH - 6);
#else
    strip.setTextDatum (BC_DATUM);
    strip.setTextFont (4);
    strip.drawNumber (tempoBpm, cx, y + tempoH - 4);
#endif
#else
    // "120 BPM" / "120 MIDI", brighter on the beat
    strip.setTextColor (tempoBeat ? NUMBER_COLOR : STATUS_COLOR);
    strip.setTextDatum (TR_DATUM);
    strip.setTextFont (STATUS_FONT);
    strip.drawString (String (tempoBpm) + (tempoClock ? " MIDI" : " BPM"), SCREEN_W - TAP_MARGIN + ox, y);
#endif
}

void displaySetSequence (const std::vector<Keyframe> &keyframes) {
    if (SEQUENCE_PANEL_HEIGHT == 0)
        return;
    graph.clear ();
    graphMs = keyframes.empty () ? 0 : keyframes.back ().t;
    int w = graphRight () - graphLeft (), h = graphBottom () - graphTop ();
    auto px = [&] (unsigned long t) { return (int16_t) (graphLeft () + (graphMs ? (long long) t * w / graphMs : 0)); };
    auto py = [&] (float v) { return (int16_t) (graphBottom () - (int) (v * h / VALUE_MAX + 0.5f)); };
    // keyframes start at the current value; when the first point is at 0 ms too, the value jumps from it at once:
    // not part of the sequence's shape (it would be a vertical line at the left edge that depends on the last value).
    // A first point after 0 ms is a glide from the current value and stays in the graph.
    size_t first = keyframes.size () >= 2 && keyframes[1].t == 0 ? 1 : 0;
    for (size_t i = first; i < keyframes.size (); i++) {
        const Keyframe &k = keyframes[i];
        graph.push_back ({ px (k.t), py (k.value) });
    }
    if (!graph.empty () && graph.back ().x < graphRight ()) // the final value lasts
        graph.push_back ({ (int16_t) graphRight (), graph.back ().y });

    for (int16_t &y : areaTop)
        y = graphBottom () + 1;
    for (size_t i = 1; i < graph.size (); i++) {
        const Point &a = graph[i - 1], &b = graph[i];
        for (int x = a.x; x <= b.x && a.x < b.x; x++)
            areaTop[x] = min ((int) areaTop[x], a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x));
    }
    graphChanged = true;
}

void displaySetPosition (long ms) {
    if (SEQUENCE_PANEL_HEIGHT == 0)
        return;
    if (ms < 0 || graphMs == 0)
        playheadX = -1;
    else
        playheadX = graphLeft () + (long long) min ((unsigned long) ms, graphMs) * (graphRight () - graphLeft ()) / graphMs;
}

#ifdef PRESET_ARROWS
// slot with a triangle pointing left (dir = -1) or right (1), centred at (cx, cy)
static void drawArrow (int cx, int cy, int dir) {
    int x = cx - ARROW_WIDTH / 2, y = cy - ARROW_HEIGHT / 2, r = ARROW_WIDTH / 2;
    strip.fillRoundRect (x, y, ARROW_WIDTH, ARROW_HEIGHT, r, ARROW_BUTTON_COLOR);
    strip.drawRoundRect (x, y, ARROW_WIDTH, ARROW_HEIGHT, r, ARROW_RING_COLOR);
    int tip = cx + dir * ARROW_WIDTH * 9 / 48, back = cx - dir * ARROW_WIDTH * 6 / 48; // optically centred
    int half = ARROW_WIDTH * 14 / 48;
    strip.fillTriangle (tip, cy, back, cy - half, back, cy + half, ARROW_COLOR);
}

static void drawArrows (int ox, int oy) {
    int cx = ARROW_MARGIN + ARROW_WIDTH / 2;
    drawArrow (cx + ox, arrowY + oy, -1);
    drawArrow (SCREEN_W - 1 - cx + ox, arrowY + oy, 1);
}
#endif

// columns x0 .. x1 - 1 of the panel, drawn shifted by (ox, oy)
static void drawPanel (int x0, int x1, int ox, int oy) {
    strip.fillRect (ox, panelTop + oy, SCREEN_W, SEQUENCE_PANEL_HEIGHT, PANEL_BG_COLOR);
    strip.drawRect (ox, panelTop + oy, SCREEN_W, SEQUENCE_PANEL_HEIGHT, PANEL_BORDER_COLOR);
    for (int x = max (x0, graphLeft ()); x < x1 && x <= graphRight (); x++) // area under the line
        if (areaTop[x] <= graphBottom ())
            strip.drawFastVLine (x + ox, areaTop[x] + oy, graphBottom () - areaTop[x] + 1, GRAPH_AREA_COLOR);
    for (size_t i = 1; i < graph.size (); i++) {
        const Point &a = graph[i - 1], &b = graph[i];
        if (b.x >= x0 && a.x < x1) // only the segments in the drawn columns
            strip.drawLine (a.x + ox, a.y + oy, b.x + ox, b.y + oy, GRAPH_LINE_COLOR);
    }
    strip.setTextFont (PRESET_FONT);
    strip.setTextSize (1);
    strip.setTextColor (STATUS_COLOR);
    strip.setTextDatum (TL_DATUM);
    strip.drawString (statusBottom, graphLeft () + ox, presetY + oy);
#ifdef PRESET_ARROWS
    drawArrows (ox, oy);
#endif
    if (playheadX >= 0)
        strip.drawFastVLine (playheadX + ox, panelTop + 1 + oy, SEQUENCE_PANEL_HEIGHT - 2, PLAYHEAD_COLOR);
}

// a label (what a physical button does) in a slot, at the left (align = -1) or right (1) end of the row
static void drawLabel (const String &text, int align, int ox, int oy) {
    if (text.isEmpty ())
        return;
    strip.setTextFont (STATUS_FONT);
    strip.setTextSize (1);
    int w = strip.textWidth (text) + 2 * LABEL_PADDING, h = BUTTON_LABEL_HEIGHT - 6;
    int x = align < 0 ? LABEL_MARGIN : SCREEN_W - LABEL_MARGIN - w, y = labelsTop + 3;
    strip.fillRoundRect (x + ox, y + oy, w, h, h / 2, ARROW_BUTTON_COLOR);
    strip.drawRoundRect (x + ox, y + oy, w, h, h / 2, ARROW_RING_COLOR);
    strip.setTextColor (ARROW_COLOR);
    strip.setTextDatum (MC_DATUM);
    strip.drawString (text, x + w / 2 + ox, y + h / 2 + oy);
}

int displayArrowAt (int x, int y) {
#ifdef PRESET_ARROWS
    if (y < panelTop || y >= labelsTop) // the whole panel height: it is a finger
        return 0;
    if (x < ARROW_TOUCH)
        return -1;
    if (x >= SCREEN_W - ARROW_TOUCH)
        return 1;
#endif
    return 0;
}


// draws columns x0 .. x1 - 1 of the strip starting at screen row y0 (everything is drawn shifted by
// -x0, -y0, the sprite clips it) and pushes them
static void drawStrip (int x0, int x1, int y0) {
    int rows = min (STRIP_ROWS, SCREEN_H - y0);
    int ox = -x0, oy = -y0;
    strip.fillSprite (BG_COLOR);
    // bar fills the full width and grows upwards from meterBottom
    strip.fillRect (ox, meterBottom - barHeight + oy, SCREEN_W, barHeight, BAR_COLOR);
    // no background colour -> text is transparent over bar and background
    if (y0 + rows > numberY - numberHeight / 2 && y0 < numberY + numberHeight / 2) {
        strip.setTextFont (7);           // 7-segment, 48 px high, "127" is ~96 px wide -> fits in 135
        strip.setTextSize (NUMBER_SIZE); // scaled: x3 = 144 px high, ~288 px wide -> fits in 320
        strip.setTextDatum (MC_DATUM);   // x,y = middle centre
        strip.setTextColor (NUMBER_COLOR);
        strip.drawNumber (number, contentWidth / 2 + ox, numberY + oy);
    }
    strip.setTextSize (1);
    strip.setTextColor (STATUS_COLOR);
    if (y0 < STATUS_MARGIN + statusHeight) {
        strip.setTextFont (STATUS_FONT);
        strip.setTextDatum (TC_DATUM);
        strip.drawString (statusTop, contentWidth / 2 + ox, STATUS_MARGIN + oy);
    }
    if (y0 + rows > tempoY && y0 < tempoY + tempoH)
        drawTempo (ox, oy);
    if (SEQUENCE_PANEL_HEIGHT == 0 && y0 + rows > presetY - presetHeight && y0 < presetY) {
        strip.setTextFont (PRESET_FONT);
        strip.setTextColor (STATUS_COLOR);
        strip.setTextDatum (BC_DATUM);
        strip.drawString (statusBottom, contentWidth / 2 + ox, presetY + oy);
    }
    if (SEQUENCE_PANEL_HEIGHT > 0 && y0 + rows > panelTop && y0 < labelsTop)
        drawPanel (x0, x1, ox, oy);
    if (BUTTON_LABEL_HEIGHT > 0 && y0 + rows > labelsTop) {
        strip.fillRect (ox, labelsTop + oy, SCREEN_W, BUTTON_LABEL_HEIGHT, BG_COLOR); // under the bar
        drawLabel (labelLeft, -1, ox, oy);
        drawLabel (labelRight, 1, ox, oy);
    }
    strip.pushSprite (x0, y0, 0, 0, x1 - x0, rows);
}

void displayShow (float value) {
    barHeight = (int) (value * meterBottom / VALUE_MAX + 0.5f);
    number = roundValue (value);

    if (lastBarHeight < 0) {
        markRows (0, SCREEN_H); // first frame: everything
    } else {
        // band between the old and the new top of the bar (includes any text over it)
        if (barHeight != lastBarHeight)
            markRows (meterBottom - max (barHeight, lastBarHeight), meterBottom - min (barHeight, lastBarHeight));
        if (number != lastNumber)
            markRows (numberY - numberHeight / 2 - 1, numberY + numberHeight / 2 + 1);
        if (statusChanged) {
            markRows (0, STATUS_MARGIN + statusHeight + 1);
            if (SEQUENCE_PANEL_HEIGHT > 0)
                markRows (presetY - 1, presetY + presetHeight + 1);
            else
                markRows (presetY - presetHeight - 1, presetY + 1);
        }
        if (tempoChanged)
            markRect (tempoX, tempoY, SCREEN_W, tempoY + tempoH);
        if (labelsChanged)
            markRows (labelsTop, SCREEN_H);
        if (SEQUENCE_PANEL_HEIGHT > 0) {
            if (graphChanged) {
                markRows (panelTop, labelsTop);
            } else if (playheadX != lastPlayheadX) { // only the columns of the old and the new playhead
                if (lastPlayheadX >= 0)
                    markRect (lastPlayheadX, panelTop, lastPlayheadX + 1, labelsTop);
                if (playheadX >= 0)
                    markRect (playheadX, panelTop, playheadX + 1, labelsTop);
            }
        }
    }

    tft.startWrite (); // keeps the SPI bus for all strips
    for (int s = 0; s < STRIP_COUNT; s++) {
        if (dirtyX0[s] < dirtyX1[s])
            drawStrip (dirtyX0[s], dirtyX1[s], s * STRIP_ROWS);
        dirtyX0[s] = SCREEN_W;
        dirtyX1[s] = 0;
    }
    tft.endWrite ();

    lastBarHeight = barHeight;
    lastNumber = number;
    lastPlayheadX = playheadX;
    statusChanged = false;
    tempoChanged = false;
    labelsChanged = false;
    graphChanged = false;
}
