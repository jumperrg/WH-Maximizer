import { stepKind } from '../sequence';
import { changeKind, normalizeStep } from '../steps';
import { Step, VALUE_MAX } from '../types';
import { NumberInput, NumOrRange } from './inputs';

interface Props {
  steps: Step[];
  selected: number | null;
  onSelect: (index: number | null) => void;
  onChange: (steps: Step[]) => void;
}

export function StepEditor({ steps, selected, onSelect, onChange }: Props) {
  const setStep = (i: number, step: Step) => onChange(steps.map((s, j) => (j === i ? normalizeStep(step) : s)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
    onSelect(j);
  };
  const remove = (i: number) => {
    onChange(steps.filter((_, j) => j !== i));
    onSelect(null);
  };
  const duplicate = (i: number) => {
    onChange([...steps.slice(0, i + 1), { ...steps[i] }, ...steps.slice(i + 1)]);
    onSelect(i + 1);
  };
  const add = (step: Step) => {
    onChange([...steps, step]);
    onSelect(steps.length);
  };

  return (
    <div className="steps">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Type</th>
            <th>Value</th>
            <th>Time</th>
            <th>Hold</th>
            <th>Count</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {steps.map((step, i) => {
            const kind = stepKind(step);
            return (
              <tr key={i} className={i === selected ? 'selected' : ''} onClick={() => onSelect(i)}>
                <td className="idx">{i + 1}</td>
                <td>
                  <select value={kind} onChange={(e) => setStep(i, changeKind(step, e.target.value as 'jump' | 'ramp' | 'hold'))}>
                    <option value="jump">jump</option>
                    <option value="ramp">ramp</option>
                    <option value="hold">hold</option>
                  </select>
                </td>
                <td>
                  {kind !== 'hold' && (
                    <NumOrRange
                      value={kind === 'jump' ? step.jump : step.ramp}
                      min={0}
                      max={VALUE_MAX}
                      onChange={(v) => setStep(i, kind === 'jump' ? { ...step, jump: v ?? 0 } : { ...step, ramp: v ?? 0 })}
                    />
                  )}
                </td>
                <td>
                  {kind === 'ramp' && (
                    <div className="timing">
                      <NumberInput
                        value={step.ms ?? step.rate}
                        min={step.rate !== undefined ? 1 : 0}
                        dragScale={step.rate !== undefined ? 1 : 5}
                        onChange={(v) =>
                          setStep(i, step.rate !== undefined ? { ...step, rate: v ?? 1 } : { ...step, ms: v ?? 0 })
                        }
                      />
                      <select
                        value={step.rate !== undefined ? 'rate' : 'ms'}
                        title="ms = duration, /s = speed in values per second"
                        onChange={(e) =>
                          setStep(
                            i,
                            e.target.value === 'rate'
                              ? { ...step, ms: undefined, rate: 127 }
                              : { ...step, rate: undefined, ms: 1000 },
                          )
                        }
                      >
                        <option value="ms">ms</option>
                        <option value="rate">/s</option>
                      </select>
                    </div>
                  )}
                </td>
                <td>
                  <NumOrRange
                    value={step.hold}
                    min={0}
                    optional={kind !== 'hold'}
                    placeholder="—"
                    unit="ms"
                    dragScale={5}
                    onChange={(v) => setStep(i, { ...step, hold: v ?? (kind === 'hold' ? 0 : undefined) })}
                  />
                </td>
                <td>
                  <NumOrRange
                    value={step.count}
                    min={0}
                    max={64}
                    optional
                    placeholder="1"
                    onChange={(v) => setStep(i, { ...step, count: v === 1 ? undefined : v })}
                  />
                </td>
                <td className="row-actions" onClick={(e) => e.stopPropagation()}>
                  <button className="icon" title="move up" onClick={() => move(i, -1)} disabled={i === 0}>
                    ▲
                  </button>
                  <button className="icon" title="move down" onClick={() => move(i, 1)} disabled={i === steps.length - 1}>
                    ▼
                  </button>
                  <button className="icon" title="duplicate" onClick={() => duplicate(i)}>
                    ⧉
                  </button>
                  <button className="icon danger" title="delete" onClick={() => remove(i)}>
                    ✕
                  </button>
                </td>
              </tr>
            );
          })}
          {steps.length === 0 && (
            <tr>
              <td colSpan={7} className="empty">
                No steps yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="add-steps">
        <button onClick={() => add({ jump: 64 })}>+ Jump</button>
        <button onClick={() => add({ ramp: 127, ms: 500 })}>+ Ramp</button>
        <button onClick={() => add({ hold: 250 })}>+ Hold</button>
      </div>
    </div>
  );
}
