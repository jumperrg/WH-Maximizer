import { roundValue } from '../sequence';
import { VALUE_MAX } from '../types';

interface Props {
  value: number;
  buttons: { name: string; sequence?: string }[];
  onPress: (button: string) => void;
}

/** the T-Display screen: full-width red bar from the bottom, value in the middle */
export function DevicePreview({ value, buttons, onPress }: Props) {
  return (
    <div className="device">
      <div className="screen">
        <div className="bar" style={{ height: `${(value / VALUE_MAX) * 100}%` }} />
        <div className="value">{roundValue(value)}</div>
      </div>
      <div className="device-buttons">
        {buttons.map((b) => (
          <button
            key={b.name}
            className="foot"
            disabled={!b.sequence}
            title={b.sequence ? `preview "${b.sequence}"` : 'not mapped'}
            onClick={() => onPress(b.name)}
          >
            <span className="foot-led" />
            <span className="foot-ring">
              <span className="foot-cap" />
            </span>
            <span className="foot-label">{b.name}</span>
            <span className="foot-seq">{b.sequence ?? '—'}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
