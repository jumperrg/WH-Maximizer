import { useState } from 'react';
import { ArpDirection, ArpOptions, maxRepeats, SCALES, ScaleName } from '../arp';
import { NOTE_VALUES, REFERENCE_BPM } from '../tempo';
import { NumberInput } from './inputs';

/** creates a new sequence that steps through a scale (src/arp.ts) */
export function ArpCard({ onCreate }: { onCreate: (options: ArpOptions) => void }) {
  const [options, setOptions] = useState<ArpOptions>({
    scale: 'pentatonicMinor',
    range: 24,
    noteMs: 125, // 1/16 at REFERENCE_BPM: the sequence gets division 4
    direction: 'up',
    repeats: 1,
  });
  const set = <K extends keyof ArpOptions>(key: K, value: ArpOptions[K]) => setOptions((o) => ({ ...o, [key]: value }));
  const max = maxRepeats(options); // firmware keyframe limit
  const repeats = Math.min(options.repeats, max);

  return (
    <section className="card">
      <h2>Arp presets</h2>
      <label className="field">
        <span>Scale</span>
        <select value={options.scale} onChange={(e) => set('scale', e.target.value as ScaleName)}>
          {Object.entries(SCALES).map(([name, { label }]) => (
            <option key={name} value={name}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field" title="the Whammy's shift range that CC 0..127 covers">
        <span>Range</span>
        <select value={options.range} onChange={(e) => set('range', Number(e.target.value) as 12 | 24)}>
          <option value={12}>1 octave (12 st)</option>
          <option value={24}>2 octaves (24 st)</option>
        </select>
      </label>
      <label className="field">
        <span>Pattern</span>
        <select value={options.direction} onChange={(e) => set('direction', e.target.value as ArpDirection)}>
          <option value="up">Up</option>
          <option value="down">Down</option>
          <option value="upDown">Up-down</option>
        </select>
      </label>
      <label className="field" title={`note length at ${REFERENCE_BPM} BPM, the sequence follows the tempo`}>
        <span>Note</span>
        <select
          value={NOTE_VALUES.find((n) => Math.round(n.ms) === options.noteMs)?.label ?? ''}
          onChange={(e) => {
            const note = NOTE_VALUES.find((n) => n.label === e.target.value);
            if (note) set('noteMs', Math.round(note.ms));
          }}
        >
          <option value="">custom</option>
          {NOTE_VALUES.map((n) => (
            <option key={n.label} value={n.label}>
              {n.label} ({Math.round(n.ms)} ms)
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Note ms</span>
        <NumberInput value={options.noteMs} min={10} max={10000} dragScale={5} onChange={(v) => v && set('noteMs', v)} />
      </label>
      <label className="field" title={`up to ${max} for this scale (firmware limit: 256 keyframes)`}>
        <span>Repeats</span>
        <NumberInput value={repeats} min={1} max={max} dragScale={0.2} onChange={(v) => v && set('repeats', v)} />
      </label>
      <button className="wide" onClick={() => onCreate({ ...options, repeats })}>
        + New arp sequence
      </button>
    </section>
  );
}
