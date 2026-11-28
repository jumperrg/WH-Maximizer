import { useEffect, useMemo, useRef, useState } from 'react';
import firmwareDefault from '../../data/config.json';
import { ArpOptions, arpName, buildArp } from './arp';
import { ArpCard } from './components/ArpCard';
import { DevicePreview } from './components/DevicePreview';
import { Envelope } from './components/Envelope';
import { NumberInput } from './components/inputs';
import { PointEditor } from './components/PointEditor';
import { WifiCard } from './components/WifiCard';
import { formatConfig } from './format';
import { DeviceStatus, HttpDevice } from './http';
import { buildKeyframes, endAtZero, Keyframe, makeSequence, seqDivision, seqPoints, validateConfig, valueAt } from './sequence';
import { DeviceSerial, serialSupported } from './serial';
import { uniqueName } from './names';
import {
  BPM_MAX,
  BPM_MIN,
  clampBpm,
  DIVISIONS,
  divisionOf,
  formatBeats,
  REFERENCE_BPM,
  stepMs,
  TAP_BUTTON_NAME,
  TAP_LATENCY_MAX,
  TapTempo,
} from './tempo';
import { Config, DEFAULT_MIDI_CC, DEFAULT_MIDI_CHANNEL, DEVICE_BUTTONS, Point, Sequence } from './types';

const STORAGE_KEY = 'whammy-mini-config';
const GRID_KEY = 'whammy-mini-grid';
const BPM_KEY = 'whammy-mini-bpm';
const BPM_SEND_DELAY_MS = 200; // dragging the BPM input sends only the value it stops at
const DEFAULT_CONFIG = firmwareDefault as unknown as Config;

function loadStored(): Config {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const stored = raw ? (JSON.parse(raw) as Config) : null;
    // older versions stored jump / ramp steps instead of [ms, value] points: start from the default then
    if (stored && Object.values(stored.sequences ?? {}).every((s) => seqPoints(s).every(Array.isArray))) return stored;
  } catch {
    /* ignore */
  }
  return structuredClone(DEFAULT_CONFIG);
}

/** x-axis length that shows the whole sequence */
function fitWindow(keyframes: Keyframe[] | null) {
  const end = keyframes ? keyframes[keyframes.length - 1].t : 0;
  const target = Math.max(100, end * 1.1);
  const unit = target > 5000 ? 1000 : target > 1000 ? 250 : 50;
  return Math.ceil(target / unit) * unit;
}

const STATUS_POLL_MS = 1500;

/** the board's web server: the page's own server, or ?device=<ip> (for the dev server) */
function deviceBase() {
  const host = new URLSearchParams(location.search).get('device');
  return host ? (host.startsWith('http') ? host : `http://${host}`) : '';
}

/** what Read / Send / Play need, implemented by DeviceSerial (USB) and HttpDevice (Wi-Fi) */
interface Device {
  readConfig(): Promise<Config>;
  writeConfig(config: Config): Promise<void>;
  play(name: string, sequence?: Sequence): Promise<void>;
  setBpm(bpm: number): Promise<void>;
}

interface Playback {
  sequence: string;
  keyframes: Keyframe[];
}

export default function App() {
  const [config, setConfig] = useState<Config>(loadStored);
  const names = Object.keys(config.sequences);
  // ?seq=<name> opens that sequence
  const [selectedSeq, setSelectedSeq] = useState<string>(() => new URLSearchParams(location.search).get('seq') ?? names[0] ?? '');
  const [selectedPoint, setSelectedPoint] = useState<number | null>(null);
  const [windowMs, setWindowMs] = useState(2000);
  // ?grid=12|24 sets the y axis marks
  const [semitones, setSemitones] = useState(
    () => Number(new URLSearchParams(location.search).get('grid') ?? localStorage.getItem(GRID_KEY)) || 0,
  );
  const [playback, setPlayback] = useState<Playback | null>(null);
  const [playheadMs, setPlayheadMs] = useState<number | null>(null);
  const [value, setValue] = useState(0);
  const valueRef = useRef(0);
  // tempo: the preview plays at it, and it is sent to / taken from the board
  const [bpm, setBpmState] = useState(() => clampBpm(Number(localStorage.getItem(BPM_KEY)) || REFERENCE_BPM));
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  const [midiClock, setMidiClock] = useState(false); // the board follows a MIDI clock: its tempo cannot be set
  const [beatOrigin, setBeatOrigin] = useState(0); // restarts the beat flash of the preview on a tap
  const tapTempo = useRef(new TapTempo()).current;
  const bpmSendTimer = useRef<ReturnType<typeof setTimeout>>();
  const lastDeviceBpm = useRef<number | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const serial = useRef(new DeviceSerial()).current;
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wifiDevice, setWifiDevice] = useState<HttpDevice | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus | null>(null);
  const device: Device | null = wifiDevice ?? (connected ? serial : null);

  const points = seqPoints(config.sequences[selectedSeq]);
  const division = seqDivision(config.sequences[selectedSeq]);
  const errors = useMemo(() => validateConfig(config), [config]);

  const { keyframes, error } = useMemo(() => {
    try {
      return { keyframes: buildKeyframes(points, 0), error: null };
    } catch (e) {
      return { keyframes: null, error: (e as Error).message };
    }
  }, [points]);
  const shownKeyframes = playback?.sequence === selectedSeq ? playback.keyframes : keyframes;

  // ---------- persistence / selection ----------
  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(config)), [config]);
  useEffect(() => localStorage.setItem(GRID_KEY, String(semitones)), [semitones]);
  useEffect(() => localStorage.setItem(BPM_KEY, String(bpm)), [bpm]);

  useEffect(() => {
    if (!config.sequences[selectedSeq]) setSelectedSeq(Object.keys(config.sequences)[0] ?? '');
  }, [config, selectedSeq]);

  // the list scrolls: keep the selected sequence visible (e.g. a new one at the bottom)
  useEffect(() => {
    document.querySelector('.seq-list li.active')?.scrollIntoView({ block: 'nearest' });
  }, [selectedSeq]);

  useEffect(() => {
    setSelectedPoint(null);
    setWindowMs(fitWindow(keyframes));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSeq]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // ---------- preview playback (same as the firmware: restarts from the current value, speed = tempo) ----------
  useEffect(() => {
    if (!playback) return;
    let raf = 0;
    const end = playback.keyframes[playback.keyframes.length - 1].t;
    let t = 0; // sequence ms
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      t += ((now - last) * bpmRef.current) / REFERENCE_BPM; // a tempo change only changes the speed from here on
      last = now;
      const v = valueAt(playback.keyframes, t);
      valueRef.current = v;
      setValue(v);
      setPlayheadMs(Math.min(t, end));
      if (t >= end) {
        setPlayback(null);
        setPlayheadMs(null);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playback]);

  const preview = (sequence: string) => {
    const p = config.sequences[sequence] && seqPoints(config.sequences[sequence]);
    if (!p) return;
    try {
      const kf = buildKeyframes(p, valueRef.current);
      setPlayback({ sequence, keyframes: kf });
    } catch (e) {
      setToast({ kind: 'error', text: (e as Error).message });
    }
  };

  /** the cursor animation here and, when a device is connected, the edited (unsaved) points on the board */
  const play = () => {
    preview(selectedSeq);
    if (device) void deviceAction('play', () => device.play(selectedSeq, config.sequences[selectedSeq]));
  };

  // ---------- tempo ----------
  const sendBpm = (next: number) => {
    clearTimeout(bpmSendTimer.current);
    if (!device || midiClock) return;
    bpmSendTimer.current = setTimeout(() => {
      lastDeviceBpm.current = next; // not taken back from the status as a change on the board
      void deviceAction('tempo', () => device.setBpm(next));
    }, BPM_SEND_DELAY_MS);
  };

  const setBpm = (next: number) => {
    next = clampBpm(next);
    setBpmState(next);
    sendBpm(next);
  };

  const tap = () => {
    if (midiClock) {
      setToast({ kind: 'error', text: 'the board follows the MIDI clock, taps are ignored' });
      return;
    }
    const now = performance.now();
    const tapped = tapTempo.tap(now);
    if (tapped === undefined) return; // bounce
    setBeatOrigin(now + (config.tempo?.tapLatency ?? 0));
    if (tapped !== null) setBpm(Math.round(tapped * 10) / 10);
  };

  // the board's tempo (tapped there, or the MIDI clock) replaces the one here when it changes
  const adoptDeviceTempo = (deviceBpm: number | undefined, clock: boolean) => {
    setMidiClock(clock);
    if (deviceBpm === undefined) return;
    deviceBpm = Math.round(deviceBpm * 10) / 10;
    if (deviceBpm !== lastDeviceBpm.current) setBpmState(deviceBpm);
    lastDeviceBpm.current = deviceBpm;
  };

  useEffect(() => {
    if (deviceStatus) adoptDeviceTempo(deviceStatus.bpm, deviceStatus.midiClock ?? false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceStatus]);

  // ---------- config editing ----------
  const update = (fn: (c: Config) => Config) => setConfig((c) => fn(structuredClone(c)));

  const setPoints = (next: Point[]) =>
    update((c) => {
      c.sequences[selectedSeq] = makeSequence(endAtZero(next), seqDivision(c.sequences[selectedSeq]));
      return c;
    });

  /** steps per beat of the selected sequence, 0 = none (starts at once, no snapping) */
  const setDivision = (d: number) =>
    update((c) => {
      c.sequences[selectedSeq] = makeSequence(seqPoints(c.sequences[selectedSeq]), d);
      return c;
    });

  /** moves the points to the nearest steps of the grid */
  const quantize = () => {
    const step = stepMs(division);
    if (!step) return;
    setPoints(points.map(([t, v]) => [Math.round(Math.round(t / step) * step), v]));
  };

  const addSequence = () => {
    const name = uniqueName('sequence', names);
    update((c) => {
      c.sequences[name] = [
        [0, 0],
        [1000, 127],
        [2000, 0],
      ];
      return c;
    });
    setSelectedSeq(name);
  };

  const addArp = (options: ArpOptions) => {
    const name = uniqueName(arpName(options), names);
    update((c) => {
      c.sequences[name] = makeSequence(endAtZero(buildArp(options)), divisionOf(options.noteMs));
      return c;
    });
    setSelectedSeq(name);
    setSemitones(options.range); // the grid shows the notes
  };

  const duplicateSequence = () => {
    const name = uniqueName(selectedSeq + '_copy', names);
    update((c) => {
      c.sequences[name] = structuredClone(c.sequences[selectedSeq]);
      return c;
    });
    setSelectedSeq(name);
  };

  const deleteSequence = () => {
    update((c) => {
      delete c.sequences[selectedSeq];
      for (const [b, s] of Object.entries(c.buttons ?? {})) if (s === selectedSeq) delete c.buttons![b];
      return c;
    });
  };

  const renameSequence = (to: string) => {
    to = to.trim();
    if (!to || to === selectedSeq) return;
    if (to === TAP_BUTTON_NAME) {
      setToast({ kind: 'error', text: `"${TAP_BUTTON_NAME}" is the name of the tap tempo button` });
      return;
    }
    if (config.sequences[to]) {
      setToast({ kind: 'error', text: `a sequence "${to}" already exists` });
      return;
    }
    update((c) => {
      // keep the order of the sequences
      c.sequences = Object.fromEntries(Object.entries(c.sequences).map(([k, v]) => [k === selectedSeq ? to : k, v]));
      for (const [b, s] of Object.entries(c.buttons ?? {})) if (s === selectedSeq) c.buttons![b] = to;
      return c;
    });
    setSelectedSeq(to);
  };

  const setButton = (button: string, sequence: string) =>
    update((c) => {
      c.buttons = { ...(c.buttons ?? {}) };
      if (sequence) c.buttons[button] = sequence;
      else delete c.buttons[button];
      return c;
    });

  const setTapLatency = (v: number | undefined) =>
    update((c) => {
      if (v === undefined || v === 0) delete c.tempo?.tapLatency;
      else c.tempo = { ...(c.tempo ?? {}), tapLatency: v };
      if (c.tempo && Object.keys(c.tempo).length === 0) delete c.tempo;
      return c;
    });

  const setMidi = (key: 'channel' | 'cc', v: number | undefined) =>
    update((c) => {
      c.midi = { ...(c.midi ?? {}), [key]: v };
      return c;
    });

  // ---------- files ----------
  const fileInput = useRef<HTMLInputElement>(null);

  const importFile = async (file: File) => {
    try {
      const imported = JSON.parse(await file.text()) as Config;
      if (typeof imported.sequences !== 'object') throw new Error("no 'sequences' in the file");
      setConfig(imported);
      setToast({ kind: 'ok', text: `imported ${file.name}` });
    } catch (e) {
      setToast({ kind: 'error', text: 'import failed: ' + (e as Error).message });
    }
  };

  const exportFile = () => {
    const blob = new Blob([formatConfig(config)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'config.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // ---------- device ----------
  useEffect(() => {
    serial.onClose = () => setConnected(false);
  }, [serial]);

  // served by the board (or ?device=): talk to it over HTTP and poll its status
  useEffect(() => {
    let cancelled = false;
    void HttpDevice.probe(deviceBase()).then((d) => {
      if (cancelled || !d) return;
      setWifiDevice(d);
      d.readConfig()
        .then((cfg) => {
          setConfig(cfg);
          setToast({ kind: 'ok', text: 'config loaded from the board' });
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!wifiDevice) return;
    const poll = () => wifiDevice.status().then(setDeviceStatus, () => setDeviceStatus(null));
    void poll();
    const timer = setInterval(poll, STATUS_POLL_MS);
    return () => clearInterval(timer);
  }, [wifiDevice]);

  const deviceAction = async (what: string, fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setToast({ kind: 'error', text: `${what}: ${(e as Error).message}` });
    } finally {
      setBusy(false);
    }
  };

  const connect = () =>
    deviceAction('connect', async () => {
      if (serial.connected) {
        await serial.disconnect();
        return;
      }
      await serial.connect();
      setConnected(true);
      // older firmware does not answer "bpm": keep the tempo of the page then
      serial.readTempo().then(
        (t) => adoptDeviceTempo(t.bpm, t.midiClock),
        () => {},
      );
      setToast({ kind: 'ok', text: 'connected' });
    });

  const readDevice = () =>
    deviceAction('read', async () => {
      const cfg = await device!.readConfig();
      setConfig(cfg);
      setToast({ kind: 'ok', text: 'config read from the device' });
    });

  const sendDevice = () =>
    deviceAction('send', async () => {
      await device!.writeConfig(config);
      setToast({ kind: 'ok', text: 'config saved on the device' });
    });

  // ---------- render ----------
  const formatLength = (kf: Keyframe[]) => {
    const ms = kf[kf.length - 1].t;
    const text = `${ms} ms · ${formatBeats(ms)}`;
    return bpm === REFERENCE_BPM ? text : `${text} · ${Math.round((ms * REFERENCE_BPM) / bpm)} ms at ${Math.round(bpm)} BPM`;
  };
  const speed = bpm / REFERENCE_BPM;
  const tempoHint = midiClock
    ? 'The board follows the MIDI clock it receives.'
    : `Sequences are written at ${REFERENCE_BPM} BPM` +
      (speed === 1 ? '.' : ` and play ${speed > 1 ? 'faster' : 'slower'} now (×${speed.toFixed(2)}).`);
  const buttonNames = [...new Set([...DEVICE_BUTTONS, ...Object.keys(config.buttons ?? {})])];
  const buttonsOf = (seq: string) => buttonNames.filter((b) => config.buttons?.[b] === seq);

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo">
          <span className="logo-main">WH Maximizer</span>
          <span className="logo-sub">configurator</span>
        </div>
        <div className="topbar-actions">
          <div className="group">
            <button onClick={() => fileInput.current?.click()}>Import</button>
            <button onClick={exportFile}>Export</button>
            <button
              onClick={() => confirm('Replace the current config with the firmware default?') && setConfig(structuredClone(DEFAULT_CONFIG))}
              title="data/config.json of the firmware"
            >
              Default
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importFile(f);
                e.target.value = '';
              }}
            />
          </div>
          <div className="group">
            {wifiDevice ? (
              <>
                <span className={'led' + (deviceStatus ? ' on' : '')} title={deviceStatus ? 'board online' : 'board not reachable'} />
                <span className="device-info" title="board over Wi-Fi">
                  {deviceStatus ? (
                    <>
                      <span className="mono">{deviceStatus.wifi.ip ?? '…'}</span>
                      <span className="preset">
                        {deviceStatus.presetNumber ? `P${deviceStatus.presetNumber} ${deviceStatus.preset}` : 'P-'}
                      </span>
                    </>
                  ) : (
                    'offline'
                  )}
                </span>
              </>
            ) : (
              <>
                <span className={'led' + (connected ? ' on' : '')} title={connected ? 'connected' : 'not connected'} />
                <button
                  onClick={connect}
                  disabled={busy || !serialSupported()}
                  title={serialSupported() ? 'USB (Web Serial)' : 'Web Serial needs Chrome or Edge on https or localhost'}
                >
                  {connected ? 'Disconnect' : 'Connect'}
                </button>
              </>
            )}
            <button onClick={readDevice} disabled={!device || busy}>
              Read
            </button>
            <button
              className="primary"
              onClick={sendDevice}
              disabled={!device || busy || errors.length > 0}
              title={errors.length ? 'fix the config errors first' : 'save the config on the device'}
            >
              Send to device
            </button>
          </div>
        </div>
      </header>

      {toast && <div className={'toast ' + toast.kind}>{toast.text}</div>}

      <main className="layout">
        <aside className="sidebar">
          <section className="card">
            <h2>Sequences</h2>
            <ul className="seq-list">
              {names.map((n) => (
                <li key={n} className={n === selectedSeq ? 'active' : ''} onClick={() => setSelectedSeq(n)}>
                  <span className="seq-name">{n}</span>
                  <span className="seq-meta">
                    {buttonsOf(n).map((b) => (
                      <span key={b} className="badge">
                        {b}
                      </span>
                    ))}
                    <span className="count">{seqPoints(config.sequences[n]).length}</span>
                  </span>
                </li>
              ))}
            </ul>
            <button className="wide" onClick={addSequence}>
              + New sequence
            </button>
          </section>

          <ArpCard onCreate={addArp} />

          <section className="card">
            <h2>Buttons</h2>
            {buttonNames.map((b) => (
              <label key={b} className="field">
                <span>{b}</span>
                <select value={config.buttons?.[b] ?? ''} onChange={(e) => setButton(b, e.target.value)}>
                  <option value="">— none —</option>
                  <option value={TAP_BUTTON_NAME}>⏱ Tap tempo</option>
                  {names.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </section>

          <section className="card">
            <h2>Tempo</h2>
            <div className="tempo-row">
              <NumberInput
                className="bpm-input"
                value={bpm}
                min={BPM_MIN}
                max={BPM_MAX}
                integer={false}
                dragScale={0.5}
                onChange={(v) => v && setBpm(Math.round(v * 10) / 10)}
                title={midiClock ? 'set by the MIDI clock the board receives' : 'beats per minute'}
              />
              <span className="unit">BPM</span>
              <button className="tap-button" onClick={tap} disabled={midiClock} title="tap the beat (the last 4 intervals are averaged)">
                Tap
              </button>
            </div>
            <label className="field" title="latency compensation: the beat comes this many ms after a tap (negative: before it); saved in the config">
              <span>Tap latency</span>
              <span className="field-value">
                <NumberInput
                  value={config.tempo?.tapLatency}
                  placeholder="0"
                  min={-TAP_LATENCY_MAX}
                  max={TAP_LATENCY_MAX}
                  allowEmpty
                  onChange={setTapLatency}
                />
                <span className="unit">ms</span>
              </span>
            </label>
            <p className="hint">{tempoHint}</p>
          </section>

          <section className="card">
            <h2>MIDI out</h2>
            <label className="field">
              <span>Channel</span>
              <NumberInput
                value={config.midi?.channel}
                placeholder={String(DEFAULT_MIDI_CHANNEL)}
                min={1}
                max={16}
                allowEmpty
                onChange={(v) => setMidi('channel', v)}
              />
            </label>
            <label className="field">
              <span>CC #</span>
              <NumberInput
                value={config.midi?.cc}
                placeholder={String(DEFAULT_MIDI_CC)}
                min={0}
                max={127}
                allowEmpty
                onChange={(v) => setMidi('cc', v)}
              />
            </label>
          </section>
        </aside>

        <section className="editor">
          {selectedSeq ? (
            <div className="card">
              <div className="editor-head">
                <SequenceName key={selectedSeq} name={selectedSeq} onRename={renameSequence} />
                {keyframes && (
                  <span className="seq-length" title={`length at ${REFERENCE_BPM} BPM, and at the current tempo`}>
                    {formatLength(keyframes)}
                  </span>
                )}
                <div className="toolbar">
                  <label className="inline" title="y axis marks: the 0..127 range as 12 or 24 semitones (Whammy shift range)">
                    <span>Grid</span>
                    <select value={semitones} onChange={(e) => setSemitones(Number(e.target.value))}>
                      <option value={0}>CC</option>
                      <option value={12}>12 st</option>
                      <option value={24}>24 st</option>
                    </select>
                  </label>
                  <label
                    className="inline"
                    title="beat grid: steps per beat; the sequence starts on the next step of the tap tempo / MIDI clock and points snap to the steps"
                  >
                    <span>Steps</span>
                    <select value={division} onChange={(e) => setDivision(Number(e.target.value))}>
                      <option value={0}>free</option>
                      {DIVISIONS.map((d) => (
                        <option key={d.division} value={d.division}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {division > 0 && (
                    <button onClick={quantize} title="move the points to the nearest steps">
                      Quantize
                    </button>
                  )}
                  <label className="inline" title="length of the time axis">
                    <span>Window</span>
                    <NumberInput value={windowMs} min={10} max={600000} dragScale={10} onChange={(v) => v && setWindowMs(v)} />
                    <span className="unit">ms</span>
                  </label>
                  <button onClick={() => setWindowMs(fitWindow(shownKeyframes))}>Fit</button>
                  <button
                    className="primary"
                    onClick={play}
                    disabled={!keyframes}
                    title={device ? 'preview here and play the edited sequence on the device' : 'preview (no device connected)'}
                  >
                    ▶ Play
                  </button>
                  <button
                    onClick={() => {
                      setPoints([]);
                      setSelectedPoint(null);
                    }}
                    disabled={points.length === 0}
                    title="remove all points of this sequence"
                  >
                    Clear
                  </button>
                  <button onClick={duplicateSequence} title="duplicate sequence">
                    Duplicate
                  </button>
                  <button className="danger" onClick={deleteSequence} title="delete sequence">
                    ✕
                  </button>
                </div>
              </div>

              <Envelope
                points={points}
                keyframes={shownKeyframes}
                error={error}
                windowMs={windowMs}
                semitones={semitones}
                stepMs={stepMs(division)}
                division={division}
                playheadMs={playback?.sequence === selectedSeq ? playheadMs : null}
                playValue={playback?.sequence === selectedSeq ? value : null}
                selected={selectedPoint}
                onSelect={setSelectedPoint}
                onChangePoint={(i, p) => setPoints(points.map((x, j) => (j === i ? p : x)))}
                onInsert={(i, p) => {
                  setPoints([...points.slice(0, i), p, ...points.slice(i)]);
                  setSelectedPoint(i);
                }}
                onDelete={(i) => {
                  setPoints(points.filter((_, j) => j !== i));
                  setSelectedPoint(null);
                }}
              />
              {error && <p className="error-line">{error}</p>}

              <PointEditor points={points} selected={selectedPoint} onSelect={setSelectedPoint} onChange={setPoints} />
            </div>
          ) : (
            <div className="card empty-state">
              <p>No sequences.</p>
              <button className="primary" onClick={addSequence}>
                + New sequence
              </button>
            </div>
          )}
        </section>

        <aside className="right">
          <section className="card device-card">
            <h2>Screen</h2>
            <DevicePreview
              value={value}
              bpm={bpm}
              midiClock={midiClock}
              beatOrigin={beatOrigin}
              tapLatency={config.tempo?.tapLatency ?? 0}
              buttons={DEVICE_BUTTONS.map((name) => ({ name, sequence: config.buttons?.[name] }))}
              onPress={(b) => {
                const seq = config.buttons?.[b];
                if (seq === TAP_BUTTON_NAME) tap();
                else if (seq) preview(seq);
              }}
            />
          </section>
          {wifiDevice && (
            <WifiCard
              device={wifiDevice}
              wifi={deviceStatus?.wifi ?? null}
              onDone={(text, isError) => setToast({ kind: isError ? 'error' : 'ok', text })}
            />
          )}
          <section className="card">
            <h2>Check</h2>
            {errors.length === 0 ? (
              <p className="valid">✓ Config is valid</p>
            ) : (
              <ul className="errors">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </main>

      <section className="bottom">
        <details>
          <summary>config.json</summary>
          <div className="json-actions">
            <button onClick={() => navigator.clipboard.writeText(formatConfig(config)).then(() => setToast({ kind: 'ok', text: 'copied' }))}>
              Copy
            </button>
          </div>
          <pre className="json">{formatConfig(config)}</pre>
        </details>
      </section>
    </div>
  );
}

function SequenceName({ name, onRename }: { name: string; onRename: (to: string) => void }) {
  const [text, setText] = useState(name);
  return (
    <input
      className="seq-title"
      value={text}
      spellCheck={false}
      onChange={(e) => setText(e.target.value.replace(/\s/g, '_'))}
      onBlur={() => {
        onRename(text);
        setText(name);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      title="rename"
    />
  );
}
