/**
 * X rewrote its web client in late 2026. The new one asks the same endpoints for the same posts,
 * but under other field names: `details.full_text` instead of `legacy.full_text`,
 * `media_entities2` instead of `legacy.extended_entities.media`, and so on. Everything here
 * translates a new-style result into the names the parsers read; an old-style one passes through.
 */

const compact = (o: Record<string, any>): Record<string, any> =>
  Object.fromEntries(Object.entries(o).filter(([, value]) => value != null));

const T_CO_AT_END = /https:\/\/t\.co\/\w+$/;

/**
 * X appends one t.co link that stands for the attached media. The new client no longer says which
 * one it is, but it is the only link in the text that has no entry of its own.
 */
function mediaLink(text: unknown, urls: any[]): string | undefined {
  const link = typeof text === 'string' ? text.trimEnd().match(T_CO_AT_END)?.[0] : undefined;
  return link && !urls.some((u) => u?.url === link) ? link : undefined;
}

/** Offsets in new-style Article blocks count code points; the parser works with UTF-16 offsets. */
function utf16Ranges<T extends { offset: number; length: number }>(text: string, ranges: T[] | undefined): T[] {
  if (!ranges?.length) return [];
  const at = [0];
  for (const char of text) at.push(at[at.length - 1] + char.length);
  const offset = (index: number) => at[Math.max(0, Math.min(index, at.length - 1))];
  return ranges.map((range) => {
    const from = offset(range.offset);
    return { ...range, offset: from, length: offset(range.offset + range.length) - from };
  });
}

function normalizeContentState(content: any): any {
  if (!content || !('entity_map' in content || content.blocks?.some((b: any) => b?.entity_ranges || b?.inline_style_ranges))) return content;
  return {
    blocks: (content.blocks ?? []).map((block: any) => ({
      ...block,
      inlineStyleRanges: utf16Ranges(block.text ?? '', block.inline_style_ranges),
      entityRanges: utf16Ranges(block.text ?? '', block.entity_ranges),
    })),
    entityMap: (content.entity_map ?? []).map(({ key, value }: any) => ({
      key,
      value: { ...value, data: compact({ ...value?.data, mediaItems: value?.data?.media_items }) },
    })),
  };
}

function normalizeArticle(holder: any): any {
  const article = holder?.article_results?.result;
  if (!article) return holder;
  return {
    article_results: {
      result: {
        ...article,
        content_state: normalizeContentState(article.content_state),
        cover_media: article.cover_media ?? article.cover_media_results?.result,
      },
    },
  };
}

/** A post result in the shape the parsers read. Never changes its argument. */
export function normalizeResult(result: any): any {
  if (!result || typeof result !== 'object') return result;
  if (result.tweet) return { ...result, tweet: normalizeResult(result.tweet) };

  const { details, counts, media_entities2: media, quoted_tweet_results: quoted, reply_to_results: parent } = result;
  const article = result.article ? { article: normalizeArticle(result.article) } : {};
  if (!details && !counts && !media && !quoted && !parent) return { ...result, ...article };

  const urls: any[] = result.url_entities ?? result.legacy?.entities?.urls ?? [];
  const createdAt = Number(details?.created_at_ms);
  const link = mediaLink(details?.full_text, urls);
  return {
    ...result,
    ...article,
    ...(quoted ? { quoted_status_result: { result: normalizeResult(quoted.result) } } : {}),
    legacy: {
      ...result.legacy,
      ...compact({
        ...counts,
        full_text: details?.full_text,
        created_at: createdAt > 0 ? createdAt : undefined,
        entities: { ...result.legacy?.entities, urls },
        extended_entities: media ? { media: media.map((m: any) => ({ ...m, url: m.url ?? link })) } : undefined,
        in_reply_to_status_id_str: parent?.rest_id,
        in_reply_to_screen_name: result.reply_to_user_results?.result?.core?.screen_name,
        quoted_status_id_str: quoted?.rest_id,
      }),
    },
  };
}
