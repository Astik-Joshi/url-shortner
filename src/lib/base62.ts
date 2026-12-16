// Base62 encoding for short URL IDs
// Uses: 0-9, a-z, A-Z (62 characters)
// Order: 0-9, a-z, A-Z for consistent sorting

const CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Encode a positive integer to base62 string
 * @param id - Positive integer to encode
 * @returns base62 encoded string
 */
export const encode = (id: number): string => {
  if (id === 0) return CHARS[0];

  let result = '';
  let num = id;

  while (num > 0) {
    const index = num % 62;
    result = CHARS[index] + result;
    num = Math.floor(num / 62);
  }

  return result;
};

/**
 * Decode a base62 string to integer
 * @param str - base62 encoded string
 * @returns decoded positive integer
 * @throws if string contains invalid characters
 */
export const decode = (str: string): number => {
  if (!str) throw new Error('Cannot decode empty string');

  let result = 0;

  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    const charIndex = CHARS.indexOf(char);

    if (charIndex === -1) {
      throw new Error(`Invalid base62 character: ${char}`);
    }

    result = result * 62 + charIndex;
  }

  return result;
};

/**
 * Generate a short code from a numeric ID using base62
 * @param id - Numeric ID (typically from Redis counter)
 * @returns Short base62 code
 */
export const generateShortCode = (id: number): string => {
  return encode(id);
};

// Alias for backward compatibility
export { decode as decodeShortCode };

export default { encode, decode, generateShortCode };