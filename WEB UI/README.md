# Whammy Mini – configurator

Web UI for the controller's sequences config (`../data/config.json`).

```
npm install
npm run dev        # http://localhost:5173
```

- **Envelope**: y = MIDI CC value 0–127, x = time in ms (length set by *Window*, *Fit* shows the whole sequence).
  Drag a handle: up/down = value, left/right = ramp time / hold time. Double-click after the end adds a ramp.
  Grey bars = random value ranges, grey handles = random (edit them in the table).
- **Preview** plays the sequence on the screen preview (the round buttons simulate the foot buttons).
- **Device** (Chrome / Edge, Web Serial): *Connect* the board, *Read* its config, *Send to device* saves it there.
  Close `pio device monitor` first – only one program can open the port.
- **Export** downloads `config.json` – put it in `../data/` to make it the firmware default.
- `?seq=<name>` opens a sequence directly.

The keyframe logic in `src/sequence.ts` is a port of the firmware's `src/sequence.cpp` – keep them in sync.
