import assert from "node:assert/strict";
import test from "node:test";
import {
  CIPHER_GLYPHS,
  scrambleTextAtProgress,
} from "../src/lib/cipher-scramble";

test("scrambleTextAtProgress masks alphanumerics at progress 0 and preserves punctuation/spaces", () => {
  const input = "Top tracks: 1,248 plays · 2026";
  const scrambled = scrambleTextAtProgress(input, 0, { seed: 42, frame: 1 });

  assert.equal(scrambled.length, input.length);
  assert.notEqual(scrambled, input);

  for (let i = 0; i < input.length; i++) {
    const orig = input[i];
    const ch = scrambled[i];
    if (/[A-Za-z0-9]/.test(orig)) {
      assert.ok(
        CIPHER_GLYPHS.includes(ch),
        `Expected cipher glyph at index ${i}, got "${ch}"`
      );
    } else {
      assert.equal(ch, orig, `Expected punctuation/space preserved at index ${i}`);
    }
  }
});

test("scrambleTextAtProgress reveals progressively left-to-right and restores exact original at progress 1", () => {
  const input = "Listening Index Archive 2026";
  const mid = scrambleTextAtProgress(input, 0.5, { seed: 7, frame: 3 });
  const done = scrambleTextAtProgress(input, 1, { seed: 7, frame: 10 });

  assert.equal(done, input);
  assert.equal(mid.length, input.length);
  // Early prefix should already be decoded at progress 0.5.
  assert.equal(mid.slice(0, 5), input.slice(0, 5));
  // Tail should still contain masked cipher characters.
  assert.notEqual(mid.slice(-4), input.slice(-4));
});

test("scrambleTextAtProgress handles empty strings and negative progress safely", () => {
  assert.equal(scrambleTextAtProgress("", 0), "");
  assert.equal(scrambleTextAtProgress("", 1), "");

  const input = "Atlas";
  const neg = scrambleTextAtProgress(input, -0.5, { seed: 3, frame: 0 });
  const zero = scrambleTextAtProgress(input, 0, { seed: 3, frame: 0 });
  assert.equal(neg, zero);
});
