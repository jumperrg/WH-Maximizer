import { useEffect, useMemo, useRef, useState } from 'react';
import firmwareDefault from '../../data/config.json';
import { ArpOptions, arpName, buildArp } from './arp';
import { ArpCard } from './components/ArpCard';
import { DevicePreview } from './components/DevicePreview';
import { Envelope } from './components/Envelope';
import { DiceIcon, NumberInput } from './components/inputs';
import { StepEditor } from './components/StepEditor';
import { WifiCard } from './components/WifiCard';
import { formatConfig } from './format';
import { DeviceStatus, HttpDevice } from './http';
import { buildKeyframes, isRange, Keyframe, seededRng, validateConfig, valueAt } from './sequence';
import { DeviceSerial, serialSupported } from './serial';
import { uniqueName } from './steps';
import { Config, DEFAULT_MIDI_CC, DEFAULT_MIDI_CHANNEL, DEVICE_BUTTONS, Step } from './types';

const STORAGE_KEY = 'whammy-mini-config';
const GRID_KEY = 'whammy-mini-grid';
const DEFAULT_CONFIG = firmwareDefault as unknown as Config;

function loadStored(): Config {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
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

const hasRandom = (steps: Step[]) => steps.some((s) => Object.values(s).some(isRange));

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
  play(name: string): Promise<void>;
}

interface Playback {
  sequence: string;
  keyframes: Keyframe[];
  start: number;
}

export default function App() {
  const [config, setConfig] = useState<Config>(loadStored);
  const names = Object.keys(config.sequences);
  // ?seq=<name> opens that sequence
  const [selectedSeq, setSelectedSeq] = useState<string>(() => new URLSearchParams(location.search).get('seq') ?? names[0] ?? '');
  const [selectedStep, setSelectedStep] = useState<number | null>(null);
  const [seed, setSeed] = useState(1);
  const [windowMs, setWindowMs] = useState(2000);
  // ?grid=12|24 sets the y axis marks
  const [semitones, setSemitones] = useState(
    () => Number(new URLSearchParams(location.search).get('grid') ?? localStorage.getItem(GRID_KEY)) || 0,
  );
  const [playback, setPlayback] = useState<Playback | null>(null);
  const [playheadMs, setPlayheadMs] = useState<number | null>(null);
  const [value, setValue] = useState(0);
  const valueRef = useRef(0);
  const [toast, setToast] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const serial = useRef(new DeviceSerial()).current;
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [command, setCommand] = useState('');
  const [wifiDevice, setWifiDevice] = useState<HttpDevice | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus | null>(null);
  const device: Device | null = wifiDevice ?? (connected ? serial : null);

  const steps = config.sequences[selectedSeq] ?? [];
  const errors = useMemo(() => validateConfig(config), [config]);

  const { keyframes, error } = useMemo(() => {
    try {
      return { keyframes: buildKeyframes(steps, 0, seededRng(seed)), error: null };
    } catch (e) {
      return { keyframes: null, error: (e as Error).message };
    }
  }, [steps, seed]);
  const shownKeyframes = playback?.sequence === selectedSeq ? playback.keyframes : keyframes;

  // ---------- persistence / selection ----------
  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(config)), [config]);
  useEffect(() => localStorage.setItem(GRID_KEY, String(semitones)), [semitones]);

  useEffect(() => {
    if (!config.sequences[selectedSeq]) setSelectedSeq(Object.keys(config.sequences)[0] ?? '');
  }, [config, selectedSeq]);

  useEffect(() => {
    setSelectedStep(null);
    setWindowMs(fitWindow(keyframes));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSeq]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // ---------- preview playback (same as the firmware: restarts from the current value) ----------
  useEffect(() => {
    if (!playback) return;
    let raf = 0;
    const end = playback.keyframes[playback.keyframes.length - 1].t;
    const tick = () => {
      const t = performance.now() - playback.start;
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
    const s = config.sequences[sequence];
    if (!s) return;
    const newSeed = (Math.random() * 2 ** 31) | 0;
    try {
      const kf = buildKeyframes(s, valueRef.current, seededRng(newSeed));
      if (sequence === selectedSeq) setSeed(newSeed);
      setPlayback({ sequence, keyframes: kf, start: performance.now() });
    } catch (e) {
      setToast({ kind: 'error', text: (e as Error).message });
    }
  };

  // ---------- config editing ----------
  const update = (fn: (c: Config) => Config) => setConfig((c) => fn(structuredClone(c)));

  const setSteps = (next: Step[]) =>
    update((c) => {
      c.sequences[selectedSeq] = next;
      return c;
    });

  const addSequence = () => {
    const name = uniqueName('sequence', names);
    update((c) => {
      c.sequences[name] = [{ jump: 0 }, { ramp: 127, ms: 1000 }, { ramp: 0, ms: 1000 }];
      return c;
    });
    setSelectedSeq(name);
  };

  const addArp = (options: ArpOptions) => {
    const name = uniqueName(arpName(options), names);
    update((c) => {
      c.sequences[name] = buildArp(options);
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
    if (!confirm(`Delete sequence "${selectedSeq}"?`)) return;
    update((c) => {
      delete c.sequences[selectedSeq];
      for (const [b, s] of Object.entries(c.buttons ?? {})) if (s === selectedSeq) delete c.buttons![b];
      return c;
    });
  };

  const renameSequence = (to: string) => {
    to = to.trim();
    if (!to || to === selectedSeq) return;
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
    const off = serial.onLine((line) => setLog((l) => [...l.slice(-299), line]));
    serial.onClose = () => setConnected(false);
    return () => {
      off();
    };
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

  const sendCommand = () =>
    deviceAction('command', async () => {
      if (!command.trim()) return;
      setLog((l) => [...l, '> ' + command]);
      await serial.send(command);
      setCommand('');
    });

  // ---------- render ----------
  const buttonNames = [...new Set([...DEVICE_BUTTONS, ...Object.keys(config.buttons ?? {})])];
  const buttonsOf = (seq: string) => buttonNames.filter((b) => config.buttons?.[b] === seq);

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo">
          <span className="logo-main">whammy</span>
          <span className="logo-sub">mini controller</span>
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
                    <span className="count">{config.sequences[n].length}</span>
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
                <div className="toolbar">
                  <label className="inline" title="y axis marks: the 0..127 range as 12 or 24 semitones (Whammy shift range)">
                    <span>Grid</span>
                    <select value={semitones} onChange={(e) => setSemitones(Number(e.target.value))}>
                      <option value={0}>CC</option>
                      <option value={12}>12 st</option>
                      <option value={24}>24 st</option>
                    </select>
                  </label>
                  <label className="inline" title="length of the time axis">
                    <span>Window</span>
                    <NumberInput value={windowMs} min={10} max={600000} dragScale={10} onChange={(v) => v && setWindowMs(v)} />
                    <span className="unit">ms</span>
                  </label>
                  <button onClick={() => setWindowMs(fitWindow(shownKeyframes))}>Fit</button>
                  {hasRandom(steps) && (
                    <button onClick={() => setSeed((Math.random() * 2 ** 31) | 0)} title="new random values">
                      <DiceIcon /> Re-roll
                    </button>
                  )}
                  <button className="primary" onClick={() => preview(selectedSeq)} disabled={!keyframes}>
                    ▶ Preview
                  </button>
                  <button
                    onClick={() => deviceAction('play', () => device!.play(selectedSeq))}
                    disabled={!device}
                    title="the device plays its saved version of this sequence"
                  >
                    ▶ On device
                  </button>
                  <button onClick={duplicateSequence} title="duplicate sequence">
                    ⧉
                  </button>
                  <button className="danger" onClick={deleteSequence} title="delete sequence">
                    ✕
                  </button>
                </div>
              </div>

              <Envelope
                steps={steps}
                keyframes={shownKeyframes}
                error={error}
                windowMs={windowMs}
                semitones={semitones}
                playheadMs={playback?.sequence === selectedSeq ? playheadMs : null}
                playValue={playback?.sequence === selectedSeq ? value : null}
                selected={selectedStep}
                onSelect={setSelectedStep}
                onChangeStep={(i, s) => setSteps(steps.map((x, j) => (j === i ? s : x)))}
                onAppend={(s) => {
                  setSteps([...steps, s]);
                  setSelectedStep(steps.length);
                }}
                onDelete={(i) => {
                  setSteps(steps.filter((_, j) => j !== i));
                  setSelectedStep(null);
                }}
              />
              {error && <p className="error-line">{error}</p>}

              <StepEditor steps={steps} selected={selectedStep} onSelect={setSelectedStep} onChange={setSteps} />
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
              buttons={DEVICE_BUTTONS.map((name) => ({ name, sequence: config.buttons?.[name] }))}
              onPress={(b) => config.buttons?.[b] && preview(config.buttons[b])}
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
        {serialSupported() && (
        <details>
          <summary>Serial monitor {connected ? '' : '(not connected)'}</summary>
          <pre className="log">{log.join('\n') || '—'}</pre>
          <div className="command">
            <input
              value={command}
              placeholder="get · play <name> · default · {json}"
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendCommand()}
              disabled={!connected}
            />
            <button onClick={sendCommand} disabled={!connected}>
              Send
            </button>
          </div>
        </details>
        )}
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
