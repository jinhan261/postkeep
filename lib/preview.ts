import { countContents, plainText, type Document } from './model';

/** What a post will look like once it is saved, short enough to show before saving it. */
export interface Preview {
  author: { name: string; handle: string };
  /** Only an Article has a title of its own, or a thread that begins with one. */
  title: string;
  /** The beginning of the text. */
  text: string;
  contents: ReturnType<typeof countContents>;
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
  };
}
