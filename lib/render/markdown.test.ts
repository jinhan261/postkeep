import { describe, it, expect } from 'vitest';
import { renderMarkdown } from './markdown';
import type { Document } from '../model';

const doc: Document = {
  kind: 'tweet',
  meta: {
    id: '123',
    url: 'https://x.com/example/status/123',
    author: { name: 'Example Author', handle: 'example' },
    createdAt: '2026-06-16T14:30:00.000Z',
    stats: { likes: 12, retweets: 3, replies: 1 },
  },
  blocks: [
    { type: 'paragraph', runs: [{ content: 'hello ' }, { content: 'world', bold: true }] },
    { type: 'image', media: { remoteUrl: 'https://pbs.twimg.com/media/x?format=jpg&name=orig', alt: 'pic' } },
    { type: 'tweet_ref', handle: 'quoted_author', url: 'https://x.com/quoted_author/status/9' },
  ],
};

describe('renderMarkdown', () => {
  it('renders header, body, image, quote stub and stats', () => {
    const md = renderMarkdown(doc);
    expect(md).toContain('**Example Author** ([@example](https://x.com/example))');
    expect(md).toContain('[原帖](https://x.com/example/status/123)');
    expect(md).toContain('· 2026-06-16 22:30 (UTC+8)');
    expect(md).toContain('hello **world**');
    expect(md).toContain('![pic](https://pbs.twimg.com/media/x?format=jpg&name=orig)');
    expect(md).toContain('> 引用 [@quoted_author](https://x.com/quoted_author/status/9)');
    expect(md).toContain('❤️ 12');
    expect(md.endsWith('\n')).toBe(true);
  });
});

describe('renderMarkdown cover image', () => {
  it('renders coverImage after the title and before the body', () => {
    const article: Document = {
      kind: 'article',
      meta: { id: '1', url: 'https://x.com/a/status/1', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z' },
      title: 'T',
      coverImage: { remoteUrl: 'https://pbs.twimg.com/media/COVER?format=jpg&name=orig' },
      blocks: [{ type: 'paragraph', runs: [{ content: 'hi' }] }],
    };
    const md = renderMarkdown(article);
    expect(md).toContain('# T');
    expect(md).toContain('![](https://pbs.twimg.com/media/COVER?format=jpg&name=orig)');
    expect(md.indexOf('COVER')).toBeLessThan(md.indexOf('hi'));
  });
});

describe('renderMarkdown article formatting', () => {
  it('keeps styled boundary whitespace outside emphasis markers', () => {
    const article: Document = {
      kind: 'article',
      meta: { id: '1', url: 'https://x.com/a/status/1', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z' },
      blocks: [
        { type: 'paragraph', runs: [{ content: 'Try this ', bold: true }] },
        { type: 'paragraph', runs: [{ content: 'next' }] },
      ],
    };
    const md = renderMarkdown(article);
    expect(md).toContain('**Try this** \n\nnext');
    expect(md).not.toContain('**Try this **');
  });

  it('renders an article code box as an explicit text fence in source order', () => {
    const article: Document = {
      kind: 'article',
      meta: { id: '1', url: 'https://x.com/a/status/1', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z' },
      blocks: [
        { type: 'paragraph', runs: [{ content: 'The tool follows these project rules.' }] },
        { type: 'code', text: '# Project: AI Newsletter\n\n\n## Writing rules' },
        { type: 'heading', level: 2, runs: [{ content: '15. Command-line workflow' }] },
      ],
    };
    const md = renderMarkdown(article);
    expect(md).toContain([
      'The tool follows these project rules.',
      '',
      '```text',
      '# Project: AI Newsletter',
      '',
      '',
      '## Writing rules',
      '```',
      '',
      '## 15. Command-line workflow',
    ].join('\n'));
  });
});

describe('renderMarkdown structure', () => {
  const render = (blocks: Document['blocks'], options = {}) => renderMarkdown({
    kind: 'article',
    meta: { id: '1', url: 'https://x.com/a/status/1', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z' },
    blocks,
  }, options);
  const p = (content: string) => ({ type: 'paragraph' as const, runs: [{ content }] });
  const item = (ordered: boolean, depth: 0 | 1, content: string) => ({ type: 'list_item' as const, ordered, depth, runs: [{ content }] });

  it('keeps single line breaks, which plain Markdown would join', () => {
    expect(render([p('one\ntwo')])).toContain('one  \ntwo');
  });
  it('prefixes every line of a quote', () => {
    expect(render([{ type: 'quote', runs: [{ content: 'one\ntwo' }] }])).toContain('> one  \n> two');
  });
  it('numbers ordered lists, restarts each one, and indents nested items enough to nest', () => {
    const md = render([item(true, 0, 'a'), item(false, 1, 'child'), item(true, 0, 'b'), p('x'), item(true, 0, 'c')]);
    expect(md).toContain('1. a\n    - child\n2. b\n\nx\n\n1. c');
  });
  it('uses a fence longer than any fence inside the code', () => {
    expect(render([{ type: 'code', text: 'a\n```\nb' }])).toContain('````text\na\n```\nb\n````');
  });
  it('moves punctuation out of bold text that touches a letter, so CJK bold renders', () => {
    const md = render([{ type: 'paragraph', runs: [{ content: '加粗：', bold: true }, { content: '后文' }] }]);
    expect(md).toContain('**加粗**：后文');
  });
  it('escapes characters that would change meaning, and only those', () => {
    const md = render([p('use <div>, __init__, snake_case, 2 * 3, #tag and a < b')]);
    expect(md).toContain('use \\<div>, \\_\\_init\\_\\_, snake_case, 2 \\* 3, #tag and a < b');
  });
  it('does not let a line of dashes or equals signs turn the text above it into a heading', () => {
    const md = render([p('今天的更新\n---\n第二段\n===\n- - -\na - b\n-5 度')]);
    expect(md).toContain('今天的更新  \n\\---  \n第二段  \n\\===  \n\\- - -  \na - b  \n-5 度');
  });
  it('shows the post being answered, and how much of a thread is included', () => {
    const reply = { type: 'tweet_ref' as const, relation: 'reply' as const, handle: 'q', url: 'https://x.com/q/status/9', text: 'why?' };
    expect(render([reply, p('because')])).toContain('> 回复 [@q](https://x.com/q/status/9): why?\n\nbecause');
    const thread: Document = { ...doc, kind: 'thread', posts: 4 };
    expect(renderMarkdown(thread, { lang: 'en' })).toContain('Thread: the 4 posts loaded on the page at export');
  });
  it('writes the full quoted post, its title and its images', () => {
    const md = render([{ type: 'tweet_ref', handle: 'q', url: 'https://x.com/q/status/9', title: 'T', text: 'l1\n\nl2', media: [{ remoteUrl: 'https://pbs.twimg.com/media/Q?format=jpg&name=orig' }] }]);
    expect(md).toContain('> 引用 [@q](https://x.com/q/status/9)\n>\n> **T**\n>\n> l1');
    expect(md).toContain('> ![](https://pbs.twimg.com/media/Q?format=jpg&name=orig)');
  });
  it('marks content that could not be exported', () => {
    expect(render([{ type: 'unsupported', label: 'media' }], { lang: 'en' })).toContain('could not export the content here');
  });
  it('adds YAML properties only when asked, with safe quoting', () => {
    const blocks = [p('He said: "hi"')];
    expect(render(blocks)).not.toMatch(/^---/);
    const md = render(blocks, { frontmatter: true });
    expect(md.startsWith('---\ntitle: ')).toBe(true);
    expect(md).toContain('source: "https://x.com/a/status/1"\npublished: 2026-01-01');
  });
  it('uses English fixed text when asked', () => {
    expect(render([p('x')], { lang: 'en' })).toContain('[Original post](');
  });
});
