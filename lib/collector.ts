// Caches raw X tweet/article "result" objects keyed by rest_id.
const byId = new Map<string, any>();

function looksLikeResult(o: any): boolean {
  return !!o && typeof o === 'object'
    && typeof o.rest_id === 'string' && /^\d+$/.test(o.rest_id)
    && (o.legacy != null || o.note_tweet != null || o.article != null
        || typeof o.__typename === 'string');
}

function walk(node: any, visit: (o: any) => void, seen = new Set<any>()): void {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (looksLikeResult(node)) visit(node);
  if (Array.isArray(node)) { for (const v of node) walk(v, visit, seen); return; }
  for (const k of Object.keys(node)) walk(node[k], visit, seen);
}

export function ingest(_url: string, body: string): void {
  let json: any;
  try { json = JSON.parse(body); } catch { return; }
  walk(json, (o) => byId.set(o.rest_id, o));
}

export function getTweetResult(id: string): any | undefined {
  return byId.get(id);
}

/** test-only */
export function _clear(): void { byId.clear(); }
