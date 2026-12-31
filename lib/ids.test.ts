import { describe, it, expect } from 'vitest';
import { extractStatusId, isDetailPath, isMediaViewerPath } from './ids';

describe('extractStatusId', () => {
  it('pulls the numeric id from a status permalink', () => {
    expect(extractStatusId('/jack/status/1799999999999999999')).toBe('1799999999999999999');
    expect(extractStatusId('https://x.com/example/status/123/photo/1')).toBe('123');
  });
  it('returns null when there is no status id', () => {
    expect(extractStatusId('/home')).toBeNull();
    expect(extractStatusId('/jack')).toBeNull();
  });
});

describe('isDetailPath', () => {
  it('accepts post and Article pages only', () => {
    for (const path of ['/a/status/1', '/a/status/1/', '/i/status/1', '/i/web/status/1', '/a/article/1', '/a/status/1/photo/1']) {
      expect(isDetailPath(path), path).toBe(true);
    }
    for (const path of ['/', '/home', '/a', '/search', '/a/lists', '/i/bookmarks']) expect(isDetailPath(path), path).toBe(false);
  });
  it('recognises the media viewer', () => {
    expect(isMediaViewerPath('/a/status/1/photo/2')).toBe(true);
    expect(isMediaViewerPath('/a/status/1')).toBe(false);
  });
});
