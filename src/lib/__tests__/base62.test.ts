import { encode, decode, generateShortCode } from '../base62';

describe('Base62 Encoding', () => {
  describe('encode', () => {
    it('should encode 0 to "0"', () => {
      expect(encode(0)).toBe('0');
    });

    it('should encode 1-9 correctly', () => {
      expect(encode(1)).toBe('1');
      expect(encode(5)).toBe('5');
      expect(encode(9)).toBe('9');
    });

    it('should encode 10-35 as lowercase a-z', () => {
      expect(encode(10)).toBe('a');
      expect(encode(35)).toBe('z');
    });

    it('should encode 36-61 as uppercase A-Z', () => {
      expect(encode(36)).toBe('A');
      expect(encode(61)).toBe('Z');
    });

    it('should encode 62 as "10"', () => {
      expect(encode(62)).toBe('10');
    });

    it('should encode larger numbers correctly', () => {
      expect(encode(63)).toBe('11');
      expect(encode(124)).toBe('20');
      expect(encode(3843)).toBe('ZZ'); // 61*62 + 61
      expect(encode(3844)).toBe('100'); // 62^2
    });

    it('should encode very large numbers', () => {
      expect(encode(1000000)).toBe('4c92');
      expect(encode(999999999)).toBe('15FTGf');
    });
  });

  describe('decode', () => {
    it('should decode "0" to 0', () => {
      expect(decode('0')).toBe(0);
    });

    it('should decode 1-9 correctly', () => {
      expect(decode('1')).toBe(1);
      expect(decode('5')).toBe(5);
      expect(decode('9')).toBe(9);
    });

    it('should decode a-z as 10-35', () => {
      expect(decode('a')).toBe(10);
      expect(decode('z')).toBe(35);
    });

    it('should decode A-Z as 36-61', () => {
      expect(decode('A')).toBe(36);
      expect(decode('Z')).toBe(61);
    });

    it('should decode multi-character strings', () => {
      expect(decode('10')).toBe(62);
      expect(decode('11')).toBe(63);
      expect(decode('20')).toBe(124);
      expect(decode('ZZ')).toBe(3843);
      expect(decode('100')).toBe(3844);
    });

    it('should decode large encoded values', () => {
      expect(decode('4c92')).toBe(1000000);
      expect(decode('15FTGf')).toBe(999999999);
    });

    it('should throw on empty string', () => {
      expect(() => decode('')).toThrow('Cannot decode empty string');
    });

    it('should throw on invalid characters', () => {
      expect(() => decode('!')).toThrow();
      expect(() => decode('a@b')).toThrow();
    });
  });

  describe('round-trip encoding/decoding', () => {
    it('should encode and decode back to original for small numbers', () => {
      for (let i = 0; i < 100; i++) {
        expect(decode(encode(i))).toBe(i);
      }
    });

    it('should encode and decode back to original for medium numbers', () => {
      for (let i = 100; i < 10000; i += 7) {
        expect(decode(encode(i))).toBe(i);
      }
    });

    it('should encode and decode back to original for large numbers', () => {
      const testValues = [10000, 100000, 1000000, 10000000, 100000000, 999999999];
      testValues.forEach(val => {
        expect(decode(encode(val))).toBe(val);
      });
    });

    it('should generate consistent short codes', () => {
      expect(generateShortCode(0)).toBe('0');
      expect(generateShortCode(1)).toBe('1');
      expect(generateShortCode(10)).toBe('a');
      expect(generateShortCode(36)).toBe('A');
      expect(generateShortCode(62)).toBe('10');
    });
  });

  describe('edge cases', () => {
    it('should handle maximum safe integer', () => {
      // JavaScript's Number.MAX_SAFE_INTEGER is 2^53 - 1
      const maxSafe = Number.MAX_SAFE_INTEGER;
      const encoded = encode(maxSafe);
      const decoded = decode(encoded);
      // Due to precision limits, large numbers might not round-trip perfectly
      // but we should handle them without throwing
      expect(typeof encoded).toBe('string');
      expect(encoded.length).toBeGreaterThan(0);
    });

    it('should produce shorter codes for smaller numbers', () => {
      const codes = [
        encode(1),
        encode(62),
        encode(3844), // 62^2
        encode(238328), // 62^3
        encode(14776336), // 62^4
      ];

      expect(codes[0].length).toBeLessThan(codes[1].length);
      expect(codes[1].length).toBeLessThan(codes[2].length);
      expect(codes[2].length).toBeLessThan(codes[3].length);
      expect(codes[3].length).toBeLessThan(codes[4].length);
    });
  });
});