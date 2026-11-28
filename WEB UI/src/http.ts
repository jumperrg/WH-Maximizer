// HTTP connection to the controller's web server (src/web_ui.h). Used when the UI is served by the board,
// or with ?device=<ip> from the dev server.
import { Config, Sequence } from './types';

export interface WifiStatus {
  mode: 'off' | 'connecting' | 'station' | 'ap';
  ssid?: string;
  ip?: string;
  hostname?: string;
  savedSsid?: string; // network from /wifi.json, also when it could not be joined
  connected?: boolean;
}

export interface DeviceStatus {
  value: number;
  preset: string;
  presetNumber: number;
  bpm?: number; // firmware with tap tempo / MIDI clock
  midiClock?: boolean; // the tempo comes from the MIDI clock, it cannot be set
  wifi: WifiStatus;
}

export interface WifiSettings {
  ssid?: string;
  password?: string;
  hostname?: string;
  apSsid?: string;
  apPassword?: string;
}

const TIMEOUT_MS = 4000;

export class HttpDevice {
  constructor(readonly base: string) {}

  /** null when there is no controller at base ('' = the server this page came from) */
  static async probe(base: string): Promise<HttpDevice | null> {
    const device = new HttpDevice(base);
    try {
      await device.status();
      return device;
    } catch {
      return null;
    }
  }

  status() {
    return this.call<DeviceStatus>('/api/status');
  }

  readConfig() {
    return this.call<Config>('/api/config');
  }

  async writeConfig(config: Config) {
    await this.call('/api/config', JSON.stringify(config));
  }

  /** with a sequence: plays it instead of the device's saved version */
  async play(name: string, sequence?: Sequence) {
    await this.call(`/api/play?name=${encodeURIComponent(name)}`, sequence ? JSON.stringify(sequence) : '');
  }

  async setBpm(bpm: number) {
    await this.call('/api/tempo', JSON.stringify({ bpm }));
  }

  async saveWifi(settings: WifiSettings) {
    await this.call('/api/wifi', JSON.stringify(settings));
  }

  async forgetWifi() {
    await this.call('/api/wifi/forget', '');
  }

  /** GET without body, POST with body; a string body goes as text/plain, so no CORS preflight is needed */
  private async call<T = unknown>(path: string, body?: string): Promise<T> {
    const response = await fetch(this.base + path, {
      method: body === undefined ? 'GET' : 'POST',
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`unexpected answer from ${path}`);
    }
    if (!response.ok) throw new Error((data as { error?: string }).error ?? response.statusText);
    return data as T;
  }
}
