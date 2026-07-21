import { describe, it, expect } from 'vitest';
import { arrayBufferToBase64, base64ToUint8 } from './bytes';

describe('base64 round-trip', () => {
  it('encodes then decodes arbitrary bytes losslessly', () => {
    const original = new Uint8Array([0, 1, 2, 127, 128, 200, 255, 65, 66]);
    const b64 = arrayBufferToBase64(original.buffer);
    const back = base64ToUint8(b64);
    expect(Array.from(back)).toEqual(Array.from(original));
  });
  it('produces standard base64 for known input', () => {
    const bytes = new TextEncoder().encode('hi');
    expect(arrayBufferToBase64(bytes.buffer)).toBe('aGk=');
  });
  it('handles an empty buffer', () => {
    expect(arrayBufferToBase64(new Uint8Array([]).buffer)).toBe('');
    expect(Array.from(base64ToUint8(''))).toEqual([]);
  });
});
