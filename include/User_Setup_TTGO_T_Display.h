// TFT_eSPI setup for the LilyGO / TTGO T-Display (ESP32, ST7789V 135x240).
// Same as TFT_eSPI/User_Setups/Setup25_TTGO_T_Display.h (the setup selected in User_Setup_Select.h).
// Force-included before every source file by platformio.ini, so the library's
// own User_Setup.h / User_Setup_Select.h do not need to be edited.

#pragma once

#define USER_SETUP_LOADED // tells TFT_eSPI to skip its User_Setup_Select.h
#define USER_SETUP_ID 25

#define ST7789_DRIVER

#define TFT_SDA_READ // display has bidirectional SDA pin

#define TFT_WIDTH 135
#define TFT_HEIGHT 240

#define CGRAM_OFFSET // library will add offsets required

#define TFT_MOSI 19
#define TFT_SCLK 18
#define TFT_CS 5
#define TFT_DC 16
#define TFT_RST 23

#define TFT_BL 4 // display backlight control pin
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
#define SPI_READ_FREQUENCY 6000000
