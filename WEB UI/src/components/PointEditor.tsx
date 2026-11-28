import { Point, VALUE_MAX } from '../types';
import { NumberInput } from './inputs';

interface Props {
  points: Point[];
  selected: number | null;
  onSelect: (index: number | null) => void;
  onChange: (points: Point[]) => void;
}

const NEW_POINT_MS = 500;

/** the points as a table; a point's time stays between its neighbours' times */
export function PointEditor({ points, selected, onSelect, onChange }: Props) {
  const setPoint = (i: number, p: Point) => onChange(points.map((x, j) => (j === i ? p : x)));
  const remove = (i: number) => {
    onChange(points.filter((_, j) => j !== i));
    onSelect(null);
  };
  const duplicate = (i: number) => {
    onChange([...points.slice(0, i + 1), [...points[i]], ...points.slice(i + 1)]);
    onSelect(i + 1);
  };
  const add = () => {
    const last = points[points.length - 1];
    onChange([...points, last ? [last[0] + NEW_POINT_MS, last[1]] : [0, 0]]);
    onSelect(points.length);
  };

  return (
    <div className="points">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th title="ms since the start · the same time as the previous point = a jump">Time</th>
            <th title="0–127, straight line from the previous point">Value</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {points.map(([t, v], i) => (
            <tr key={i} className={i === selected ? 'selected' : ''} onClick={() => onSelect(i)}>
              <td className="idx">{i + 1}</td>
              <td>
                <div className="with-unit">
                  <NumberInput
                    value={t}
                    min={i > 0 ? points[i - 1][0] : 0}
                    max={i < points.length - 1 ? points[i + 1][0] : undefined}
                    dragScale={5}
                    onChange={(n) => setPoint(i, [n ?? 0, v])}
                  />
                  <span className="unit">ms</span>
                </div>
              </td>
              <td>
                <NumberInput value={v} min={0} max={VALUE_MAX} onChange={(n) => setPoint(i, [t, n ?? 0])} />
              </td>
              <td className="row-actions" onClick={(e) => e.stopPropagation()}>
                <button className="icon" title="duplicate" onClick={() => duplicate(i)}>
                  ⧉
                </button>
                <button className="icon danger" title="delete" onClick={() => remove(i)}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
          {points.length === 0 && (
            <tr>
              <td colSpan={4} className="empty">
                No points yet. Double-click the graph to add one.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="add-points">
        <button onClick={add}>+ Point</button>
      </div>
    </div>
  );
}
