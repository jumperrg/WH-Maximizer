import { useEffect, useRef, useState } from 'react';
import { Keyframe } from '../sequence';
import { Point, VALUE_MAX } from '../types';

const COLORS = {
  bg: '#0c0c10',
  gridMinor: '#18181f',
  gridMajor: '#2a2a34',
  beatLine: '#3a3a4c', // beat grid of a sequence with a division
  stepLine: '#202029',
  label: '#7c7c88',
  curve: '#ec2a34',
  glow: 'rgba(232, 36, 44, 0.55)',
  handle: '#b3141a',
  selected: '#ffffff',
  tail: '#7a7a7a',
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
  points: Point[];
  keyframes: Keyframe[] | null;
  error: string | null;
  windowMs: number;
  /** 0 = plain CC grid, 12 / 24 = the 0..127 range split into that many semitones */
  semitones: number;
  /** beat grid: ms of one step (0 = none) and steps per beat; points snap to the steps */
  stepMs: number;
  division: number;
  playheadMs: number | null;
  playValue: number | null;
  selected: number | null;
  onSelect: (point: number | null) => void;
  onChangePoint: (index: number, point: Point) => void;
  /** adds a point at this index (points.length = at the end) */
  onInsert: (index: number, point: Point) => void;
  onDelete: (index: number) => void;
}

export function Envelope(props: Props) {
  const { points, keyframes, error, windowMs, semitones, stepMs, division, playheadMs, playValue, selected } = props;
  /** to the nearest step of the beat grid (whole ms), or whole ms without a grid */
  const snap = (t: number) => (stepMs ? Math.round(Math.round(t / stepMs) * stepMs) : Math.round(t));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [drag, setDrag] = useState<number | null>(null); // index of the dragged point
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
    ctx.font = '11px "JetBrains Mono", monospace';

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

    // beat grid: a line per step (when they are not too dense), stronger per beat
    if (stepMs) {
      const stepPx = (stepMs / windowMs) * plotW;
      for (let k = 0; k * stepMs <= windowMs + 1e-6; k++) {
        const beat = k % division === 0;
        if (beat || stepPx >= 6) line(ctx, xOf(k * stepMs), PAD.top, xOf(k * stepMs), PAD.top + plotH, beat ? COLORS.beatLine : COLORS.stepLine);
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
      ctx.font = '14px Inter, sans-serif';
      ctx.fillText(error ?? 'invalid sequence', PAD.left + plotW / 2, PAD.top + plotH / 2);
      return;
    }

    // curve
    const pts = keyframes.map((kf): [number, number] => [xOf(kf.t), yOf(kf.value)]);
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
    line(ctx, xOf(last.t), yOf(last.value), width, yOf(last.value), COLORS.tail);
    ctx.setLineDash([]);

    // handles
    for (const kf of keyframes) {
      if (kf.point < 0) continue; // the start and the return to 0 are not points
      const isSel = kf.point === selected;
      ctx.beginPath();
      ctx.arc(xOf(kf.t), yOf(kf.value), isSel ? 6 : 5, 0, Math.PI * 2);
      ctx.fillStyle = isSel ? COLORS.selected : COLORS.handle;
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
      if (kf.point < 0) continue; // the start and the return to 0 are not points
      if (Math.hypot(xOf(kf.t) - x, yOf(kf.value) - y) <= HIT_RADIUS) return i;
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return; // right click: onContextMenu
    const { x, y } = pos(e);
    const i = hitHandle(x, y);
    if (i === null || !keyframes) {
      props.onSelect(null);
      return;
    }
    const point = keyframes[i].point;
    props.onSelect(point);
    setDrag(point);
    canvasRef.current!.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const { x, y } = pos(e);
    const t = Math.max(0, snap(tOf(x)));
    const v = Math.min(VALUE_MAX, Math.max(0, Math.round(vOf(y))));
    setHover({ t, v, onHandle: hitHandle(x, y) !== null });
    if (drag === null) return;
    // the point stays between its neighbours in time
    const lo = drag > 0 ? points[drag - 1][0] : 0;
    const hi = drag < points.length - 1 ? points[drag + 1][0] : Infinity;
    props.onChangePoint(drag, [Math.min(hi, Math.max(lo, t)), v]);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (drag !== null) canvasRef.current!.releasePointerCapture(e.pointerId);
    setDrag(null);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const { x, y } = pos(e);
    if (hitHandle(x, y) !== null) return;
    const t = Math.max(0, snap(tOf(x)));
    const v = Math.min(VALUE_MAX, Math.max(0, Math.round(vOf(y))));
    // between points: inserted there, keeping the times in order; after the last one: appended
    const index = points.findIndex(([pt]) => pt > t);
    props.onInsert(index < 0 ? points.length : index, [t, v]);
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault(); // no browser menu on the graph
    const { x, y } = pos(e);
    const i = hitHandle(x, y);
    if (i !== null && keyframes) props.onDelete(keyframes[i].point);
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
        style={{ width: '100%', height: HEIGHT, cursor: drag !== null ? 'grabbing' : hover?.onHandle ? 'grab' : 'crosshair' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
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
          <span className="hint">drag a point · double-click to add a point · right-click or Del removes a point</span>
        )}
      </div>
    </div>
  );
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
