import { catalogMatches } from "../../../../domain/lender-catalog/matches";
import { fields } from "../../../../domain/lender-catalog/rules";
import { LenderMatrix } from "../../../../components/lender-matrix";
import { EvidenceDrawer } from "../../../../components/evidence-drawer";

export async function CatalogPreview({actorId,id}:{actorId:string;id:string}) {
  const matches = await catalogMatches(actorId,id);
  if (!matches.length) return null;
  return <section className="workspace-panel">
    <h2>Published catalog policy previews</h2>
    <p>Previews use available reviewed evidence. Credit approval and packaging follow the existing case workflow.</p>
    {matches.map(match=><article key={match.id}>
      <h3>{match.lender} · revision {match.revision}</h3>
      <p>{match.product} · {match.status}</p>
      <LenderMatrix label={match.lender+" preliminary rules"}>
        <thead><tr><th scope="col">Rule</th><th scope="col">Criteria</th><th scope="col">Observed</th><th scope="col">Result</th><th scope="col">Source</th></tr></thead>
        <tbody>{match.rules.map(({rule,observed,outcome,sources})=><tr key={rule.id}>
          <th scope="row">{rule.id} · {fields[rule.field].label}</th>
          <td>{rule.op} {rule.values.join(", ")} · {rule.type}</td>
          <td>{observed??"Unknown"}</td>
          <td>{outcome}<p>{rule.reason}</p></td>
          <td>{sources.length?<EvidenceDrawer title={match.lender+" "+rule.id}>
            {sources.map(source=><p key={source.factId}><a href={`/documents/${source.documentId}/pages/${source.page}`}>
              {source.key} · {source.period} · page {source.page}
            </a></p>)}
          </EvidenceDrawer>:"Reviewed source required"}</td>
        </tr>)}</tbody>
      </LenderMatrix>
      {!!match.documents.length&&<ul>{match.documents.map(doc=><li key={doc.type}>
        {({FINANCIALS:"Financial statements",BANK:"Bank statements",GST:"GST report",BUREAU:"Bureau evidence"})[doc.type]} · {doc.sources.length?"Reviewed source available":"Evidence required"}
      </li>)}</ul>}
    </article>)}
  </section>;
}
