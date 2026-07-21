import { describe, expect, it } from 'vitest';
import type { Document } from '../model';
import { collectPdfImageUrls, renderPdfHtml } from './pdf';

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

describe('collectPdfImageUrls', () => {
  it('collects cover and body image URLs without duplicates', () => {
    expect(collectPdfImageUrls(doc)).toEqual([
      doc.coverImage!.remoteUrl,
      (doc.blocks[2] as any).media.remoteUrl,
    ]);
  });
});

describe('renderPdfHtml', () => {
  it('renders structured text and uses embedded image data URLs', () => {
    const html = renderPdfHtml(doc, {
      [doc.coverImage!.remoteUrl]: 'data:image/jpeg;base64,COVER',
      [(doc.blocks[2] as any).media.remoteUrl]: 'data:image/png;base64,BODY',
    });
    expect(html).toContain('<h1>一篇带图片的长文</h1>');
    expect(html).toContain('&lt;安全文本&gt; <strong>重点</strong>');
    expect(html).toContain('data:image/jpeg;base64,COVER');
    expect(html).toContain('data:image/png;base64,BODY');
    expect(html).not.toContain('<安全文本>');
    expect(html).toContain('@page { size:A4');
  });

  it('shows an explicit placeholder when an embedded image is missing', () => {
    expect(renderPdfHtml(doc, {})).toContain('图片加载失败');
  });
});
