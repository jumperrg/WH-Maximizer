import { Config, Point } from './types';

/** pretty JSON in the style of data/config.json: one point per line */
export function formatConfig(config: Config): string {
  const lines: string[] = ['{'];
  const sections: string[] = [];
  if (config.midi) sections.push(`  "midi": ${indent(JSON.stringify(config.midi, null, 2), 2)}`);
  if (config.tempo) sections.push(`  "tempo": ${indent(JSON.stringify(config.tempo, null, 2), 2)}`);
  if (config.buttons) sections.push(`  "buttons": ${indent(JSON.stringify(config.buttons, null, 2), 2)}`);
  const seqs = Object.entries(config.sequences).map(([name, seq]) => {
    const pointList = (points: Point[], pad: string) =>
      `[${points.length ? `\n${points.map((p) => `${pad}  [${p.join(', ')}]`).join(',\n')}\n${pad}` : ''}]`;
    if (Array.isArray(seq)) return `    ${JSON.stringify(name)}: ${pointList(seq, '    ')}`;
    const division = seq.division !== undefined ? `\n      "division": ${seq.division},` : '';
    return `    ${JSON.stringify(name)}: {${division}\n      "points": ${pointList(seq.points ?? [], '      ')}\n    }`;
  });
  sections.push(`  "sequences": {${seqs.length ? `\n${seqs.join(',\n')}\n  ` : ''}}`);
  lines.push(sections.join(',\n'), '}');
  return lines.join('\n') + '\n';
}

const indent = (s: string, n: number) => s.replace(/\n/g, '\n' + ' '.repeat(n));
