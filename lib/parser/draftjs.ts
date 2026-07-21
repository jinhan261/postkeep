import type { Block, Inline, MediaRef } from '../model';
import { toOriginalImageUrl } from '../images';

export interface RawBlock {
  key?: string; type?: string; text?: string; depth?: number;
  inlineStyleRanges?: { offset: number; length: number; style: string }[];
  entityRanges?: { offset: number; length: number; key: number | string }[];
  data?: any;
}
export interface RawEntity { type?: string; mutability?: string; data?: any }
export interface ContentState { blocks?: RawBlock[]; entityMap?: any }

/** Draft.js entityMap may be: array of {key,value}, array of bare entities, or a dict. */
export function normalizeEntityMap(entityMap: any): Map<string, RawEntity> {
  const map = new Map<string, RawEntity>();
  if (!entityMap) return map;
  if (Array.isArray(entityMap)) {
    let usedKeyValue = false;
    for (const e of entityMap) {
      if (e && typeof e === 'object' && 'key' in e && 'value' in e) {
        map.set(String(e.key), e.value); usedKeyValue = true;
      }
    }
    if (!usedKeyValue) entityMap.forEach((e: any, i: number) => map.set(String(i), e));
  } else if (typeof entityMap === 'object') {
    for (const k of Object.keys(entityMap)) map.set(String(k), entityMap[k]);
  }
  return map;
}

const STYLE_FLAG: Record<string, keyof Inline> = {
  bold: 'bold', italic: 'italic', strikethrough: 'strike', strike: 'strike',
  underline: 'underline', code: 'code',
};

const sig = (o: Inline) =>
  `${o.bold}|${o.italic}|${o.strike}|${o.underline}|${o.code}|${o.link ?? ''}`;

/** Build inline runs from text + (X-capitalized) style ranges + LINK entity ranges, by UTF-16 offset. */
export function buildRuns(block: RawBlock, entities: Map<string, RawEntity>): Inline[] {
  const text = block.text ?? '';
  if (!text) return [];
  const styles = block.inlineStyleRanges ?? [];
  const ranges = block.entityRanges ?? [];
  const runs: Inline[] = [];
  let cur: Inline | null = null;
  for (let i = 0; i < text.length; i++) {
    const f: Inline = { content: '' };
    for (const r of styles) {
      if (i >= r.offset && i < r.offset + r.length) {
        const key = STYLE_FLAG[(r.style ?? '').toLowerCase()];
        if (key) (f as any)[key] = true;
      }
    }
    for (const r of ranges) {
      if (i >= r.offset && i < r.offset + r.length) {
        const ent = entities.get(String(r.key));
        const url = ent?.data?.url ?? ent?.data?.expanded_url;
        if (ent && /LINK/i.test(ent.type ?? '') && url) f.link = url;
      }
    }
    if (!cur || sig(cur) !== sig(f)) { cur = { ...f, content: text[i] }; runs.push(cur); }
    else cur.content += text[i];
  }
  return runs;
}

function resolveAtomicImage(block: RawBlock, entities: Map<string, RawEntity>, mediaEntities: any[]): MediaRef | null {
  const ent = entities.get(String(block.entityRanges?.[0]?.key));
  if (!ent) return null;
  const item = ent.data?.mediaItems?.[0] ?? {};
  const mediaId = String(item.mediaId ?? item.media_id ?? ent.data?.mediaId ?? ent.data?.media_id ?? '');
  if (mediaId) {
    const me = (mediaEntities ?? []).find((m: any) => String(m.media_id ?? m.mediaId) === mediaId);
    const info = me?.media_info;
    if (info?.original_img_url) {
      return { remoteUrl: toOriginalImageUrl(info.original_img_url), width: info.original_img_width, height: info.original_img_height };
    }
  }
  const direct = ent.data?.original_img_url ?? ent.data?.url;
  return direct ? { remoteUrl: toOriginalImageUrl(direct) } : null;
}

function resolveAtomicCode(ent: RawEntity | undefined): Extract<Block, { type: 'code' }> | null {
  if (!ent || !/MARKDOWN/i.test(ent.type ?? '') || typeof ent.data?.markdown !== 'string') return null;
  const markdown = ent.data.markdown.replace(/\r\n?/g, '\n').trim();
  const fenced = markdown.match(/^(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n\1$/);
  return fenced ? { type: 'code', text: fenced[2] } : null;
}

/** Convert a Draft.js content_state into the semantic Block[] model. */
export function contentStateToBlocks(content: ContentState, mediaEntities: any[] = []): Block[] {
  const entities = normalizeEntityMap(content?.entityMap);
  const out: Block[] = [];
  for (const b of content?.blocks ?? []) {
    const type = b.type ?? 'unstyled';
    const depth = Math.min(Math.max(b.depth ?? 0, 0), 1) as 0 | 1;
    switch (type) {
      case 'header-one': out.push({ type: 'heading', level: 1, runs: buildRuns(b, entities) }); break;
      case 'header-two': out.push({ type: 'heading', level: 2, runs: buildRuns(b, entities) }); break;
      case 'header-three':
      case 'header-four': case 'header-five': case 'header-six':
        out.push({ type: 'heading', level: 3, runs: buildRuns(b, entities) }); break;
      case 'unordered-list-item': out.push({ type: 'list_item', ordered: false, depth, runs: buildRuns(b, entities) }); break;
      case 'ordered-list-item': out.push({ type: 'list_item', ordered: true, depth, runs: buildRuns(b, entities) }); break;
      case 'blockquote': out.push({ type: 'quote', runs: buildRuns(b, entities) }); break;
      case 'code-block': {
        const text = b.text ?? '';
        const previous = out[out.length - 1];
        if (previous?.type === 'code') previous.text += `\n${text}`;
        else out.push({ type: 'code', text });
        break;
      }
      case 'atomic': {
        const ent = entities.get(String(b.entityRanges?.[0]?.key));
        if (ent && /DIVIDER/i.test(ent.type ?? '')) { out.push({ type: 'divider' }); break; }
        const code = resolveAtomicCode(ent);
        if (code) { out.push(code); break; }
        const media = resolveAtomicImage(b, entities, mediaEntities);
        if (media) out.push({ type: 'image', media });
        break;
      }
      default: {
        const runs = buildRuns(b, entities);
        if (runs.length) out.push({ type: 'paragraph', runs });
      }
    }
  }
  return out;
}
