https://www.instagram.com/reel/DgBWK1KRMlJ/?utm_source=ig_web_copy_link&knvt=NTc4MTIwNjQ2YQ==

# WH Maximizer

Web UI for the controller's sequences config (`../data/config.json`).

```
npm install
npm run dev        # http://localhost:5173 (add ?device=<board ip> to talk to the board over Wi-Fi)
npm run build      # -> ../data/index.html.gz, then: pio run -t upload
```

## Hosted on the board

`npm run build` writes the whole app as one gzipped file, `../data/index.html.gz`, which is embedded in the firmware:
`pio run -t upload` updates it. Commit it, so the firmware builds without npm.
The config and Wi-Fi settings saved on the board (LittleFS) are kept by firmware updates.

- **Access point** (no `/wifi.json`, or the network cannot be joined within 20 s):
  join `WhammyMini-XXXX` (password `whammy123`), open http://192.168.4.1
- **Your network**: use the Wi-Fi card in the app or the serial command `wifi {"ssid":"...","password":"..."}`.
  (Or put `{"ssid": "...", "password": "..."}` in `../data/wifi.json` and run `pio run -t uploadfs` –
  it copies all of `data/` to the board and
  erases everything saved there.)
  Open http://whammy.local or the IP shown on the display.

When served by the board, the app loads the board's config at start and Read / Send / Play go over HTTP.

- **Envelope**: y = MIDI CC value 0–127, x = time in ms (length set by _Window_, _Fit_ shows the whole sequence).
  A sequence is a list of `[ms, value]` points with straight lines between them: two points at the same time = a jump,
  the same value twice = a pause; a first point after 0 ms glides there from the current value. Every sequence ends at 0: when the last point is above 0, a 0 point is added at its time.
  Drag a point (time and value, it stays between its neighbours). Double-click adds a point where you click (between two points it is inserted between them).
- **Play** runs the sequence on the screen preview and, when a board is connected, sends the edited points to it
  (the round buttons simulate the foot buttons).
- **USB** (Chrome / Edge, Web Serial, only on localhost / https): _Connect_ the board, _Read_ its config, _Send to device_ saves it there.
  Close `pio device monitor` first – only one program can open the port.
- **Export** downloads `config.json` – put it in `../data/` to make it the firmware default.
- `?seq=<name>` opens a sequence directly.

The keyframe logic in `src/sequence.ts` is a port of the firmware's `src/sequence.cpp` – keep them in sync.
