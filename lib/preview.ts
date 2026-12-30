import { countContents, plainText, type Document, type MediaRef } from './model';

/** What a post will look like once it is saved, short enough to show before saving it. */
export interface Preview {
  author: { name: string; handle: string };
  /** Only an Article has a title of its own. */
  title: string;
  /** The beginning of the text. */
  text: string;
  contents: ReturnType<typeof countContents>;
  /** The first picture, or the still of the first video. */
  picture?: MediaRef;
}

const LENGTH = 320;

export function previewOf(doc: Document): Preview {
  let text = '';
  for (const block of doc.blocks) {
    if (text.length >= LENGTH) break;
    if ('runs' in block) text += `${text && '\n'}${plainText(block.runs).trim()}`;
  }
  const { name, handle } = doc.meta.author;
  return {
    author: { name, handle },
    title: doc.title ?? '',
    text: [...text].slice(0, LENGTH).join(''),
    contents: countContents(doc),
    picture: doc.coverImage ?? doc.blocks.flatMap((block) => (block.type === 'image' ? [block.media] : []))[0],
  };
}
