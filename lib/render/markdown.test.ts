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
