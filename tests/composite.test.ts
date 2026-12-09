import assert from "node:assert/strict";
import test from "node:test";
import { compositeRanges, rangeReplayHash } from "../src/domain/documents/composite";

test("composite classification preserves explicit consecutive page ranges", () => {
  const pages = ["Trading Account | FY25", "Balance Sheet | FY25", "DEMO BANK | Statement of account", "GST REPORT"];
  assert.deepEqual(compositeRanges(pages), [
    { type: "FINANCIALS", first: 1, last: 2 },
    { type: "BANK", first: 3, last: 3 },
    { type: "GST", first: 4, last: 4 },
  ]);
  assert.deepEqual(compositeRanges(pages.slice(0, 2)), []);
  assert.notEqual(rangeReplayHash("hash", 1, 2), rangeReplayHash("hash", 3, 3));
});

test("ambiguous or unassigned pages keep a combined PDF in review", () => {
  assert.throws(() => compositeRanges(["Balance Sheet\nStatement of account"]), /requires review/);
  assert.throws(() => compositeRanges(["Balance Sheet", "Unidentified page", "Statement of account"]), /requires review/);
});
