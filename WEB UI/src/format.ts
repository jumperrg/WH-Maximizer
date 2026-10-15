import { Config } from './types';

/** pretty JSON in the style of data/config.json: one step per line */
export function formatConfig(config: Config): string {
  const lines: string[] = ['{'];
  const sections: string[] = [];
  if (config.midi) sections.push(`  "midi": ${indent(JSON.stringify(config.midi, null, 2), 2)}`);
  if (config.buttons) sections.push(`  "buttons": ${indent(JSON.stringify(config.buttons, null, 2), 2)}`);
  const seqs = Object.entries(config.sequences).map(([name, steps]) => {
    const body = steps.map((s) => `      ${stepToString(s)}`).join(',\n');
    return `    ${JSON.stringify(name)}: [${steps.length ? `\n${body}\n    ` : ''}]`;
  });
  sections.push(`  "sequences": {${seqs.length ? `\n${seqs.join(',\n')}\n  ` : ''}}`);
  lines.push(sections.join(',\n'), '}');
  return lines.join('\n') + '\n';
}

function stepToString(step: object): string {
  const parts = Object.entries(step).map(([k, v]) => `"${k}": ${Array.isArray(v) ? `[${v.join(', ')}]` : JSON.stringify(v)}`);
  return `{ ${parts.join(', ')} }`;
}

const indent = (s: string, n: number) => s.replace(/\n/g, '\n' + ' '.repeat(n));
