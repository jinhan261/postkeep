import { describe, it, expect } from 'vitest';
import { toOriginalImageUrl, posterForVideoThumb, gifMp4FromThumb } from './images';
import { extFromMime, imageBasename } from './images';

describe('gifMp4FromThumb', () => {
  it('derives the .mp4 from an animated_gif poster thumb', () => {
    expect(gifMp4FromThumb('https://pbs.twimg.com/tweet_video_thumb/HJ6SbMRbQAAkkNo.jpg'))
      .toBe('https://video.twimg.com/tweet_video/HJ6SbMRbQAAkkNo.mp4');
  });
  it('returns undefined for a normal media image', () => {
    expect(gifMp4FromThumb('https://pbs.twimg.com/media/ABC123.jpg')).toBeUndefined();
  });
});

describe('toOriginalImageUrl', () => {
  it('rewrites to original resolution, preserving the source format', () => {
    const u = 'https://pbs.twimg.com/media/ABC-123_xy?format=png&name=small';
    expect(toOriginalImageUrl(u)).toBe('https://pbs.twimg.com/media/ABC-123_xy?format=png&name=orig');
  });
  it('handles the legacy .jpg:size form', () => {
    const u = 'https://pbs.twimg.com/media/ABC123.jpg:large';
    expect(toOriginalImageUrl(u)).toBe('https://pbs.twimg.com/media/ABC123?format=jpg&name=orig');
  });
  it('returns non-pbs URLs unchanged', () => {
    expect(toOriginalImageUrl('https://example.com/x.png')).toBe('https://example.com/x.png');
  });
});

describe('posterForVideoThumb', () => {
  it('appends format/name to a tweet_video_thumb poster', () => {
    const u = 'https://pbs.twimg.com/tweet_video_thumb/XYZ.jpg';
    expect(posterForVideoThumb(u)).toBe('https://pbs.twimg.com/tweet_video_thumb/XYZ.jpg?format=jpg&name=orig');
  });
});

describe('extFromMime', () => {
  it('maps common image mimes to extensions', () => {
    expect(extFromMime('image/jpeg')).toBe('jpg');
    expect(extFromMime('image/png; charset=binary')).toBe('png');
    expect(extFromMime('image/webp')).toBe('webp');
  });
  it('defaults unknown to jpg', () => {
    expect(extFromMime('application/octet-stream')).toBe('jpg');
  });
});

describe('imageBasename', () => {
  it('extracts the pbs media id', () => {
    expect(imageBasename('https://pbs.twimg.com/media/HK7IQ9vaoAAc_9d?format=jpg&name=orig')).toBe('HK7IQ9vaoAAc_9d');
  });
  it('handles a video thumb path', () => {
    expect(imageBasename('https://pbs.twimg.com/tweet_video_thumb/XYZ.jpg?format=jpg&name=orig')).toBe('XYZ');
  });
});
