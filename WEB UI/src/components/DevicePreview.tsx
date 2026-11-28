import { useMemo } from 'react';
import { roundValue } from '../sequence';
import { TAP_BUTTON_NAME } from '../tempo';
import { VALUE_MAX } from '../types';

interface Props {
  value: number;
  bpm: number;
  midiClock: boolean;
  /** performance.now () of the last tap + the latency: the beat flash starts from there */
  beatOrigin: number;
  /** restarts the flash when it changes */
  tapLatency: number;
  buttons: { name: string; sequence?: string }[];
  onPress: (button: string) => void;
}

/** the T-Display screen: full-width red bar from the bottom, value in the middle, tempo at the top right */
export function DevicePreview({ value, bpm, midiClock, beatOrigin, tapLatency, buttons, onPress }: Props) {
  const beatMs = 60000 / bpm;
  // once per tap (not per render): a positive delay starts the first beat later, a negative one in the middle of a beat
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const beatDelay = useMemo(() => beatOrigin - performance.now(), [beatOrigin, tapLatency]);
  return (
    <div className="device">
      <div className="screen">
        <div className="bar" style={{ height: `${(value / VALUE_MAX) * 100}%` }} />
        <div className="value">{roundValue(value)}</div>
        <div
          key={`${beatOrigin} ${tapLatency}`} // restarts the animation on a tap
          className="screen-tempo"
          style={{ animationDuration: `${beatMs}ms`, animationDelay: `${beatDelay}ms` }}
          title="tempo, brighter on the beat"
        >
          {Math.round(bpm)} {midiClock ? 'MIDI' : 'BPM'}
        </div>
      </div>
      <div className="device-buttons">
        {buttons.map((b) => {
          const isTap = b.sequence === TAP_BUTTON_NAME;
          return (
            <button
              key={b.name}
              className="foot"
              disabled={!b.sequence}
              title={isTap ? 'tap tempo' : b.sequence ? `preview "${b.sequence}"` : 'not mapped'}
              onClick={() => onPress(b.name)}
            >
              <span className="foot-led" />
              <span className="foot-ring">
                <span className="foot-cap" />
              </span>
              <span className="foot-label">{b.name}</span>
              <span className="foot-seq">{isTap ? '⏱ tap' : b.sequence ?? '—'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
