import { isBureauField } from "../bureau/fields";
import { bureauPolicyIn } from "../bureau/policy";
import { Prisma } from "../../generated/prisma/client";
import type pg from "pg";
import { digest } from "../cam/context";
import { transaction } from "../cam/service";
import { staffCase } from "../analyst/access";
import { financialInput } from "../financials/snapshots";
import { calculateFinancials, calculationVersion } from "../financials/engine";
import { policyInputs } from "../policy/engine";
import { release02Features } from "../release02/features";
import { draftSchema, fields, rule } from "./rules";
import type { z } from "zod";

type Rule = z.infer<typeof rule>;

export function matchRule(rule: Rule, observed: string | null) {
  if (observed === null) return "UNKNOWN";
  if (rule.op === "exists") return "PASS";
  const numeric = fields[rule.field].kind === "number";
  if (numeric && !/^-?\d+(\.\d+)?$/.test(observed)) return "UNKNOWN";
  const compare = (target:string) => numeric
    ? new Prisma.Decimal(observed).cmp(target)
    : observed === target ? 0 : 1;
  const [first,second] = rule.values;
  const matches = {
    eq: () => compare(first)===0,
    in: () => rule.values.some(value=>compare(value)===0),
    gte: () => compare(first)>=0,
    lte: () => compare(first)<=0,
    between: () => compare(first)>=0 && compare(second)<=0,
  }[rule.op]();
  return matches ? "PASS" : rule.type==="deviable" ? "DEVIATION" : "FAIL";
}

export async function publishedCatalogDraftsIn(db: pg.Client, tenantId: string) {
    const versions = (await db.query(`
      SELECT DISTINCT ON (p.id) p.id,p.lender_name,p.product_name,v.id AS version_id,v.revision,v.payload,v.legacy_policy_id
      FROM lender_catalog_products p JOIN lender_catalog_versions v ON v.product_id=p.id
      JOIN lender_catalog_publications q ON q.version_id=v.id
      WHERE p.tenant_id=$1 AND q.published_at<=now()
      ORDER BY p.id,v.revision DESC`,[tenantId])).rows;
    return versions.filter(row=>!row.legacy_policy_id).map(row=>({row,draft:draftSchema.parse(row.payload)}));
}

export async function acceptedCatalogDocumentsIn(db: pg.Client, id: string) {
    return (await db.query<{id: string; type: string}>(`SELECT d.id,d.type FROM documents d JOIN document_reviews r ON r.document_id=d.id AND r.source_hash=d.sha256
      WHERE d.application_id=$1 AND d.status='READY' AND d.extraction_status='PARSED'
      AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id)) ORDER BY d.id`,[id])).rows;
}

/** A case-scoped preview over reviewed sources. It never updates approvals, findings, or decisions. */
export async function catalogMatches(actorId:string,id:string) {
  if (!release02Features().LENDER_V2) return [];
  return transaction(db => catalogMatchesIn(db,actorId,id));
}

export async function catalogMatchesIn(db:pg.Client,actorId:string,id:string) {
    const { app, actor } = await staffCase(db,actorId,id);
    const drafts = await publishedCatalogDraftsIn(db,app.tenant_id);
    if (!drafts.length) return [];
    const {input,hash} = await financialInput(db,id);
    const metrics = calculateFinancials({facts:input.facts,assumptions:input.assumptions});
    const source = policyInputs(input,metrics);
    const accepted = await acceptedCatalogDocumentsIn(db,id);
    const review = (await db.query(`SELECT
      (SELECT id FROM analyses WHERE application_id=$1 AND input_hash=$2 AND calc_version=$3 AND id=$4) AS current,
      EXISTS(SELECT 1 FROM credit_findings WHERE application_id=$1 AND status<>'RESOLVED') AS unresolved`,
    [id,hash,calculationVersion,app.current_analysis_id])).rows[0];
    const decisions = (await db.query(`SELECT payload FROM workflow_events
      WHERE application_id=$1 AND type='lender.deviation_reviewed' ORDER BY occurred_at DESC,id DESC`,[id])).rows;
    const needsBureau = (draft: typeof drafts[number]["draft"]) =>
      draft.documents.includes("BUREAU") || draft.rules.some(rule => isBureauField(rule.field));
    const bureau = actor.role==="ANALYST" && drafts.some(({ draft }) => needsBureau(draft)) ? await bureauPolicyIn(db, id) : null;
    return drafts.map(({row,draft})=>{
      const bureauSnapshot = needsBureau(draft) ? bureau : null;
      const rules = draft.rules.map(rule=>{
        const bureauFact = isBureauField(rule.field) ? bureauSnapshot?.fields[rule.field] : null;
        const fact = rule.field==="bureau_score" || isBureauField(rule.field) ? null : source[rule.field];
        const observed = bureauFact?.sources.length ? bureauFact.value : fact?.sources.length ? fact.value : null;
        return {rule,observed,sources:fact?.sources??[],...(isBureauField(rule.field) ? { bureauSources:bureauFact?.sources??[] } : {}),
          outcome:matchRule(rule,observed)};
      });
      const documents = draft.documents.map(type=>({type,sources:type==="BUREAU" ? bureauSnapshot?.documentIds ?? [] : accepted.filter(document=>document.type===type).map(d=>d.id)}));
      const status = rules.some(x=>x.rule.type==="mandatory"&&x.outcome==="FAIL") ? "Mandatory rule failed"
        : rules.some(x=>x.rule.type!=="preference"&&x.outcome==="UNKNOWN")||documents.some(d=>!d.sources.length) ? "Evidence incomplete"
        : !review.current||review.unresolved||["HOLD","REJECTED"].includes(app.state) ? "Review required"
        : rules.some(x=>x.outcome==="DEVIATION") ? "Exception review required"
        : "Rules satisfied for review";
      const basis = digest({version:row.version_id,analysis:review.current,input:hash,rules,documents,...(needsBureau(draft) ? { bureau:bureauSnapshot } : {})});
      const reviewedRules = rules.map(result=>({
        ...result,
        decision:decisions.find(({payload})=>payload.basis===basis&&payload.ruleId===result.rule.id)?.payload??null,
      }));
      return {id:row.version_id as string,productId:row.id as string,lender:row.lender_name as string,
        product:row.product_name as string,revision:row.revision as number,status,rules:reviewedRules,documents,basis,
        terms:draft,bureau:bureauSnapshot, analysisId:review.current as string|null, amount:source.requested_amount_inr.value,
        purpose:input.assumptions?.inventoryPurposeVerified ? "inventory" : null, version:app.version as number};
    });
}
