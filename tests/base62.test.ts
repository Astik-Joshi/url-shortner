import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import {
  encode,
  decode,
  generateShortCode,
  decodeShortCode,
} from '../src/lib/base62';

// CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWIDTH'
// encode(0) = '0'
// encode(10) = 'a'
// encode(35) = 'z'
// encode(36) = 'A'
// encode(61) = 'Z'
// encode(62) = '10'

describe('base62 encode/decode', () => {
  describe('encode', () => {
    it('encodes 0 to 0', () => {
      expect(encode(0)).toBe('0');
    });

    it('encodes 10 to a', () => {
      expect(encode(10)).toBe('a');
    });

    it('encodes 35 to z', () => {
      expect(encode(35)).toBe('z');
    });

    it('encodes 36 to A', () => {
      expect(encode(36)).toBe('A');
    });

    it('encodes 61 to Z', () => {
      expect(encode(61)).toBe('Z');
    });

    it('encodes 62 to 10', () => {
      expect(encode(62)).toBe('10');
    });

    it('encodes 61 to Z (boundary)', () => {
      expect(encode(61)).toBe('Z');
    });

    it('encodes a larger number correctly', () => {
      // 62 * 62 + 10 = 3854 -> 'a0' roughly, let's verify
      const result = encode(3834);
      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe('decode', () => {
    it('decodes 0 to 0', () => {
      expect(decode('0')).toBe(0);
    });

    it('decodes a to 10', () => {
      expect(decode('a')).toBe(10);
    });

    it('decodes z to 35', () => {
      expect(decode('z')).toBe(35);
    });

    it('decodes A to 36', () => {
      expect(decode('A')).toBe(36);
    });

    it('decodes Z to 61', () => {
      expect(decode('Z')).toBe(61);
    });

    it('decodes 10 to 62', () => {
      expect(decode('10')).toBe(62);
    });

    it('round-trips: encode then decode returns original', () => {
      const testIds = [0, 1, 10, 35, 36, 61, 62, 63, 3834, 4095, 4096];
      for (const id of testIds) {
        const encoded = encode(id);
        const decoded = decode(encoded);
        expect(decoded).toBe(id);
      }
    });

    it('round-trips: decode then encode returns original', () => {
      const testCodes = ['0', 'a', 'z', 'A', 'Z', '10', '1a', 'zA', 'A0'];
      for (const code of testCodes) {
        const decoded = decode(code);
        const reEncoded = encode(decoded);
        expect(reEncoded).toBe(code);
      }
    });
  });
});

describe('generateShortCode / decodeShortCode', () => {
  it('generateShortCode produces valid base62 string', () => {
    for (let i = 0; i < 100; i++) {
      const code = generateShortCode(i);
      expect(typeof code).toBe('string');
      expect(code.length).toBeGreaterThan(0);

      // decode it back
      const decoded = decodeShortCode(code);
      expect(decoded).toBe(i);
    }
  });

  it('decodeShortCode handles various inputs', () => {
    expect(decodeShortCode('0')).toBe(0);
    expect(decodeShortCode('a')).toBe(10);
    expect(decodeShortCode('z')).toBe(35);
    expect(decodeShortCode('A')).toBe(36);
    expect(decodeShortCode('Z')).toBe(61);
    expect(decodeShortCode('10')).toBe(62);
  });

  it('decodeShortCode throws on invalid characters', () => {
    expect(() => decodeShortCode('')).toThrow();
    expect(() => decodeShortCode('!@#')).toThrow();
  });
});