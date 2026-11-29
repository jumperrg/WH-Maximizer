# WH Maximizer

[![Watch on Instagram](https://img.shields.io/badge/Watch_on-Instagram-E4405F?style=for-the-badge&logo=instagram&logoColor=white)](https://www.instagram.com/reel/DgBWK1KRMlJ/)

An ESP32 MIDI controller that plays recorded MIDI CC sequences (sweeps, vibrato, trills, arpeggios) from foot buttons or a touch screen. It is made for driving the expression input of a pitch-shift pedal over MIDI.
The sequences are edited in a browser configurator. The board serves the configurator itself over Wi-Fi, and it can also connect over USB.

![WH Maximizer configurator](docs/web-ui.png)

## Features

- **Sequences:** each one is a list of `[ms, value]` points with straight lines between them, sent as one MIDI CC (channel and CC number are configurable).
- **Buttons:** you choose which sequence each foot button (`left` / `right`) and the touch screen (`touch`) plays.
- **Tempo:** you can set the BPM with tap tempo. While a MIDI clock is running on MIDI in, the board follows it instead.
- **Display:** shows the current value, the preset, the BPM and a graph of the playing sequence. The previous / next preset arrows and the TAP button work on the touch screen.
- **Web configurator:** an envelope editor and an arp preset generator. It also has a live preview of the device screen, import / export of `config.json`, and Wi-Fi setup.

## Hardware

| PlatformIO env        | Board                                  | Layout                                    |
| --------------------- | -------------------------------------- | ----------------------------------------- |
| `ttgo-t-display`      | LilyGO TTGO T-Display (ST7789 135×240) | two foot buttons                          |
| `wt32-sc01`           | WT32-SC01 (ST7796S 320×480, touch)     | portrait, the touch screen is the button  |
| `wt32-sc01-landscape` | WT32-SC01                              | landscape, TAP column, foot button labels |

MIDI out is on UART2 (`MIDI_TX_GPIO`), and MIDI in (`MIDI_RX_GPIO`) is used for the clock. The pins and display options for each board are documented in [platformio.ini](platformio.ini).

## Build and flash

```
pio run -e wt32-sc01 -t upload
```

The default config ([data/config.json](data/config.json)) and the built web UI ([data/index.html.gz](data/index.html.gz)) are embedded in the firmware. You do not need npm to build it.
Settings saved on the board (config and Wi-Fi) stay in place through firmware updates.

## Web UI

Open the configurator:

- **Access point:** join `WhammyMini-XXXX` (password `whammy123`) and open http://192.168.4.1
- **Your network:** set it up in the Wi-Fi card, then open http://whammy.local or the IP shown on the display.
- **USB:** run the dev server and use _Connect_ (Web Serial, Chrome / Edge).

Development and the editor controls are described in [WEB UI/README.md](WEB%20UI/README.md):

```
cd "WEB UI"
npm install
npm run dev     # http://localhost:5173, add ?device=<board ip> to talk to the board
npm run build   # writes ../data/index.html.gz
```

## Serial commands

At 115200 baud, one command per line:

| Command                                | Does                                          |
| -------------------------------------- | --------------------------------------------- |
| `get`                                  | prints the config                             |
| `{...}`                                | merges this JSON into the config and saves it |
| `play <name>`                          | plays a sequence                              |
| `default`                              | restores the default config                   |
| `tap` / `bpm` / `bpm <n>`              | taps the tempo, shows or sets the BPM         |
| `wifi {"ssid":"...","password":"..."}` | joins a network (`wifi ap`: access point)     |

## License

[MIT](LICENSE)
