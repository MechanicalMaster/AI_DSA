import test from "node:test";
import assert from "node:assert/strict";
import { groundedProposals } from "../src/domain/borrower-voice/tools";

test("a mixed Hindi and English turn grounds several proposals and normalizes INR on the server", () => {
  const result = groundedProposals({ facts: [
    { field: "purpose", value: "Inventory", quote: "stock ke liye" },
    { field: "requestedAmount", value: "1", quote: "tees lakh" },
    { field: "ccStatus", value: "EXISTING", quote: "cash credit hai" },
    { field: "limit", value: "100", quote: "डेढ़ करोड़" },
  ] }, "Mujhe stock ke liye tees lakh chahiye. Hamare paas cash credit hai जिसकी सीमा डेढ़ करोड़ है।");
  assert.deepEqual(result.accepted, [
    { field: "purpose", value: "Inventory" },
    { field: "requestedAmount", value: "3000000.00" },
    { field: "ccStatus", value: "EXISTING" },
    { field: "limit", value: "15000000.00" },
  ]);
});

test("voice proposals reject unsupported fields, invented or duplicate values and ambiguous amounts", () => {
  assert.throws(() => groundedProposals({ facts: [{ field: "gstin", value: "x", quote: "x" }] }, "x"));
  assert.throws(() => groundedProposals({ facts: [
    { field: "requestedAmount", value: "x", quote: "a lakh" },
    { field: "requestedAmount", value: "x", quote: "a lakh" },
  ] }, "a lakh"));
  const response = groundedProposals({ facts: [
    { field: "requestedAmount", value: "100000", quote: "100 lakh" },
    { field: "ccStatus", value: "NONE", quote: "may have one" },
  ] }, "I am not sure.");
  assert.deepEqual(response, { accepted: [], rejected: ["requestedAmount", "ccStatus"] });
});


test("grounding accepts equivalent scripts for common credit vocabulary and scaled amounts", () => {
  const actual = groundedProposals({ facts: [
    { field: "purpose", value: "Inventory", quote: "stock" },
    { field: "requestedAmount", value: "30 lakh rupees", quote: "30 lakh rupaye" },
    { field: "ccStatus", value: "NONE", quote: "मेरे पास cash credit facility नहीं है" },
  ] }, "मुझे स्टॉक खरीदने के लिए तीस लाख रुपये चाहिए, मेरे पास कैश क्रेडिट की सुविधा नहीं है।");
  assert.equal(actual.accepted.length, 3);
  assert.deepEqual(actual.rejected, []);
});


test("a Hinglish correction remains grounded when the recognizer writes an English number in Devanagari", () => {
  assert.deepEqual(groundedProposals({ facts: [
    { field: "requestedAmount", value: "40 lakh", quote: "40 lakh रुपये" },
  ] }, "Actually, मुझे स्टॉक के लिए फोर्टी लाख चाहिए।"), {
    accepted: [{ field: "requestedAmount", value: "4000000.00" }], rejected: [],
  });
});
