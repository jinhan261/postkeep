import { describe, it, expect } from 'vitest';
import { extractStatusId } from './ids';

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
