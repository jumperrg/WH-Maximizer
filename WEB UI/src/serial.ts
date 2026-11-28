// Web Serial connection to the controller (Chrome / Edge). Uses the firmware's serial commands:
// "{json}" merge + save, "get" print config, "play <name> [points]", "default", "bpm [n]".
import { Config, Sequence } from './types';

/* minimal Web Serial typings */
interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}
declare global {
  interface Navigator {
    serial?: { requestPort(): Promise<SerialPortLike> };
  }
}

export const serialSupported = () => 'serial' in navigator;

/** the firmware drops longer lines (SERIAL_LINE_MAX) */
export const SERIAL_LINE_MAX = 8192;

type LineListener = (line: string) => void;

export class DeviceSerial {
  private port: SerialPortLike | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private listeners = new Set<LineListener>();
  onClose: (() => void) | null = null;

  get connected() {
    return this.port !== null;
  }

  onLine(listener: LineListener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async connect() {
    if (!navigator.serial) throw new Error('Web Serial is not supported in this browser (use Chrome or Edge)');
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 115200 });
    // like `pio device monitor`: release DTR / RTS so the ESP32 auto-reset circuit does not hold it in reset
    await port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(() => {});
    this.port = port;
    void this.readLoop();
  }

  async disconnect() {
    const port = this.port;
    this.port = null;
    await this.reader?.cancel().catch(() => {});
    await port?.close().catch(() => {});
    this.onClose?.();
  }

  async send(line: string) {
    if (!this.port?.writable) throw new Error('not connected');
    const writer = this.port.writable.getWriter();
    try {
      await writer.write(new TextEncoder().encode(line + '\n'));
    } finally {
      writer.releaseLock();
    }
  }

  /** with a sequence: plays it instead of the device's saved version */
  play(name: string, sequence?: Sequence) {
    return this.send('play ' + name + (sequence ? ' ' + JSON.stringify(sequence) : ''));
  }

  setBpm(bpm: number) {
    return this.send('bpm ' + bpm);
  }

  /** the device's tempo: "bpm" answers "120.0 BPM" or "128.0 BPM (MIDI clock)" */
  async readTempo(): Promise<{ bpm: number; midiClock: boolean }> {
    const line = await this.request('bpm', (l) => /^\d+(\.\d+)? BPM/.test(l));
    return { bpm: parseFloat(line), midiClock: line.includes('MIDI clock') };
  }

  /** sends a command and resolves with the first line accepted by `match` */
  async request(line: string, match: (line: string) => boolean, timeoutMs = 3000): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`no answer to "${line.slice(0, 40)}"`));
      }, timeoutMs);
      const off = this.onLine((l) => {
        if (match(l)) {
          clearTimeout(timer);
          off();
          resolve(l);
        }
      });
      this.send(line).catch((e) => {
        clearTimeout(timer);
        off();
        reject(e);
      });
    });
  }

  /** "get": the firmware prints the config as pretty JSON over several lines */
  async readConfig(timeoutMs = 3000): Promise<Config> {
    return new Promise((resolve, reject) => {
      let text = '';
      let depth = 0;
      const timer = setTimeout(() => {
        off();
        reject(new Error('no config received'));
      }, timeoutMs);
      const off = this.onLine((l) => {
        if (depth === 0 && !l.trimStart().startsWith('{')) return; // other output before the JSON
        text += l + '\n';
        for (const c of l) depth += c === '{' ? 1 : c === '}' ? -1 : 0;
        if (depth === 0) {
          clearTimeout(timer);
          off();
          try {
            resolve(JSON.parse(text));
          } catch (e) {
            reject(e);
          }
        }
      });
      this.send('get').catch((e) => {
        clearTimeout(timer);
        off();
        reject(e);
      });
    });
  }

  /** replaces the device config: merge of the new config plus nulls for entries the device has but `config` not */
  async writeConfig(config: Config): Promise<void> {
    const device = await this.readConfig();
    const withRemovals = <T,>(local: Record<string, T> = {}, remote: Record<string, unknown> = {}) => {
      const merged: Record<string, T | null> = { ...local };
      for (const key of Object.keys(remote)) if (!(key in local)) merged[key] = null;
      return merged;
    };
    const payload = {
      midi: config.midi ?? {},
      tempo: { tapLatency: config.tempo?.tapLatency ?? null }, // null removes it on the device
      buttons: withRemovals(config.buttons, device.buttons),
      sequences: withRemovals(config.sequences, device.sequences),
    };
    const line = JSON.stringify(payload);
    if (line.length >= SERIAL_LINE_MAX)
      throw new Error(`config is ${line.length} bytes, the firmware accepts lines up to ${SERIAL_LINE_MAX - 1}`);
    const answer = await this.request(line, (l) => l.startsWith('ok') || l.startsWith('error'));
    if (answer.startsWith('error')) throw new Error('device: ' + answer);
  }

  private async readLoop() {
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (this.port?.readable) {
        this.reader = this.port.readable.getReader();
        try {
          for (;;) {
            const { value, done } = await this.reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let nl: number;
            while ((nl = buffer.search(/\r?\n/)) >= 0) {
              const line = buffer.slice(0, nl);
              buffer = buffer.slice(buffer[nl] === '\r' ? nl + 2 : nl + 1);
              this.listeners.forEach((l) => l(line));
            }
          }
        } finally {
          this.reader.releaseLock();
          this.reader = null;
        }
      }
    } catch {
      // device unplugged
    }
    if (this.port) {
      this.port = null;
      this.onClose?.();
    }
  }
}
