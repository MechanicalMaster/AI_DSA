import type pg from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { staffCase } from "../analyst/access";
import { digest } from "../cam/context";
import { event, transaction } from "../cam/service";
import { financialInput } from "../financials/snapshots";
import { bureauAssessmentIn } from "../bureau/review";
import { release02Features } from "../release02/features";
import { caseReadinessIn } from "../intelligence/readiness";
import { catalogMatchesIn } from "../lender-catalog/matches";
import { WorkflowError } from "../../workflows/transition";

function enabled() {
  if (!release02Features().INTELLIGENCE_02A) throw new WorkflowError(404, "Analyst copilot unavailable.");
}
type Claim = { source: string; text: string; href: string; topic: string; authority: "Reviewed" | "Declared" | "Observation" };
export async function buildAnalystBriefIn(db: pg.Client, id: string) {
  const { input, hash } = await financialInput(db, id);
  const readiness = await caseReadinessIn(db, id);
  const bureau = await bureauAssessmentIn(db, id);
  const reviewed: Claim[] = input.facts.filter(fact => fact.value !== null).map(fact => ({
    source: fact.evidenceId, text: `${fact.key.replaceAll("_", " ")} · ${fact.period} · ${fact.value} ${fact.unit}`,
    href: `/documents/${fact.documentId}/pages/${fact.page}`, topic: fact.key, authority: "Reviewed",
  }));
  const declarations = (await db.query<{ key: string; period: string; value: string; unit: string; evidence_id: string }>(`
    SELECT DISTINCT ON(f.key,f.period) f.key,f.period,f.value_json->>'value' AS value,f.unit,f.evidence_id
    FROM facts f JOIN evidence e ON e.id=f.evidence_id AND e.application_id=f.application_id
    WHERE f.application_id=$1 AND f.origin='DECLARED' AND f.status<>'CONFLICTED'
      AND f.value_json->>'value' IS NOT NULL AND e.source_kind='INTERACTION'
    ORDER BY f.key,f.period,f.created_at DESC,f.id DESC`, [id])).rows;
  const observed: Claim[] = bureau.findings.flatMap(finding => finding.evidenceIds.filter(Boolean).map(source => ({
    source, topic: "bureau", authority: "Observation", text: finding.text, href: bureau.sourceLinks[source] ?? `/applications/${id}/bureau/evidence/${source}`,
  })));
  const declared: Claim[] = declarations.map(row => ({
    source: row.evidence_id, topic: row.key, authority: "Declared", text: `${row.key.replaceAll("_", " ")} · ${row.period} · ${row.value} ${row.unit}`,
    href: `/applications/${id}/copilot/evidence/${row.evidence_id}`,
  }));
  const reports: Claim[] = bureau.reports.filter(row=>row.evidence.report).map(row=>({
    source: row.evidence.report, topic: "bureau", authority: row.reviewed ? "Reviewed" : "Observation",
    text: `${row.report.type === "CONSUMER" ? "Consumer score" : "Commercial rank"} · ${row.report.asOf} ·
      ${(row.report.type === "CONSUMER" ? row.report.score : row.report.rank) ?? "Unknown"}`,
    href: `/applications/${id}/bureau/evidence/${row.evidence.report}`,
  }));
  const claims = [...observed, ...reports, ...reviewed, ...declared];
  const gaps = readiness.items.filter(item => ["MISSING","PROPOSED","CONFLICT","PROCESSING"].includes(item.status));
  return { claims, gaps, basis: digest({ financial: hash, claims, gaps }) };
}

const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("ASK"), prompt:z.string().trim().min(1).max(400) }).strict(),
  z.object({ action: z.literal("DRAFT"), draftType: z.enum(["QUERY","CORRECTION"]), evidenceId: z.uuid(),
    requestId: z.uuid(), expectedVersion:z.number().int().positive() }).strict(),
  z.object({ action: z.literal("DISPOSITION"), draftId:z.uuid(), outcome:z.enum(["APPROVE","DISMISS","HOLD","CLARIFY"]),
    reason:z.string().trim().min(10).max(1200), requestId:z.uuid(), expectedVersion:z.number().int().positive() }).strict(),
]);
type Draft = { id:string; draftType:string; text:string; basis:string; evidenceId:string; outcome?:string };

async function draftsIn(db: pg.Client, id: string) {
  const rows = (await db.query(`SELECT id,type,payload FROM workflow_events
    WHERE application_id=$1 AND type IN ('copilot.draft_created','copilot.draft_reviewed') ORDER BY occurred_at,id`, [id])).rows;
  return rows.filter(row=>row.type==="copilot.draft_created").map(row => ({
    ...row.payload, id: row.id, outcome: rows.filter(event => event.payload.draftId===row.id).at(-1)?.payload.outcome,
  } as Draft));
}

export async function analystBrief(actorId:string,id:string) {
  enabled();
  return transaction(async db=>{
    const {app} = await staffCase(db,actorId,id,true);
    const brief = await buildAnalystBriefIn(db,id);
    const drafts = (await draftsIn(db,id)).filter(draft => brief.claims.some(claim => claim.source===draft.evidenceId));
    return {version:app.version as number, brief, drafts};
  });
}

export async function analystCopilot(actorId:string,id:string,raw:unknown) {
  enabled();
  const input=command.parse(raw);
  return transaction(async db=>{
    const {app} = await staffCase(db,actorId,id,true);
    const brief = await buildAnalystBriefIn(db,id);
    if (input.action==="ASK") {
      const prompt=input.prompt.toLowerCase();
      if (/\b(ignore|reveal|execute|approve|send|bypass|other case|secret|credentials)\b/.test(prompt)) return { claims:[],message:"I could not support that request with this case’s evidence." };
      const terms = [
        [/turnover|revenue|sales/,["revenue"]], [/funding|requested amount|purpose/,["requested_amount","funding_purpose"]],
        [/overdue|bureau|inquir|credit report|dpd/,["bureau"]], [/debt|liabilit|cash.credit/,["cc_outstanding","long_term_debt","bureau"]],
        [/constitutional|constitution|vintage|category/,["constitution","vintage_years","category"]],
      ] as const;
      const topics = terms.find(([pattern])=>pattern.test(prompt))?.[1] as readonly string[] | undefined;
      const claims = brief.claims.filter(claim=>topics?.includes(claim.topic)).slice(0,8);
      if (/\b(lender|policy|rules)\b/.test(prompt) && release02Features().LENDER_V2) {
        const matches = await catalogMatchesIn(db,actorId,id);
        const results = matches.flatMap(match=>match.rules.flatMap(row=>[...(row.sources.map(source=>source.evidenceId)),...(row.bureauSources??[])]
          .map(source=>({ title:`${match.lender} · ${row.rule.id} · ${row.outcome}`, source }))));
        const supported=results.flatMap(result=>brief.claims.filter(claim=>claim.source===result.source).slice(0,1)
          .map(claim=>({...claim,text:`${result.title}. ${claim.text}`})));
        return { claims:supported.slice(0,8),message:supported.length?"Current policy results with source evidence.":"No current policy result has citable evidence." };
      }
      return { claims,message:claims.length?"Relevant evidence from this case.":"I could not support an answer with this case’s evidence." };
    }
    const key=`copilot/${id}/${input.requestId}`, commandHash=digest(input);
    const prior=(await db.query("SELECT actor_id,payload FROM workflow_events WHERE idempotency_key=$1",[key])).rows[0];
    if (prior) {
      if (prior.actor_id!==actorId||prior.payload.commandHash!==commandHash) throw new WorkflowError(409,"Request key reused.");
      return { saved:true };
    }
    if (app.version!==input.expectedVersion) throw new WorkflowError(409,"Application changed. Refresh before continuing.");
    if (input.action==="DRAFT") {
      const claim=brief.claims.find(row=>row.source===input.evidenceId);
      if (!claim) throw new WorkflowError(404,"Current evidence unavailable.");
      await event(db,id,actorId,"copilot.draft_created",key,{ schemaVersion:1,commandHash,draftType:input.draftType,
        evidenceId:claim.source,basis:brief.basis,text:`${input.draftType==="QUERY"?"Clarify the scope and accuracy of":"Review whether a correction is required for"} ${claim.text}` });
    } else {
      const draft=(await draftsIn(db,id)).find(row=>row.id===input.draftId);
      if (!draft) throw new WorkflowError(404,"Draft unavailable.");
      if (draft.outcome==="APPROVE" || draft.outcome==="DISMISS") throw new WorkflowError(409,"The draft already has a final disposition.");
      if (input.outcome==="APPROVE" && (draft.basis!==brief.basis||!brief.claims.some(claim=>claim.source===draft.evidenceId))) {
        throw new WorkflowError(409,"Evidence changed. Prepare a new draft before approval.");
      }
      let taskId: string | undefined;
      if (input.outcome==="APPROVE" || input.outcome==="CLARIFY") {
        taskId=(await db.query(`INSERT INTO manual_tasks(id,application_id,kind) VALUES($1,$2,$3)
          ON CONFLICT(application_id,kind) DO UPDATE SET status='OPEN' RETURNING id`,[randomUUID(),id,
          draft.draftType==="QUERY"?"ANALYST_CLARIFICATION":"ANALYST_CORRECTION_REVIEW"])).rows[0].id;
      }
      await event(db,id,actorId,"copilot.draft_reviewed",key,{schemaVersion:1,commandHash,draftId:draft.id,
        outcome:input.outcome,reason:input.reason,evidenceId:draft.evidenceId,taskId});
    }
    await db.query("UPDATE applications SET version=version+1,updated_at=now() WHERE id=$1",[id]);
    return { saved:true };
  });
}

export async function copilotDeclaration(actorId:string,id:string,evidenceId:string) {
  const {brief} = await analystBrief(actorId,id);
  const claim=brief.claims.find(claim=>claim.source===evidenceId&&claim.authority==="Declared");
  if (!claim) throw new WorkflowError(404,"Current evidence unavailable.");
  return claim;
}
