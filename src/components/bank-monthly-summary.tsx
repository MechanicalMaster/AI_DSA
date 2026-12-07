import type { BankSummary } from "../domain/banking/read";
const money=(v:string)=>{const [whole,cents="00"]=v.split(".");return whole.replace(/\B(?=(\d{3})+(?!\d))/g,",")+"."+cents;};
export function BankMonthlySummary({summaries,sources=false}:{summaries:BankSummary[];sources?:boolean}) {
 if(!summaries.length)return null;
 return <section aria-label="Aggregated banking values">
  <h2>Monthly bank aggregation</h2>
  <p>Calculated from posted transactions · INR. Credits are money received, not sales revenue. These totals enter underwriting only after analyst selection.</p>
  <p>Review transfers, new borrowing and existing debt service before confirming the cash basis. Negative OD balances are not available cash; the existing underwriting checks still apply.</p>
  {summaries.map(summary=><div key={summary.documentId}>
   <p>{summary.mode==="live"?"Live model transcription":"Recorded replay transcription"} · Server-calculated totals</p>
   <div className="bank-monthly-scroll" role="region" aria-label="Scrollable monthly banking table" tabIndex={0}><table><caption>Monthly totals from bank statement</caption><thead><tr>{["Month","Transactions","Opening","Credits received","Debits paid","Net movement","Closing","Coverage"].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{summary.months.map(row=><tr key={row.month}><th scope="row">{sources&&row.pages.length?<a href={`/documents/${summary.documentId}/pages/${row.pages[0]}`}>{row.month}</a>:row.month}</th><td>{row.transactionCount}</td>{[row.opening,row.credits,row.debits,row.net,row.closing].map((v,i)=><td key={i}>{money(v)}</td>)}<td>{row.complete?"Full month":"Partial - excluded"}</td></tr>)}</tbody>
   </table></div>
  </div>)}
 </section>;
}
