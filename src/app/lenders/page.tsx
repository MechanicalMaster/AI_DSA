import { createBureauPolicyDraft } from "../../domain/bureau/lender-drafts";
import { mockBureauEnabled } from "../../domain/bureau/service";
import { cookies } from "next/headers";
import { notFound,redirect } from "next/navigation";
import { ZodError } from "zod";
import { AppShell } from "../../components/app-shell";
import { Button } from "../../components/ui/button";
import { staffFromTicket } from "../../server/staff";
import { release02Features } from "../../domain/release02/features";
import { catalogNames,lenderCatalog,publishLenderDraft,saveLenderDraft } from "../../domain/lender-catalog/service";
import { WorkflowError } from "../../workflows/transition";
import { draftSchema, fields } from "../../domain/lender-catalog/rules";
import { RuleEditor } from "./rule-editor";

async function submit(form:FormData) {
  "use server";
  const actor = await staffFromTicket((await cookies()).get("staff")?.value);
  if (actor?.role!=="ADMIN") redirect("/");
  try {
    if (form.get("action")==="PUBLISH") {
      await publishLenderDraft(actor.id,{versionId:form.get("id"),review:form.get("review"),confirmed:form.get("confirmed")==="on"});
    } else if (form.get("action")==="BUREAU_DRAFT") {
      await createBureauPolicyDraft(actor.id,form.get("lender"),Number(form.get("expectedRevision")));
    } else {
      const rules = form.getAll("ruleRow").map(row => ({
        id:form.get(`id-${row}`),field:form.get(`field-${row}`),op:form.get(`op-${row}`),
        values:String(form.get(`values-${row}`)??"").split(";").map(value=>value.trim()).filter(Boolean),
        type:form.get(`type-${row}`),evidence:form.get(`evidence-${row}`),reason:form.get(`reason-${row}`),
      }));
      await saveLenderDraft(actor.id,{lender:form.get("lender"),expectedRevision:Number(form.get("expectedRevision")),draft:{
        annualRate:form.get("annualRate"),processingFee:form.get("processingFee"),fixedFee:form.get("fixedFee"),
        tenorDays:Number(form.get("tenorDays")),tatDays:Number(form.get("tatDays")),collateral:form.get("collateral"),
        documents:form.getAll("documents"),purpose:form.get("purpose")||undefined,repayment:form.get("repayment")||undefined,rules,
      }});
    }
  } catch (error) {
    const message = error instanceof WorkflowError ? error.message
      : error instanceof ZodError ? error.issues.map(issue=>issue.message).slice(0,3).join(" ")
        : "Unable to save the policy.";
    redirect("/lenders?error="+encodeURIComponent(message));
  }
  redirect("/lenders");
}

export default async function Lenders({searchParams}:{searchParams:Promise<{error?:string}>}) {
  const ticket = (await cookies()).get("staff")?.value;
  if (!release02Features().LENDER_V2) notFound();
  const actor = await staffFromTicket(ticket);
  if (actor?.role!=="ADMIN") notFound();
  const rows = await lenderCatalog(actor.id);
  const {error} = await searchParams;
  return <AppShell><main>
    <h1>Lender policy catalog</h1>
    <p>Configure fictional policies here. Current case decisions use the existing policy evaluator.</p>
    {error && <p role="alert">{error}</p>}
    {catalogNames.map(lender => {
      const product = rows.find(row=>row.lender_name===lender);
      const versions = product?.versions ?? [];
      const latest = versions[0];
      const active = versions.find((version:{published:string|null})=>version.published);
      return <section key={lender} className="workspace-panel">
        <h2>{lender}</h2>
        <p>Inventory dealer finance · {active ? `Published revision ${active.revision}` : "No published policy"}</p>
        {versions.map((version:{id:string;revision:number;published:string|null;review:string|null;payload:unknown})=>{
          const parsed = draftSchema.safeParse(version.payload);
          return <details key={version.id}>
            <summary>Revision {version.revision} · {version.id===active?.id?"Current publication":version.published?"Past publication":"Draft"}</summary>
            {version.review && <p>{version.review}</p>}
            {parsed.success ? <>
              <p>Annual rate {parsed.data.annualRate}% · Processing fee {parsed.data.processingFee}% · Fixed fee INR {parsed.data.fixedFee}</p>
              <p>Tenor {parsed.data.tenorDays} days · Turnaround {parsed.data.tatDays} days · Collateral {parsed.data.collateral}</p>
              <ul>{parsed.data.rules.map(row=><li key={row.id}>
                <strong>{row.id} · {fields[row.field].label}</strong> · {row.op} {row.values.join(", ")} · {row.type}. {row.reason}
              </li>)}</ul>
            </> : <p>Archived from the original policy store. Review its matching rules from an application.</p>}
          </details>;
        })}
        {latest && !latest.published && <form action={submit}>
          <input type="hidden" name="id" value={latest.id}/>
          <label>Publication review note<textarea name="review" required minLength={10} maxLength={1000}/></label>
          <label className="check-label"><input name="confirmed" type="checkbox" required/>I reviewed this draft and want to publish it.</label>
          <Button name="action" value="PUBLISH">Publish revision {latest.revision}</Button>
        </form>}
        {mockBureauEnabled() && (!latest || latest.published) && <form action={submit}>
          <input type="hidden" name="lender" value={lender}/>
          <input type="hidden" name="expectedRevision" value={latest?.revision ?? 0}/>
          <Button name="action" value="BUREAU_DRAFT" variant="outline">Create synthetic bureau policy draft</Button>
        </form>}
        <details>
          <summary>New draft for {lender}</summary>
          <form action={submit}>
            <input type="hidden" name="lender" value={lender} />
            <input type="hidden" name="expectedRevision" value={latest?.revision ?? 0}/>
            <label>Annual rate (%)<input name="annualRate" inputMode="decimal" required/></label>
            <label>Processing fee (%)<input name="processingFee" inputMode="decimal" required/></label>
            <label>Fixed fee (INR)<input name="fixedFee" inputMode="decimal" required/></label>
            <label>Tenor (days)<input name="tenorDays" type="number" min="1" max="3650" required/></label>
            <label>Indicative turnaround (days)<input name="tatDays" type="number" min="1" max="365" required/></label>
            <label>Collateral<select name="collateral"><option value="none">None</option><option value="inventory">Inventory</option>
              <option value="receivables">Receivables</option><option value="property">Property</option></select></label>
            <label>Permitted purpose<select name="purpose">
              <option value="">Unspecified</option><option value="inventory">Inventory</option>
              <option value="working_capital">Working capital</option><option value="equipment">Equipment</option><option value="other">Other</option>
            </select></label>
            <label>Repayment structure<select name="repayment">
              <option value="">Unspecified</option><option value="bullet">Bullet</option><option value="installments">Installments</option>
            </select></label>
            <fieldset><legend>Required documents</legend>
              {Object.entries({FINANCIALS:"Financial statements",BANK:"Bank statements",GST:"GST report",BUREAU:"Reviewed bureau evidence"}).map(([key,label])=>
                <label className="check-label" key={key}><input type="checkbox" name="documents" value={key}/>{label}</label>)}
            </fieldset>
            <RuleEditor/>
            <Button name="action" value="DRAFT">Save draft</Button>
          </form>
        </details>
      </section>;
    })}
  </main></AppShell>;
}
