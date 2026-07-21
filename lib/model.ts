export interface Inline {
  content: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  underline?: boolean;
  code?: boolean;
  link?: string;
}

export interface MediaRef {
  remoteUrl: string;        // original pbs.twimg.com URL (also Notion external / re-fetch source)
  localPath?: string;       // zip-relative path, filled in Milestone B
  videoUrl?: string;        // playable .mp4 for animated_gif/video (remoteUrl is the static poster)
  mime?: string;
  width?: number;
  height?: number;
  alt?: string;
}

export type Block =
  | { type: 'paragraph'; runs: Inline[] }
  | { type: 'heading'; level: 1 | 2 | 3; runs: Inline[] }
  | { type: 'quote'; runs: Inline[] }
  | { type: 'list_item'; ordered: boolean; depth: 0 | 1; runs: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'image'; media: MediaRef }
  | { type: 'divider' }
  | { type: 'tweet_ref'; handle: string; url: string; text?: string }
  | { type: 'card'; title?: string; description?: string; url: string; thumb?: MediaRef };

export interface DocMeta {
  id: string;
  url: string;
  author: { name: string; handle: string; avatarUrl?: string };
  createdAt: string;        // ISO-8601
  stats?: {
    likes?: number; retweets?: number; replies?: number;
    quotes?: number; bookmarks?: number; views?: number;
  };
}

export interface Document {
  kind: 'tweet' | 'article';
  meta: DocMeta;
  title?: string;
  coverImage?: MediaRef;
  blocks: Block[];
}
