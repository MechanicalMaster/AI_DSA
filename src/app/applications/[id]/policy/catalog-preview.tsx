import { LenderPackages } from "./lender-packages";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { staffFromTicket } from "../../../../server/staff";
import { reviewDeviation } from "../../../../domain/lender-catalog/deviations";
import { rankLenders } from "../../../../domain/lender-catalog/ranking";
import { WorkflowError } from "../../../../workflows/transition";
import { catalogMatches } from "../../../../domain/lender-catalog/matches";
import { fields } from "../../../../domain/lender-catalog/rules";
import { LenderMatrix } from "../../../../components/lender-matrix";
import { EvidenceDrawer } from "../../../../components/evidence-drawer";

async function saveDeviation(id:string,form:FormData) {
  "use server";
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const path="/applications/"+id+"/policy";
  try {
    await reviewDeviation(staff.id,id,{
      requestId:form.get("requestId"),publication:form.get("publication"),basis:form.get("basis"),
      ruleId:form.get("ruleId"),reason:form.get("reason"),disposition:form.get("disposition"),evidence:form.get("evidence"),
      expectedVersion:Number(form.get("version")),
    });
  } catch(error) {
    redirect(path+"?reviewError="+encodeURIComponent(error instanceof WorkflowError?error.message:"Check the deviation review details."));
  }
  redirect(path);
}

export async function CatalogPreview({actorId,id,analyst,days,reviewError}:{actorId:string;id:string;analyst:boolean;days:number;reviewError?:string}) {
  const matches = await catalogMatches(actorId,id);
  if (!matches.length) return null;
  const ranking = rankLenders(matches.map(match=>({id:match.id,eligible:match.status==="Rules satisfied for review",terms:match.terms})),
    matches[0].amount,days,matches[0].purpose);
  return <section className="workspace-panel">
    <h2>Published catalog policy previews</h2>
    <p>Previews use available reviewed evidence. Credit approval and packaging follow the existing case workflow.</p>
    {reviewError&&<p role="alert">{reviewError}</p>}
    <h3>Comparable lender ranking</h3>
    <form method="get">
      <label>Comparison duration (days)<input name="days" type="number" min="1" max="3650" required defaultValue={days} /></label>
      <button>Compare duration</button>
    </form>
    <p>Cost uses simple interest over {days} days, the disclosed processing fee and the fixed fee. Scores weight purpose fit (40), cost (35), collateral (15), and turnaround (10).</p>
    {!ranking.ranked.length&&<p>No published catalog products are comparable for this scenario.</p>}
    {ranking.ranked.length>0&&<LenderMatrix label="Comparable lender costs">
      <thead><tr><th scope="col">Rank</th><th scope="col">Lender</th><th scope="col">Score</th><th scope="col">Total INR</th><th scope="col">Interest INR</th><th scope="col">Processing INR</th><th scope="col">Fixed INR</th></tr></thead>
      <tbody>{ranking.ranked.map(row=><tr key={row.id}><th scope="row">{row.rank}</th>
        <td>{matches.find(match=>match.id===row.id)?.lender}</td><td>{row.score}</td><td>{row.cost}</td>
        <td>{row.interest}</td><td>{row.processingFee}</td><td>{row.fixedFee}</td></tr>)}</tbody>
    </LenderMatrix>}
    {matches.map(match=><article key={match.id}>
      <h3>{match.lender} · revision {match.revision}</h3>
      <p>{match.product} · {match.status}</p>
      {ranking.unranked.find(row=>row.id===match.id)?.reason&&<p>{ranking.unranked.find(row=>row.id===match.id)?.reason}</p>}
      <LenderMatrix label={match.lender+" preliminary rules"}>
        <thead><tr><th scope="col">Rule</th><th scope="col">Criteria</th><th scope="col">Observed</th><th scope="col">Result</th><th scope="col">Source</th></tr></thead>
        <tbody>{match.rules.map(({rule,observed,outcome,sources,bureauSources})=><tr key={rule.id}>
          <th scope="row">{rule.id} · {fields[rule.field].label}</th>
          <td>{rule.op} {rule.values.join(", ")} · {rule.type}</td>
          <td>{observed??"Unknown"}</td>
          <td>{outcome}<p>{rule.reason}</p></td>
          <td>{sources.length?<EvidenceDrawer title={match.lender+" "+rule.id}>
            {sources.map(source=><p key={source.factId}><a href={`/documents/${source.documentId}/pages/${source.page}`}>
              {source.key} · {source.period} · page {source.page}
            </a></p>)}
          </EvidenceDrawer>:bureauSources?.length ? bureauSources.map((source,index)=>
            <p key={source}><a href={`/applications/${id}/bureau/evidence/${source}`}>Bureau evidence {index+1}</a></p>)
            :"Reviewed source required"}</td>
        </tr>)}</tbody>
      </LenderMatrix>
      {match.rules.filter(row=>row.outcome==="DEVIATION").map(({rule,observed,sources,bureauSources,decision})=><section key={rule.id}>
        <h4>Deviation review · {rule.id}</h4>
        <p>Reviewed {fields[rule.field].label.toLowerCase()} is {observed}. The policy requires {rule.op} {rule.values.join(", ")}.</p>
        {decision ? <p>{decision.disposition==="REJECT"?"Exception request rejected":"Exception request recorded for review"} · {decision.reason}</p>
        : analyst && (sources.length>0 || Boolean(bureauSources?.length)) && <form action={saveDeviation.bind(null,id)}>
          <input type="hidden" name="requestId" value={crypto.randomUUID()} />
          <input type="hidden" name="publication" value={match.id} />
          <input type="hidden" name="basis" value={match.basis} />
          <input type="hidden" name="version" value={match.version} />
          <input type="hidden" name="ruleId" value={rule.id} />
          <label>Reviewed evidence<select name="evidence" required>
            {sources.map(source=><option key={source.evidenceId} value={source.evidenceId}>{source.key} · {source.period} · page {source.page}</option>)}
            {bureauSources?.map((source,index)=><option key={source} value={source}>Bureau evidence {index+1}</option>)}
          </select></label>
          <label>Evidence-backed rationale<textarea name="reason" required minLength={20} maxLength={1500} /></label>
          <button name="disposition" value="ACCEPT_EXCEPTION_REQUEST">Record exception request</button>
          <button name="disposition" value="REJECT">Reject exception</button>
        </form>}
      </section>)}
      {!!match.documents.length&&<ul>{match.documents.map(doc=><li key={doc.type}>
        {({FINANCIALS:"Financial statements",BANK:"Bank statements",GST:"GST report",BUREAU:"Bureau evidence"})[doc.type]} · {doc.sources.length?"Reviewed source available":"Evidence required"}
      </li>)}</ul>}
    </article>)}
    <LenderPackages actorId={actorId} id={id} analyst={analyst} offers={matches} />
  </section>;
}
