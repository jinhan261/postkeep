import { plainText, type Block, type Document, type Inline, type MediaRef } from '../model';
import { toOriginalImageUrl, posterForVideoThumb, gifMp4FromThumb } from '../images';
import { articleOf, unwrapResult, findResult, parseAuthor, parseStats, mp4Urls, num, createdAtFrom, statusUrl } from './shared';
import { buildPostRuns, decodeEntities, splitParagraphs, type UrlEntity } from './richtext';

/** Playable .mp4 files for an animated_gif/video, best first, from video_info variants (or derived). */
function videoFiles(m: any): string[] {
  if (m.type !== 'animated_gif' && m.type !== 'video') return [];
  const files = mp4Urls(m.video_info?.variants);
  const derived = gifMp4FromThumb(m.media_url_https);
  return files.length || !derived ? files : [derived];
}

const mediaEntities = (legacy: any): any[] => legacy?.extended_entities?.media ?? legacy?.entities?.media ?? [];

function parseMedia(legacy: any): MediaRef[] {
  return mediaEntities(legacy).filter((m: any) => m.media_url_https).map((m: any): MediaRef => {
    const url = m.type === 'photo'
      ? toOriginalImageUrl(m.media_url_https)
      : posterForVideoThumb(m.media_url_https);
    const videos = videoFiles(m);
    return {
      remoteUrl: url,
      videoUrl: videos[0],
      ...(videos.length > 1 ? { videoVariants: videos } : {}),
      width: m.original_info?.width,
      height: m.original_info?.height,
      alt: m.ext_alt_text ?? undefined,
    };
  });
}

interface ParsedCard { block: Block; shortUrl?: string }

/** Link previews and polls arrive as a "card" with loosely typed key/value bindings. */
function parseCard(r: any, urls: UrlEntity[]): ParsedCard | null {
  const card = r.card?.legacy ?? r.card;
  if (!card) return null;
  const values: Record<string, any> = Array.isArray(card.binding_values)
    ? Object.fromEntries(card.binding_values.map((b: any) => [b.key, b.value]))
    : card.binding_values ?? {};
  const read = (key: string): string | undefined => {
    const value = values[key]?.string_value;
    return typeof value === 'string' && value ? decodeEntities(value) : undefined;
  };

  if (/poll\dchoice/.test(card.name ?? '')) {
    const choices = [1, 2, 3, 4]
      .map((n) => ({ label: read(`choice${n}_label`), count: num(read(`choice${n}_count`)) }))
      .filter((choice): choice is { label: string; count: number | undefined } => !!choice.label);
    return choices.length ? { block: { type: 'poll', choices } } : null;
  }

  const title = read('title');
  const shortUrl = read('card_url') ?? card.url;
  if (!title || !/^https?:/.test(shortUrl ?? '')) return null;
  const url = urls.find((u) => u.url === shortUrl)?.expanded_url ?? shortUrl;
  return { block: { type: 'card', title, description: read('description'), url }, shortUrl };
}

function postBody(r: any, extraHidden: string[] = []): Inline[] {
  const legacy = r.legacy ?? {};
  const note = r.note_tweet?.note_tweet_results?.result;
  const text: string = note?.text ?? legacy.full_text ?? '';
  return buildPostRuns(text, {
    urls: [...(note?.entity_set?.urls ?? []), ...(legacy.entities?.urls ?? [])],
    hidden: [...mediaEntities(legacy).map((m: any) => m.url), ...extraHidden].filter(Boolean),
    tags: note?.richtext?.richtext_tags,
  });
}

/** A compact, self-contained reference to another post (quoted, or embedded in an Article). */
export function tweetReference(result: any, fallbackId?: string): Block | null {
  const r = unwrapResult(result);
  if (!r?.rest_id) {
    return fallbackId ? { type: 'tweet_ref', handle: '', url: `https://x.com/i/status/${fallbackId}` } : null;
  }
  const { handle } = parseAuthor(r);
  const article = articleOf(r);
  const media = parseMedia(r.legacy);
  const text = article ? article.preview_text : plainText(postBody(r));
  return {
    type: 'tweet_ref',
    handle,
    url: statusUrl(handle, r.rest_id),
    ...(article?.title ? { title: article.title } : {}),
    ...(text ? { text } : {}),
    ...(media.length ? { media } : {}),
  };
}

/** The post that `result` answers, so an exported reply still makes sense on its own. */
export function replyReference(result: any, lookup?: (id: string) => any): Block | null {
  const legacy = unwrapResult(result)?.legacy;
  const id: string | undefined = legacy?.in_reply_to_status_id_str;
  if (!id) return null;
  const handle: string = legacy.in_reply_to_screen_name ?? '';
  const parent = tweetReference(lookup?.(id));
  if (parent?.type === 'tweet_ref' && parent.handle) return { ...parent, relation: 'reply' };
  return { type: 'tweet_ref', relation: 'reply', handle, url: statusUrl(handle, id) };
}

/** Parse a captured TweetResultByRestId/TweetDetail payload into a Document for the given id. */
export function parseTweetPayload(payload: any, id: string): Document | null {
  const r = unwrapResult(findResult(payload, id) ?? payload?.data?.tweetResult?.result);
  if (!r) return null;
  const legacy = r.legacy ?? {};
  const author = parseAuthor(r);
  const urls: UrlEntity[] = [
    ...(r.note_tweet?.note_tweet_results?.result?.entity_set?.urls ?? []),
    ...(legacy.entities?.urls ?? []),
  ];

  const card = parseCard(r, urls);
  const quotedId: string | undefined = legacy.quoted_status_id_str;
  const quoted = r.quoted_status_result?.result || quotedId
    ? tweetReference(r.quoted_status_result?.result, quotedId)
    : null;

  // X hides these links in its own UI because the attachment below the text replaces them.
  const rawText: string = (r.note_tweet?.note_tweet_results?.result?.text ?? legacy.full_text ?? '').trimEnd();
  const hidden: string[] = [];
  if (card?.shortUrl && rawText.endsWith(card.shortUrl)) hidden.push(card.shortUrl);
  if (quoted) {
    if (legacy.quoted_status_permalink?.url) hidden.push(legacy.quoted_status_permalink.url);
    for (const u of urls) {
      if (u.url && quotedId && u.expanded_url?.includes(`/status/${quotedId}`)) hidden.push(u.url);
    }
  }

  const blocks: Block[] = splitParagraphs(postBody(r, hidden));
  for (const media of parseMedia(legacy)) blocks.push({ type: 'image', media });
  if (card) blocks.push(card.block);
  if (quoted) blocks.push(quoted);

  // Some responses carry only part of a post, such as the opening of a long one.
  const longText = r.note_tweet?.note_tweet_results?.result?.text;
  const truncated = !longText && (legacy.full_text == null || (!!r.note_tweet && r.note_tweet.is_expandable !== false));
  return {
    kind: 'tweet',
    meta: { id: r.rest_id, url: statusUrl(author.handle, r.rest_id), author, createdAt: createdAtFrom(r), stats: parseStats(r) },
    blocks,
    ...(truncated ? { truncated } : {}),
  };
}
