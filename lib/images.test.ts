import { describe, it, expect } from 'vitest';
import { toOriginalImageUrl, posterForVideoThumb, gifMp4FromThumb } from './images';
import { extFromMime, imageBasename, printImageUrl } from './images';

describe('gifMp4FromThumb', () => {
  it('derives the .mp4 from an animated_gif poster thumb', () => {
    expect(gifMp4FromThumb('https://pbs.twimg.com/tweet_video_thumb/EXAMPLEgif12345.jpg'))
      .toBe('https://video.twimg.com/tweet_video/EXAMPLEgif12345.mp4');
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
    expect(imageBasename('https://pbs.twimg.com/media/EXAMPLEphoto_1d?format=jpg&name=orig')).toBe('EXAMPLEphoto_1d');
  });
  it('handles a video thumb path', () => {
    expect(imageBasename('https://pbs.twimg.com/tweet_video_thumb/XYZ.jpg?format=jpg&name=orig')).toBe('XYZ');
  });
});

describe('printImageUrl', () => {
  const remoteUrl = 'https://pbs.twimg.com/media/A?format=jpg&name=orig';
  it('prints large photos at 300 dpi and keeps every pixel of long or small images', () => {
    expect(printImageUrl({ remoteUrl, width: 4096, height: 2304 })).toBe('https://pbs.twimg.com/media/A?format=jpg&name=large');
    expect(printImageUrl({ remoteUrl, width: 1080, height: 7000 })).toBe(remoteUrl);
    expect(printImageUrl({ remoteUrl, width: 1200, height: 800 })).toBe(remoteUrl);
    expect(printImageUrl({ remoteUrl })).toBe(remoteUrl); // size unknown
  });
});
