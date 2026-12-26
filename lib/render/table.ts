/** Parse a GitHub-style Markdown table. Returns null when the text is anything else. */
export function parseMarkdownTable(markdown: string): string[][] | null {
  const lines = markdown.trim().split('\n').map((line) => line.trim());
  if (lines.length < 2 || !lines[0].includes('|')) return null;
  if (!/^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(lines[1])) return null;
  const cells = (line: string) => line
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));
  const rows = [lines[0], ...lines.slice(2)];
  if (rows.some((line) => !line.includes('|'))) return null;
  const width = cells(lines[0]).length;
  return rows.map((line) => Array.from({ length: width }, (_, i) => cells(line)[i] ?? ''));
}
