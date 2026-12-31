// Exports show dates in the reader's own time zone, and the same way everywhere: in the file
// name, the text and the YAML properties. Mixing UTC and local time gave one post two dates.
const pad = (n: number) => String(n).padStart(2, '0');

function offsetLabel(date: Date): string {
  const minutes = -date.getTimezoneOffset();
  if (!minutes) return 'UTC';
  const size = Math.abs(minutes);
  return `UTC${minutes > 0 ? '+' : '-'}${Math.floor(size / 60)}${size % 60 ? `:${pad(size % 60)}` : ''}`;
}

/** `2026-01-03` */
export function localDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `2026-01-03 07:30 (UTC+8)`: the offset keeps the moment unambiguous once the file is shared. */
export function localDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${localDate(iso)} ${pad(date.getHours())}:${pad(date.getMinutes())} (${offsetLabel(date)})`;
}
