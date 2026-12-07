import test from "node:test";import assert from "node:assert/strict";
import { extractionDiagnostic } from "../src/domain/documents/extraction-diagnostic";
import { ExtractionUnavailable } from "../src/adapters/extraction";
test("extraction diagnostics retain only classified safe reasons",()=>{
 assert.equal(extractionDiagnostic(new Error("Document entity needs review")).code,"ENTITY_MISMATCH");
 assert.equal(extractionDiagnostic(new Error("GST Entity Profile needs review")).code,"GST_IDENTITY_MISMATCH");
 assert.equal(extractionDiagnostic(new ExtractionUnavailable("secret response body")).code,"PROVIDER_UNAVAILABLE");
 assert(!JSON.stringify(extractionDiagnostic(new Error("secret-private-document-value"))).includes("secret-private-document-value"));
});
