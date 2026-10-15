import { useEffect, useRef, useState } from 'react';
import { isRange } from '../sequence';
import { Num } from '../types';

interface NumberInputProps {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  allowEmpty?: boolean;
  placeholder?: string;
  title?: string;
  className?: string;
  /** units per pixel when dragging the input left / right (Shift = 10x finer); off when not set */
  dragScale?: number;
}

const DRAG_THRESHOLD_PX = 3;

/** number input that lets you type freely and only reports valid numbers; with dragScale it can be dragged like a knob */
export function NumberInput(props: NumberInputProps) {
  const { value, onChange, min, max, integer = true, allowEmpty, placeholder, title, className, dragScale } = props;
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const focused = useRef(false);
  const drag = useRef<{ x: number; start: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (!focused.current) setText(value === undefined ? '' : String(value));
  }, [value]);

  const clamp = (n: number) => {
    if (integer) n = Math.round(n);
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    return n;
  };

  // press + drag left / right changes the value; a click without moving focuses the input for typing
  const onPointerDown = (e: React.PointerEvent<HTMLInputElement>) => {
    if (!dragScale || e.button !== 0 || focused.current) return;
    e.preventDefault(); // no focus / text selection yet
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, start: value ?? min ?? 0, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLInputElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < DRAG_THRESHOLD_PX) return;
    if (!d.moved) {
      d.moved = true;
      document.body.classList.add('scrubbing');
    }
    const n = clamp(d.start + dx * dragScale! * (e.shiftKey ? 0.1 : 1));
    setText(String(n));
    if (n !== value) onChange(n);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLInputElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
    document.body.classList.remove('scrubbing');
    if (!d.moved) {
      e.currentTarget.focus();
      e.currentTarget.select();
    }
  };

  return (
    <input
      type="number"
      className={'num ' + (dragScale ? 'scrub ' : '') + (className ?? '')}
      value={text}
      min={min}
      max={max}
      placeholder={placeholder}
      title={title ?? (dragScale ? 'drag left / right to change (Shift = fine), click to type' : undefined)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        setText(value === undefined ? '' : String(value));
      }}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        if (t === '') {
          if (allowEmpty) onChange(undefined);
          return;
        }
        const n = Number(t);
        if (Number.isFinite(n)) onChange(clamp(n));
      }}
    />
  );
}

interface NumOrRangeProps {
  value: Num | undefined;
  onChange: (value: Num | undefined) => void;
  min: number;
  max?: number;
  optional?: boolean;
  placeholder?: string;
  unit?: string;
  dragScale?: number;
}

/** a number, or (dice toggled) a random [min, max] range */
export function NumOrRange({ value, onChange, min, max, optional, placeholder, unit, dragScale }: NumOrRangeProps) {
  const random = isRange(value);
  const toggle = () => {
    if (random) onChange(value[0]);
    else {
      const n = typeof value === 'number' ? value : min;
      onChange([n, Math.min(max ?? n + 100, n + (max !== undefined ? Math.round((max - min) / 4) : 100))]);
    }
  };
  return (
    <div className="num-or-range">
      {random ? (
        <>
          <NumberInput value={value[0]} min={min} max={max} onChange={(v) => onChange([v ?? min, value[1]])} dragScale={dragScale} />
          <span className="dash">–</span>
          <NumberInput value={value[1]} min={min} max={max} onChange={(v) => onChange([value[0], v ?? min])} dragScale={dragScale} />
        </>
      ) : (
        <NumberInput
          value={value as number | undefined}
          min={min}
          max={max}
          allowEmpty={optional}
          placeholder={placeholder}
          dragScale={dragScale}
          onChange={(v) => onChange(v)}
        />
      )}
      {unit && <span className="unit">{unit}</span>}
      <button className={'dice' + (random ? ' on' : '')} title={random ? 'fixed value' : 'random range [min, max]'} onClick={toggle}>
        <DiceIcon />
      </button>
    </div>
  );
}

export function DiceIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <rect x="1" y="1" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      {[
        [4.3, 4.3],
        [9.7, 4.3],
        [7, 7],
        [4.3, 9.7],
        [9.7, 9.7],
      ].map(([cx, cy]) => (
        <circle key={`${cx}${cy}`} cx={cx} cy={cy} r="1.1" fill="currentColor" />
      ))}
    </svg>
  );
}
