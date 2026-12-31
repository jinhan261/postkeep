export const TAG = 'xstash-net-tap';

/** GraphQL operations whose responses carry the tweet/article data we want. */
export const WANTED = /\/graphql\/[^/]+\/(TweetResultByRestId|TweetDetail|ArticleByTweetId)\b/;

export interface NetTapMessage { source: typeof TAG; url: string; body: string; }

/** Guard a window 'message' event before trusting it (run in the ISOLATED world). */
export function isTrustedNetTapMessage(
  e: MessageEvent,
  expectedSource: Window,
  expectedOrigin: string,
): boolean {
  if (e.source !== expectedSource) return false;
  if (e.origin !== expectedOrigin) return false;
  const d = e.data as Partial<NetTapMessage> | undefined;
  return !!d && d.source === TAG && typeof d.url === 'string' && typeof d.body === 'string';
}
