import { useEffect, useRef, useState } from 'react';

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
  /** units per pixel when dragging the input left / right (Shift = 10x finer); default: the range over ~200 px, else 1 */
  dragScale?: number;
}

const DRAG_THRESHOLD_PX = 3;

const DRAG_RANGE_PX = 200;

/** number input that lets you type freely and only reports valid numbers; drag it left / right like a knob */
export function NumberInput(props: NumberInputProps) {
  const { value, onChange, min, max, integer = true, allowEmpty, placeholder, title, className } = props;
  const dragScale =
    props.dragScale ?? (min !== undefined && max !== undefined ? Math.max((max - min) / DRAG_RANGE_PX, 0.05) : 1);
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
    if (e.button !== 0 || focused.current) return;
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
    const n = clamp(d.start + dx * dragScale * (e.shiftKey ? 0.1 : 1));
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
      className={'num scrub ' + (className ?? '')}
      value={text}
      min={min}
      max={max}
      placeholder={placeholder}
      title={title ?? 'drag left / right to change (Shift = fine), click to type'}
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
