// TFT_eSPI setup for the Wireless Tag WT32-SC01 (ESP32 WROVER-B, ST7796S 320x480, 8 MB PSRAM).
// Pins from the board docs (see also LVGL8-WT32-SC01-mf_ui/README.md).
// Force-included before every source file by platformio.ini, so the library's
// own User_Setup.h / User_Setup_Select.h do not need to be edited.

#pragma once

#define USER_SETUP_LOADED // tells TFT_eSPI to skip its User_Setup_Select.h

#define ST7796_DRIVER

#define TFT_WIDTH 320
#define TFT_HEIGHT 480

#define TFT_MISO -1 // display is write-only
#define TFT_MOSI 13
#define TFT_SCLK 14
#define TFT_CS 15
#define TFT_DC 21
#define TFT_RST 22

#define TFT_BL 23 // display backlight control pin
#define TFT_BACKLIGHT_ON HIGH

#define LOAD_GLCD  // Font 1. Original Adafruit 8 pixel font
#define LOAD_FONT2 // Font 2. Small 16 pixel high font
#define LOAD_FONT4 // Font 4. Medium 26 pixel high font
#define LOAD_FONT6 // Font 6. Large 48 pixel font, only 1234567890:-.apm
#define LOAD_FONT7 // Font 7. 7 segment 48 pixel font, only 1234567890:-.
#define LOAD_FONT8 // Font 8. Large 75 pixel font, only 1234567890:-.
#define LOAD_GFXFF // FreeFonts
#define SMOOTH_FONT

#define SPI_FREQUENCY 40000000
