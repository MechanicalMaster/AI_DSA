import assert from "node:assert/strict";
import test from "node:test";
import { borrowerReadiness, nextQuestion, progress, type Requirement } from "../src/domain/intelligence/ledger";

function requirement(id: string, fields: Partial<Requirement> = {}): Requirement {
  return {
    id, entity: "case", period: "CURRENT", label: id, required: true, status: "MISSING",
    owner: "BORROWER", question: `Provide ${id}`, reason: "Needed for review", phase: "BLOCKER",
    priority: 1, burden: 1, section: "documents", sources: ["internal-ref"], ...fields,
  };
}

test("readiness orders blockers, conflicts, financing and optional questions deterministically", () => {
  const captured = requirement("turnover", { status: "CONFIRMED" });
  const optional = requirement("optional", { required: false, phase: "OPTIONAL", priority: 0 });
  const conflict = requirement("clarify", { status: "CONFLICT", phase: "FINANCING" });
  const financing = requirement("amount", { phase: "FINANCING", priority: 0 });
  const pending = [optional, captured, financing, conflict];
  assert.equal(nextQuestion([...pending, requirement("b"), requirement("a")])?.id, "a");
  assert.equal(nextQuestion([...pending, requirement("a", { burden: 3 }), requirement("b")])?.id, "b");
  assert.equal(nextQuestion(pending)?.id, "clarify");
  assert.equal(nextQuestion([captured, financing, optional])?.id, "amount");
  assert.equal(nextQuestion([captured, optional])?.id, "optional");
});

test("a deferred mandatory requirement stays incomplete and readiness exposes only safe fields", () => {
  const items = [
    requirement("profile", { status: "REVIEWED" }),
    requirement("amount", { status: "CONFIRMED" }),
    requirement("financials", { status: "PROPOSED" }),
    requirement("bank", { status: "PROCESSING", owner: "TEAM" }),
    requirement("gst", { deferred: true }),
    requirement("guarantor", { status: "NOT_APPLICABLE" }),
    requirement("optional", { required: false }),
    requirement("speculative", { internal: true }),
  ];
  const view = borrowerReadiness(items);
  assert.deepEqual(view.progress, { required: 5, captured: 2, reviewed: 1 });
  assert.equal(view.next?.id, "financials");
  assert.equal(nextQuestion([items[4]]), null);
  assert.deepEqual(progress([items[4]]), { required: 1, captured: 0, reviewed: 0 });
  assert.deepEqual(view.items.map(item => item.id), ["profile", "amount", "financials", "bank", "gst", "optional"]);
  assert.doesNotMatch(JSON.stringify(view), /internal-ref|entity|sources|speculative/);
});
