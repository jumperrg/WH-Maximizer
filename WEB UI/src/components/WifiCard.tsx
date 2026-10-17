import { useState } from 'react';
import { HttpDevice, WifiStatus } from '../http';

interface Props {
  device: HttpDevice;
  wifi: WifiStatus | null;
  onDone: (message: string, error?: boolean) => void;
}

const MODE_TEXT: Record<WifiStatus['mode'], string> = {
  off: 'off',
  connecting: 'connecting…',
  station: 'network',
  ap: 'access point',
};

/** Wi-Fi settings of the board (/wifi.json); only shown when the UI talks to the board over HTTP */
export function WifiCard({ device, wifi, onDone }: Props) {
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>, message: string) => {
    setBusy(true);
    try {
      await fn();
      onDone(message);
    } catch (e) {
      onDone((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const join = () =>
    run(
      () => device.saveWifi({ ssid: ssid.trim(), password }),
      `joining "${ssid.trim()}" – open http://${wifi?.hostname ?? 'whammy'}.local or the IP on the display`,
    );

  const useAccessPoint = () => {
    if (!confirm('Forget the network and switch the board to its own access point?')) return;
    void run(() => device.forgetWifi(), 'switching to the access point – join it and open http://192.168.4.1');
  };

  return (
    <section className="card wifi-card">
      <h2>Wi-Fi</h2>
      {wifi ? (
        <dl className="wifi-status">
          <dt>Mode</dt>
          <dd>{MODE_TEXT[wifi.mode]}</dd>
          {wifi.ssid && (
            <>
              <dt>{wifi.mode === 'ap' ? 'AP name' : 'Network'}</dt>
              <dd>{wifi.ssid}</dd>
            </>
          )}
          {wifi.ip && (
            <>
              <dt>IP</dt>
              <dd className="mono">{wifi.ip}</dd>
            </>
          )}
          {wifi.hostname && (
            <>
              <dt>Name</dt>
              <dd className="mono">{wifi.hostname}.local</dd>
            </>
          )}
        </dl>
      ) : (
        <p className="muted">board not reachable</p>
      )}

      <form
        className="wifi-form"
        onSubmit={(e) => {
          e.preventDefault();
          void join();
        }}
      >
        <input placeholder={wifi?.savedSsid || 'network name (SSID)'} value={ssid} onChange={(e) => setSsid(e.target.value)} />
        <input type="password" placeholder="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className="primary" type="submit" disabled={busy || !ssid.trim()}>
          Join network
        </button>
      </form>
      <button className="wide" onClick={useAccessPoint} disabled={busy || wifi?.mode === 'ap'}>
        Use access point
      </button>
      <p className="muted small">The board restarts Wi-Fi after a change, so this page loses the connection.</p>
    </section>
  );
}
