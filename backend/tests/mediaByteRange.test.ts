import assert from "node:assert/strict";
import { test } from "node:test";
import { parseByteRangeHeader } from "../src/services/mediaByteRange.js";

test("media byte ranges support bounded, open-ended, and suffix requests", () => {
  assert.equal(parseByteRangeHeader(undefined, 100), null);
  assert.deepEqual(parseByteRangeHeader("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(parseByteRangeHeader("bytes=25-", 100), { start: 25, end: 99 });
  assert.deepEqual(parseByteRangeHeader("bytes=-10", 100), { start: 90, end: 99 });
  assert.deepEqual(parseByteRangeHeader("bytes=-200", 100), { start: 0, end: 99 });
  assert.deepEqual(parseByteRangeHeader("bytes=90-200", 100), { start: 90, end: 99 });
});

test("media byte ranges reject malformed, empty, multiple, and unsatisfiable ranges", () => {
  assert.deepEqual(parseByteRangeHeader("bytes=100-", 100), { unsatisfiable: true });
  assert.deepEqual(parseByteRangeHeader("bytes=8-2", 100), { unsatisfiable: true });
  assert.deepEqual(parseByteRangeHeader("bytes=-0", 100), { unsatisfiable: true });
  assert.deepEqual(parseByteRangeHeader("bytes=0-1,4-5", 100), { unsatisfiable: true });
  assert.deepEqual(parseByteRangeHeader("items=0-1", 100), { unsatisfiable: true });
  assert.deepEqual(parseByteRangeHeader("bytes=-", 100), { unsatisfiable: true });
  assert.deepEqual(parseByteRangeHeader("bytes=0-0", 0), { unsatisfiable: true });
});
