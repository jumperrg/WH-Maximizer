import { useEffect, useRef, useState } from 'react';
import { isRange, Keyframe } from '../sequence';
import { Step, VALUE_MAX } from '../types';
import { normalizeStep } from '../steps';

const COLORS = {
  bg: '#0c0c0c',
  gridMinor: '#1b1b1b',
  gridMajor: '#2d2d2d',
  label: '#8a8a8a',
  curve: '#e8242c',
  glow: 'rgba(232, 36, 44, 0.55)',
  handle: '#b3141a',
  handleLocked: '#5a5a5a',
  selected: '#ffffff',
  range: 'rgba(255, 255, 255, 0.10)',
  rangeEdge: '#7a7a7a',
  playhead: 'rgba(255, 255, 255, 0.85)',
  semiBand: 'rgba(255, 255, 255, 0.03)',
  semiEdge: 'rgba(255, 255, 255, 0.07)', // peak of the soft semitone boundary
  fifthEdge: 'rgba(255, 255, 255, 0.11)',
  octaveEdge: 'rgba(255, 255, 255, 0.24)',
  octaveLine: '#555555',
  octaveLabel: '#f4f4f4',
};
const HEIGHT = 340;
const PAD = { left: 44, right: 16, rightSemitones: 40, top: 22, bottom: 30 };
const SEMI_FUZZ = 1.5; // half width of a semitone boundary in CC values (127 / 12 does not fall on whole CC values)
const HIT_RADIUS = 9;
const TIME_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 60000];

interface Props {
  steps: Step[];
  keyframes: Keyframe[] | null;
  error: string | null;
  windowMs: number;
  /** 0 = plain CC grid, 12 / 24 = the 0..127 range split into that many semitones */
  semitones: number;
  playheadMs: number | null;
  playValue: number | null;
  selected: number | null;
  onSelect: (step: number | null) => void;
  onChangeStep: (index: number, step: Step) => void;
  onAppend: (step: Step) => void;
  onDelete: (index: number) => void;
}

interface Drag {
  kf: Keyframe;
  prevT: number; // time of the keyframe before the dragged one
}

export function Envelope(props: Props) {
  const { steps, keyframes, error, windowMs, semitones, playheadMs, playValue, selected } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<{ t: number; v: number; onHandle: boolean } | null>(null);

  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.floor(entry.contentRect.width))));
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  const padRight = semitones ? PAD.rightSemitones : PAD.right;
  const plotW = width - PAD.left - padRight;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const xOf = (t: number) => PAD.left + (t / windowMs) * plotW;
  const yOf = (v: number) => PAD.top + plotH - (v / VALUE_MAX) * plotH;
  const tOf = (x: number) => ((x - PAD.left) / plotW) * windowMs;
  const vOf = (y: number) => ((PAD.top + plotH - y) / plotH) * VALUE_MAX;

  // ---------- drawing ----------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = HEIGHT * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, HEIGHT);
    ctx.font = '11px "Share Tech Mono", monospace';

    // value grid
    const right = width - padRight;
    ctx.textBaseline = 'middle';
    if (semitones) {
      // a band per semitone (every other one shaded), lines at fifths / octaves, semitone labels on the right
      const vOfSemi = (k: number) => (k * VALUE_MAX) / semitones;
      ctx.fillStyle = COLORS.semiBand;
      for (let k = 0; k < semitones; k += 2) ctx.fillRect(PAD.left, yOf(vOfSemi(k + 1)), plotW, yOf(vOfSemi(k)) - yOf(vOfSemi(k + 1)));
      ctx.textAlign = 'left';
      for (let k = 0; k <= semitones; k++) {
        const y = yOf(vOfSemi(k));
        const octave = k % 12 === 0;
        // soft boundary: transparent -> peak -> transparent across +-SEMI_FUZZ CC
        const y0 = yOf(vOfSemi(k) + SEMI_FUZZ), y1 = yOf(vOfSemi(k) - SEMI_FUZZ);
        const fuzz = ctx.createLinearGradient(0, y0, 0, y1);
        const peak = octave ? COLORS.octaveEdge : k % 12 === 7 ? COLORS.fifthEdge : COLORS.semiEdge;
        fuzz.addColorStop(0, 'rgba(255, 255, 255, 0)');
        fuzz.addColorStop(0.5, peak);
        fuzz.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = fuzz;
        ctx.fillRect(PAD.left, y0, plotW, y1 - y0);
        line(ctx, right, y, right + (octave ? 8 : 4), y, octave ? COLORS.octaveLine : COLORS.gridMajor);
        if (semitones <= 12 || k % 2 === 0 || octave) {
          ctx.fillStyle = octave ? COLORS.octaveLabel : COLORS.label;
          ctx.fillText(k === 0 ? '0' : `+${k}`, right + 10, y);
        }
      }
      ctx.fillStyle = COLORS.label;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('semitones', width - 4, 2);
      ctx.textBaseline = 'middle';
      for (const v of [0, 32, 64, 96, 127]) ctx.fillText(String(v), PAD.left - 8, yOf(v));
    } else {
      ctx.textAlign = 'right';
      for (let v = 0; v <= VALUE_MAX; v += 16) line(ctx, PAD.left, yOf(v), right, yOf(v), COLORS.gridMinor);
      for (const v of [0, 32, 64, 96, 127]) {
        line(ctx, PAD.left, yOf(v), right, yOf(v), COLORS.gridMajor);
        ctx.fillStyle = COLORS.label;
        ctx.fillText(String(v), PAD.left - 8, yOf(v));
      }
    }

    // time grid
    const tStep = TIME_STEPS.find((s) => windowMs / s <= Math.max(4, plotW / 70)) ?? 60000;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let t = 0; t <= windowMs + 1e-6; t += tStep) {
      line(ctx, xOf(t), PAD.top, xOf(t), PAD.top + plotH, t === 0 ? COLORS.gridMajor : COLORS.gridMinor);
      ctx.fillStyle = COLORS.label;
      ctx.fillText(formatMs(t), xOf(t), PAD.top + plotH + 8);
    }
    ctx.textAlign = 'left';
    ctx.fillText('CC', 6, 2);
    ctx.textAlign = 'right';
    ctx.fillText('ms', width - 4, HEIGHT - 14);

    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD.left, PAD.top - 6, plotW + 6, plotH + 12);
    ctx.clip();

    if (!keyframes) {
      ctx.restore();
      ctx.fillStyle = COLORS.curve;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '14px Barlow, sans-serif';
      ctx.fillText(error ?? 'invalid sequence', PAD.left + plotW / 2, PAD.top + plotH / 2);
      return;
    }

    // random ranges
    for (const kf of keyframes) {
      if (!kf.range) continue;
      const x = xOf(kf.t), y0 = yOf(kf.range[1]), y1 = yOf(kf.range[0]);
      ctx.fillStyle = COLORS.range;
      ctx.fillRect(x - 4, y0, 8, y1 - y0);
      line(ctx, x - 6, y0, x + 6, y0, COLORS.rangeEdge);
      line(ctx, x - 6, y1, x + 6, y1, COLORS.rangeEdge);
    }

    // curve
    const pts: [number, number][] = [[xOf(0), yOf(keyframes[0].value)]];
    for (let i = 1; i < keyframes.length; i++) {
      const a = keyframes[i - 1], b = keyframes[i];
      if (!b.ramp) pts.push([xOf(b.t), yOf(a.value)]);
      pts.push([xOf(b.t), yOf(b.value)]);
    }
    const last = keyframes[keyframes.length - 1];

    const grad = ctx.createLinearGradient(0, PAD.top, 0, PAD.top + plotH);
    grad.addColorStop(0, 'rgba(232, 36, 44, 0.38)');
    grad.addColorStop(1, 'rgba(232, 36, 44, 0.03)');
    ctx.beginPath();
    ctx.moveTo(pts[0][0], yOf(0));
    pts.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.lineTo(pts[pts.length - 1][0], yOf(0));
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = COLORS.curve;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.shadowColor = COLORS.glow;
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // after the end the value stays
    ctx.setLineDash([4, 5]);
    line(ctx, xOf(last.t), yOf(last.value), width, yOf(last.value), COLORS.rangeEdge);
    ctx.setLineDash([]);

    // handles
    for (const kf of keyframes) {
      if (kf.role === 'start') continue;
      const locked = !canDrag(kf, steps[kf.step]);
      const isSel = kf.step === selected;
      ctx.beginPath();
      ctx.arc(xOf(kf.t), yOf(kf.value), isSel ? 6 : 5, 0, Math.PI * 2);
      ctx.fillStyle = isSel ? COLORS.selected : locked ? COLORS.handleLocked : COLORS.handle;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isSel ? COLORS.curve : '#e6e6e6';
      ctx.stroke();
    }

    // playhead
    if (playheadMs !== null) {
      const x = xOf(playheadMs);
      line(ctx, x, PAD.top, x, PAD.top + plotH, COLORS.playhead);
      if (playValue !== null) {
        ctx.beginPath();
        ctx.arc(x, yOf(playValue), 4, 0, Math.PI * 2);
        ctx.fillStyle = COLORS.selected;
        ctx.fill();
      }
    }
    ctx.restore();
  });

  // ---------- interaction ----------
  const pos = (e: React.PointerEvent | React.MouseEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const hitHandle = (x: number, y: number) => {
    if (!keyframes) return null;
    for (let i = keyframes.length - 1; i > 0; i--) {
      const kf = keyframes[i];
      if (Math.hypot(xOf(kf.t) - x, yOf(kf.value) - y) <= HIT_RADIUS) return i;
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const { x, y } = pos(e);
    const i = hitHandle(x, y);
    if (i === null || !keyframes) {
      props.onSelect(null);
      return;
    }
    const kf = keyframes[i];
    props.onSelect(kf.step);
    if (canDrag(kf, steps[kf.step])) {
      setDrag({ kf, prevT: keyframes[i - 1].t });
      canvasRef.current!.setPointerCapture(e.pointerId);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const { x, y } = pos(e);
    const t = Math.max(0, Math.round(tOf(x)));
    const v = Math.min(VALUE_MAX, Math.max(0, Math.round(vOf(y))));
    setHover({ t, v, onHandle: hitHandle(x, y) !== null });
    if (!drag) return;

    const s: Step = { ...steps[drag.kf.step] };
    const duration = Math.max(0, t - drag.prevT);
    if (drag.kf.role === 'jump') {
      if (!isRange(s.jump)) s.jump = v;
    } else if (drag.kf.role === 'ramp') {
      if (!isRange(s.ramp)) s.ramp = v;
      s.ms = duration;
      delete s.rate;
    } else if (drag.kf.role === 'hold') {
      if (!isRange(s.hold)) s.hold = duration;
      if (s.jump !== undefined && !isRange(s.jump)) s.jump = v;
      else if (s.ramp !== undefined && !isRange(s.ramp)) s.ramp = v;
    }
    props.onChangeStep(drag.kf.step, normalizeStep(s));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (drag) canvasRef.current!.releasePointerCapture(e.pointerId);
    setDrag(null);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (!keyframes) return;
    const { x, y } = pos(e);
    if (hitHandle(x, y) !== null) return;
    const end = keyframes[keyframes.length - 1].t;
    const t = Math.round(tOf(x));
    const v = Math.min(VALUE_MAX, Math.max(0, Math.round(vOf(y))));
    if (t >= end) props.onAppend({ ramp: v, ms: t - end });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected !== null) {
      e.preventDefault();
      props.onDelete(selected);
    }
  };

  return (
    <div className="envelope" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        tabIndex={0}
        style={{ width: '100%', height: HEIGHT, cursor: drag ? 'grabbing' : hover?.onHandle ? 'grab' : 'crosshair' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
      />
      <div className="envelope-readout">
        {hover ? (
          <>
            <span>{hover.t} ms</span>
            <span>CC {hover.v}</span>
            {semitones > 0 && <span>+{((hover.v * semitones) / VALUE_MAX).toFixed(1)} st</span>}
          </>
        ) : (
          <span className="hint">drag a handle · double-click after the end to add a ramp · Del removes the selected step</span>
        )}
      </div>
    </div>
  );
}

/** a handle can be dragged when at least one of its axes is a fixed number */
function canDrag(kf: Keyframe, step: Step | undefined) {
  if (!step) return false;
  if (kf.role === 'jump') return !isRange(step.jump);
  if (kf.role === 'ramp') return true; // time is always editable
  if (kf.role === 'hold') return !isRange(step.hold) || (step.jump ?? step.ramp) !== undefined;
  return false;
}

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string) {
  ctx.beginPath();
  ctx.moveTo(Math.round(x0) + 0.5, Math.round(y0) + 0.5);
  ctx.lineTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function formatMs(t: number) {
  return t >= 1000 && t % 1000 === 0 ? `${t / 1000}s` : String(Math.round(t));
}
