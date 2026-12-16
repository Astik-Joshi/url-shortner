// Manual test runner for base62 - runs outside Jest environment
import { encode, decode, generateShortCode, decodeShortCode } from '../src/lib/base62';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}: ${e.message}`);
    failed++;
  }
}

function assertEqual(actual: unknown, expected: unknown, msg: string) {
  if (actual !== expected) {
    throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

// encode tests
console.log('encode tests:');
test('encode(0) = "0"', () => assertEqual(encode(0), '0', 'encode'));
test('encode(10) = "a"', () => assertEqual(encode(10), 'a', 'encode'));
test('encode(35) = "z"', () => assertEqual(encode(35), 'z', 'encode'));
test('encode(36) = "A"', () => assertEqual(encode(36), 'A', 'encode'));
test('encode(61) = "Z"', () => assertEqual(encode(61), 'Z', 'encode'));
test('encode(62) = "10"', () => assertEqual(encode(62), '10', 'encode'));

// decode tests
console.log('\ndecode tests:');
test('decode("0") = 0', () => assertEqual(decode('0'), 0, 'decode'));
test('decode("a") = 10', () => assertEqual(decode('a'), 10, 'decode'));
test('decode("z") = 35', () => assertEqual(decode('z'), 35, 'decode'));
test('decode("A") = 36', () => assertEqual(decode('A'), 36, 'decode'));
test('decode("Z") = 61', () => assertEqual(decode('Z'), 61, 'decode'));
test('decode("10") = 62', () => assertEqual(decode('10'), 62, 'decode'));

// round-trip tests
console.log('\nround-trip tests (encode -> decode):');
const testIds = [0, 1, 10, 35, 36, 61, 62, 63, 3834, 4095, 4096];
for (const id of testIds) {
  test(`encode(${id}) -> decode -> ${id}`, () => {
    const encoded = encode(id);
    const decoded = decode(encoded);
    assertEqual(decoded, id, 'round-trip');
  });
}

// generateShortCode / decodeShortCode tests
console.log('\ngenerateShortCode / decodeShortCode tests:');
test('generateShortCode(0) produces valid string', () => {
  const code = generateShortCode(0);
  assertEqual(typeof code, 'string', 'type');
  assertEqual(code.length > 0, true, 'length');
  const decoded = decodeShortCode(code);
  assertEqual(decoded, 0, 'round-trip');
});

test('generateShortCode(1) round-trips', () => {
  const code = generateShortCode(1);
  const decoded = decodeShortCode(code);
  assertEqual(decoded, 1, 'round-trip');
});

test('generateShortCode(62) round-trips', () => {
  const code = generateShortCode(62);
  const decoded = decodeShortCode(code);
  assertEqual(decoded, 62, 'round-trip');
});

test('decodeShortCode handles invalid', () => {
  let threw = false;
  try {
    decodeShortCode('!@#');
  } catch {
    threw = true;
  }
  assertEqual(threw, true, 'throws on invalid');
});

// Summary
console.log(`\n${'='.repeat(40)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
console.log(`${'='.repeat(40)}`);

if (failed > 0) {
  process.exit(1);
}