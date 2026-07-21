import type { Document, Block, MediaRef } from '../model';
import { toOriginalImageUrl, posterForVideoThumb, gifMp4FromThumb } from '../images';
import { unwrapResult, findResult, parseAuthor, num, createdAtFrom } from './shared';

/** Best playable .mp4 for an animated_gif/video, from video_info variants (or derived). */
function bestMp4(m: any): string | undefined {
  if (m.type !== 'animated_gif' && m.type !== 'video') return undefined;
  const mp4s = (m.video_info?.variants ?? []).filter((v: any) => /mp4/.test(v.content_type || ''));
  const best = mp4s.sort((a: any, b: any) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];
  return best?.url ?? gifMp4FromThumb(m.media_url_https);
}

function parseMedia(legacy: any): MediaRef[] {
  const media = legacy?.extended_entities?.media ?? legacy?.entities?.media ?? [];
  return media.filter((m: any) => m.media_url_https).map((m: any): MediaRef => {
    const url = m.type === 'photo'
      ? toOriginalImageUrl(m.media_url_https)
      : posterForVideoThumb(m.media_url_https);
    return {
      remoteUrl: url,
      videoUrl: bestMp4(m),
      width: m.original_info?.width,
      height: m.original_info?.height,
      alt: m.ext_alt_text ?? undefined,
    };
  });
}

/** Parse a captured TweetResultByRestId/TweetDetail payload into a Document for the given id. */
export function parseTweetPayload(payload: any, id: string): Document | null {
  const raw = findResult(payload, id) ?? payload?.data?.tweetResult?.result;
  const r = unwrapResult(raw);
  if (!r) return null;
  const legacy = r.legacy ?? {};
  const author = parseAuthor(r);
  const fullText: string = r.note_tweet?.note_tweet_results?.result?.text ?? legacy.full_text ?? '';

  const blocks: Block[] = [];
  for (const para of fullText.split(/\n{2,}/)) {
    const t = para.trim();
    if (t) blocks.push({ type: 'paragraph', runs: [{ content: t }] });
  }
  for (const media of parseMedia(legacy)) blocks.push({ type: 'image', media });

  const quoted = unwrapResult(r.quoted_status_result?.result);
  if (quoted) {
    const qa = parseAuthor(quoted);
    blocks.push({
      type: 'tweet_ref',
      handle: qa.handle,
      url: `https://x.com/${qa.handle}/status/${quoted.rest_id}`,
    });
  }

  return {
    kind: 'tweet',
    meta: {
      id: r.rest_id,
      url: `https://x.com/${author.handle}/status/${r.rest_id}`,
      author,
      createdAt: createdAtFrom(r),
      stats: {
        likes: num(legacy.favorite_count),
        retweets: num(legacy.retweet_count),
        replies: num(legacy.reply_count),
        quotes: num(legacy.quote_count),
        bookmarks: num(legacy.bookmark_count) ?? 0,
        views: num(r.views?.count),
      },
    },
    blocks,
  };
}
