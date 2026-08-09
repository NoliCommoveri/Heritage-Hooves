// Printing. Plain text, fixed-width columns, no colour codes - the output of this lab gets pasted
// into a document or read over somebody's shoulder as often as it is read in a terminal.

export function pad(value: string | number, width: number, align: 'left' | 'right' = 'left'): string {
  const text = String(value);
  if (text.length >= width) return text;
  const spaces = ' '.repeat(width - text.length);
  return align === 'left' ? text + spaces : spaces + text;
}

export function num(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '-';
  return value.toFixed(decimals);
}

export function pct(fraction: number, decimals = 1): string {
  return `${(fraction * 100).toFixed(decimals)}%`;
}

export interface Column {
  header: string;
  width: number;
  align?: 'left' | 'right';
}

export function table(columns: Column[], rows: (string | number)[][]): string {
  const lines: string[] = [];
  lines.push(columns.map((c) => pad(c.header, c.width, c.align)).join('  '));
  lines.push(columns.map((c) => pad('-'.repeat(Math.min(c.width, c.header.length)), c.width)).join('  '));
  for (const row of rows) {
    lines.push(row.map((cell, i) => pad(cell, columns[i].width, columns[i].align)).join('  '));
  }
  return lines.join('\n');
}

export function heading(text: string): string {
  return `\n${text}\n${'='.repeat(text.length)}`;
}

export function subheading(text: string): string {
  return `\n${text}\n${'-'.repeat(text.length)}`;
}

/** A one-line histogram of a 0-100ish value, for a distribution summary. */
export function bar(fraction: number, width = 20): string {
  const filled = Math.max(0, Math.min(width, Math.round(fraction * width)));
  return '#'.repeat(filled) + '.'.repeat(width - filled);
}

export interface Stats {
  n: number;
  mean: number;
  sd: number;
  min: number;
  p10: number;
  median: number;
  p90: number;
  max: number;
}

export function stats(values: number[]): Stats {
  if (values.length === 0) return { n: 0, mean: NaN, sd: NaN, min: NaN, p10: NaN, median: NaN, p90: NaN, max: NaN };
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
  return { n: values.length, mean, sd: Math.sqrt(variance), min: sorted[0], p10: at(0.1), median: at(0.5), p90: at(0.9), max: sorted[sorted.length - 1] };
}
