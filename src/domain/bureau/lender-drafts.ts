import { z } from "zod";
import { WorkflowError } from "../../workflows/transition";
import { lenderCatalog, catalogNames, saveLenderDraft } from "../lender-catalog/service";
import { draftSchema } from "../lender-catalog/rules";
import { isBureauField } from "./fields";
import { mockBureauEnabled } from "./service";

export async function createBureauPolicyDraft(actorId: string, lenderName: unknown, expectedRevision: number) {
  if (!mockBureauEnabled()) throw new WorkflowError(404, "Synthetic bureau unavailable.");
  const lender = z.enum(catalogNames).parse(lenderName);
  const versions = (await lenderCatalog(actorId)).find(row => row.lender_name === lender)?.versions ?? [];
  const published = versions.find((version: { published: string | null }) => version.published);
  const parsed = draftSchema.safeParse(published?.payload);
  const isBank = lender === "Fictional Bank A";
  const base = parsed.success ? parsed.data : draftSchema.parse({
    annualRate: String(published?.payload?.terms?.annual_rate_pct ?? (isBank ? 14 : 16)),
    processingFee: "1", fixedFee: "0", tenorDays: Number(published?.payload?.terms?.tenor_days ?? 180), tatDays: 5,
    collateral: "inventory", purpose: "inventory", repayment: "bullet", documents: ["FINANCIALS","BANK","GST"],
    rules: [{ id: "MIN_VINTAGE", field: "vintage_years", op: "gte", values: ["3"], type: "mandatory",
      evidence: "reviewed", reason: "Synthetic business vintage criterion." }],
  });
  if (versions[0] && !versions[0].published) throw new WorkflowError(409, "Publish or replace the current draft before creating a bureau revision.");
  return saveLenderDraft(actorId, {
    lender, expectedRevision, draft: {
      ...base,
      documents: [...new Set([...base.documents, "BUREAU"])],
      rules: [...base.rules.filter(rule => !isBureauField(rule.field)),
        { id: "MOCK_CONSUMER", field: "consumer_score", op: "gte", values: [isBank ? "700" : "680"],
          type: "mandatory", evidence: "reviewed", reason: "Fictional minimum consumer score. Evidence must be current and reviewed." },
        isBank ? { id: "MOCK_COMMERCIAL", field: "commercial_report_fresh", op: "exists", values: [],
          type: "mandatory", evidence: "reviewed", reason: "Fictional policy requires a reviewed commercial report within 90 days." }
          : { id: "MOCK_COMMERCIAL", field: "commercial_rank", op: "lte", values: ["5"],
            type: "mandatory", evidence: "reviewed", reason: "Fictional rank threshold on the synthetic lower-is-better 1–10 scale." },
      ],
    },
  });
}
