import { describe, expect, it } from 'vitest';
import type { Document } from '../model';
import { renderPdfBody } from './pdf';

const doc: Document = {
  kind: 'article',
  meta: {
    id: '123', url: 'https://x.com/test/status/123',
    author: { name: '测试作者', handle: 'test' },
    createdAt: '2026-07-12T14:00:00.000Z',
    stats: { likes: 12, retweets: 3, replies: 2, views: 100 },
  },
  title: '一篇带图片的长文',
  coverImage: { remoteUrl: 'https://pbs.twimg.com/media/cover?format=jpg&name=orig' },
  blocks: [
    { type: 'paragraph', runs: [{ content: '<安全文本> ' }, { content: '重点', bold: true }] },
    { type: 'heading', level: 2, runs: [{ content: '章节' }] },
    { type: 'image', media: { remoteUrl: 'https://pbs.twimg.com/media/body?format=png&name=orig', alt: '正文配图' } },
    { type: 'quote', runs: [{ content: '引用' }] },
  ],
};

describe('renderPdfBody', () => {
  it('renders structured text and uses embedded image data URLs', () => {
    const html = renderPdfBody(doc, {
      [doc.coverImage!.remoteUrl]: { src: 'data:image/jpeg;base64,COVER' },
      [(doc.blocks[2] as any).media.remoteUrl]: { src: 'data:image/png;base64,BODY' },
    });
    expect(html).toContain('<h1>一篇带图片的长文</h1>');
    expect(html).toContain('&lt;安全文本&gt; <strong>重点</strong>');
    expect(html).toContain('data:image/jpeg;base64,COVER');
    expect(html).toContain('data:image/png;base64,BODY');
    expect(html).not.toContain('<安全文本>');
  });

  it('shows an explicit placeholder when an embedded image is missing', () => {
    const html = renderPdfBody(doc, {});
    expect(html).toContain('图片加载失败');
    expect(html).toContain('href="https://pbs.twimg.com/media/body?format=png&amp;name=orig"');
  });

  it('shows images as loading, not failed, until they have been tried', () => {
    const html = renderPdfBody(doc, {}, 'zh', { loading: true });
    expect(html).toContain('图片加载中');
    expect(html).not.toContain('图片加载失败');
  });

  it('prints a long image as consecutive pieces of the same picture', () => {
    const html = renderPdfBody(doc, {
      [(doc.blocks[2] as any).media.remoteUrl]: { src: 'blob:long', slices: { width: 1000, height: 4000, offsets: [0, 1800, 3600, 4000] } },
    });
    expect([...html.matchAll(/aspect-ratio:([\d/]+)/g)].map((m) => m[1])).toEqual(['1000/1800', '1000/1800', '1000/400']);
    expect([...html.matchAll(/margin-top:-([\d.]+)%/g)].map((m) => Number(m[1]))).toEqual([0, 180, 360]);
    expect(html.match(/alt="正文配图"/g)).toHaveLength(1);
  });

  it('labels the post being answered and says how much of a thread is included', () => {
    const html = renderPdfBody({ ...doc, posts: 3, blocks: [{ type: 'tweet_ref', relation: 'reply', handle: 'bob', url: 'https://x.com/bob/status/1' }] }, {});
    expect(html).toContain('<span>回复</span>');
    expect(html).toContain('已加载的 3 条');
  });

  it('restarts numbering for every ordered list and numbers nested items separately', () => {
    const item = (ordered: boolean, depth: 0 | 1, content: string) => ({ type: 'list_item' as const, ordered, depth, runs: [{ content }] });
    const html = renderPdfBody({
      ...doc,
      blocks: [
        item(true, 0, 'a'), item(true, 0, 'b'),
        { type: 'paragraph', runs: [{ content: 'between' }] },
        item(true, 0, 'c'), item(true, 1, 'nested'), item(true, 0, 'd'),
      ],
    }, {});
    expect([...html.matchAll(/class="marker">([^<]+)</g)].map((m) => m[1])).toEqual(['1.', '2.', '1.', '1.', '2.']);
  });

  it('uses the chosen language for fixed text', () => {
    const html = renderPdfBody(doc, {}, 'en');
    expect(html).toContain('Image could not be loaded');
    expect(html).toContain('July 12, 2026');
    expect(html).not.toMatch(/来源|喜欢|图片加载失败/);
  });

  it('renders embedded Markdown tables and refuses script links', () => {
    const html = renderPdfBody({
      ...doc,
      blocks: [
        { type: 'markdown', text: '| a | b |\n|---|---|\n| <i>1</i> | 2 |' },
        { type: 'card', title: 'x', url: 'javascript:alert(1)' },
      ],
    }, {});
    expect(html).toContain('<th>a</th><th>b</th>');
    expect(html).toContain('<td>&lt;i&gt;1&lt;/i&gt;</td>');
    expect(html).not.toContain('javascript:');
  });
});
