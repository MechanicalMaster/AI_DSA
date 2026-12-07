import { database } from "../../../../server/db";
import {
  CaseContext,
  MetricCard,
  MoneyValue,
} from "../../../../components/case-workspace";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../../../generated/prisma/client";
import { staffFromTicket } from "../../../../server/staff";
import { visibleCase } from "../../../../domain/applications/cases";
import { currentFinancials } from "../../../../domain/financials/snapshots";
import { calculateFinancials } from "../../../../domain/financials/engine";
import { confirmAssumptions, recompute } from "./actions";

const titles: Record<string, string> = {
  revenue_growth: "Revenue growth",
  ebitda_margin: "EBITDA margin",
  current_ratio: "Current ratio",
  debt_equity: "Debt / equity",
  interest_coverage: "EBIT interest coverage",
};
const formulas: Record<string, string> = {
  revenue_growth: "(current revenue − prior revenue) / prior revenue",
  ebitda_margin: "EBITDA / revenue",
  current_ratio: "Current assets / current liabilities",
  debt_equity: "(CC outstanding + long-term debt) / equity",
  interest_coverage: "EBIT / interest",
};

export default async function Financials({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const app = await visibleCase(staff.id, (await params).id);
  if (!app) notFound();
  const { input, snapshot } = await currentFinancials(app.id);
  const selectedSources=input.facts.length?await database().facts.findMany({where:{application_id:app.id,id:{in:input.facts.map(f=>f.factId)}},select:{id:true,supersedes_id:true,value_json:true}}):[];
  const sourceProvenance=new Map(selectedSources.map(f=>[f.id,f]));
  const result =
    snapshot?.result ??
    calculateFinancials({ facts: input.facts, assumptions: input.assumptions });
  const source = (key: string, period: string | null, value: string | null) => {
    const fact = input.facts.find((f) => f.key === key && f.period === period);
    const provenance=fact?sourceProvenance.get(fact.factId):undefined;
    const calculated=Boolean((provenance?.value_json as {derivation?:{method:string}}|undefined)?.derivation?.method);
    return fact ? (
      <a href={calculated&&provenance?.supersedes_id?"/applications/"+app.id+"#fact-"+provenance.supersedes_id:"/documents/" + fact.documentId + "/pages/" + fact.page}>
        {value ?? "Unknown"}{calculated?" (calculated)":""}
      </a>
    ) : (
      (value ?? "Unknown")
    );
  };
  const ratioSources: Record<string, [string, string | null][]> = {
    revenue_growth: [
      ["revenue", result.priorPeriod],
      ["revenue", result.currentPeriod],
    ],
    ebitda_margin: [
      ["ebitda", result.currentPeriod],
      ["revenue", result.currentPeriod],
    ],
    current_ratio: [
      ["current_assets", result.currentPeriod],
      ["current_liabilities", result.currentPeriod],
    ],
    debt_equity: [
      ["cc_outstanding", result.currentPeriod],
      ["long_term_debt", result.currentPeriod],
      ["equity", result.currentPeriod],
    ],
    interest_coverage: [
      ["ebit", result.currentPeriod],
      ["interest", result.currentPeriod],
    ],
  };
  const assumption = input.assumptions;
  const status = (await searchParams).status;
  return (
    <main className="financial-workspace">
      <CaseContext
        id={app.id}
        name={app.borrowers.display_name}
        state={app.state}
      />
      <a href={"/applications/" + app.id}>Application detail</a>
      <h1>Financial workbench</h1>
      <p>
        {app.borrowers.display_name} · {app.state}
      </p>
      <p>
        {snapshot
          ? "Saved analysis " + snapshot.id
          : "Current input preview · snapshot pending"}{" "}
        · {result.calculationVersion}
      </p>
      <p>
        Source runs:{" "}
        {[...new Set(input.facts.map((f) => f.sourceMode))]
          .map(
            (mode) =>
              ({
                replay: "recorded replay",
                live: "live model",
                unknown: "unrecorded source",
              })[mode],
          )
          .join(", ") || "awaiting reviewed facts"}
        .
      </p>
      <p>
        Account labels are mapped to the financial spread. Missing subtotals are calculated from complete source components, never guessed. Only analyst-selected facts are used. Amounts are INR and ratios are
        fractions or multiples.
      </p>
      {status === "failed" && (
        <p role="alert">
          Could not save. Check the inputs and analyst assignment, then refresh
          the case version.
        </p>
      )}
      {status === "queued" && (
        <p role="status">Analysis queued. Refresh after the worker finishes.</p>
      )}
      <form action={recompute}>
        <input type="hidden" name="applicationId" value={app.id} />
        <button>Recalculate</button>
      </form>
      <p>
        <a href={"/applications/" + app.id + "/financials"}>Refresh analysis</a>
      </p>

      <div className="metrics-grid">
        <MetricCard
          label="Reviewed revenue · INR"
          value={
            <MoneyValue
              value={result.spread.find((r) => r.key === "revenue")?.current}
            />
          }
          detail={
            (snapshot ? "Saved analysis · " : "Input preview · ") +
            (result.currentPeriod ?? "Period unknown")
          }
        />
        <MetricCard
          label="Requested amount · INR"
          value={<MoneyValue value={result.recommendation.requested} />}
          detail={
            snapshot
              ? "Current saved analysis"
              : "Input preview · snapshot pending"
          }
        />
        <MetricCard
          label="Indicative finance · INR"
          value={<MoneyValue value={result.recommendation.amount} />}
          detail={result.recommendation.decision.replaceAll("_", " ")}
        />
        <MetricCard
          label="Minimum projected cash · INR"
          value={<MoneyValue value={result.recommendation.minimumCash} />}
          detail="180-day base forecast · analyst review required"
        />
      </div>
      <section className="workspace-panel">
        <h2>Forecast assumptions</h2>
        {staff.role === "ANALYST" && app.analyst_id === staff.id ? (
          <form action={confirmAssumptions}>
            <input type="hidden" name="applicationId" value={app.id} />
            <input type="hidden" name="expectedVersion" value={app.version} />
            <input type="hidden" name="requestId" value={randomUUID()} />
            <p>
              <label>
                Financial as-of date{" "}
                <input
                  type="date"
                  name="asOf"
                  defaultValue={assumption?.asOf ?? "2026-04-01"}
                  required
                />
              </label>{" "}
              Use the first day of a month.
            </p>
            <p>
              <label>
                Minimum reserve (INR){" "}
                <input
                  name="minimumReserve"
                  inputMode="decimal"
                  defaultValue={assumption?.minimumReserve ?? "600000.00"}
                  required
                />
              </label>
            </p>
            <p>
              <label>
                <input
                  type="checkbox"
                  name="cashBasisVerified"
                  defaultChecked={assumption?.cashBasisVerified ?? false}
                />{" "}
                Reviewed bank movements exclude internal transfers and new
                funding, and include existing debt service
              </label>
            </p>
            <p>
              <label>
                <input
                  type="checkbox"
                  name="headroomVerified"
                  defaultChecked={assumption?.headroomVerified ?? false}
                />{" "}
                Reviewed the CC limit, outstanding and accessible undrawn
                headroom
              </label>
            </p>
            <p>
              <label>
                <input
                  type="checkbox"
                  name="inventoryPurposeVerified"
                  defaultChecked={assumption?.inventoryPurposeVerified ?? false}
                />{" "}
                Confirmed inventory funding purpose
              </label>
            </p>
            <p>
              <label>
                Assumption review note{" "}
                <textarea
                  name="reviewNote"
                  maxLength={2000}
                  defaultValue={assumption?.reviewNote ?? ""}
                  required
                />
              </label>
            </p>
            <button>Confirm assumptions</button>
          </form>
        ) : (
          <p>
            {assumption
              ? "As of " +
                assumption.asOf +
                ", reserve INR " +
                assumption.minimumReserve +
                ". " +
                assumption.reviewNote
              : "Awaiting the assigned analyst's confirmation."}
          </p>
        )}
        <p>
          Six 30-day buckets repeat the prior year's matching calendar-month net
          movements. The baseline adds no proposed funding and includes no
          second deduction for debt service already in debits.
        </p>
      </section>
      <section className="workspace-panel">
        <h2>Financial spread</h2>
        <table
          tabIndex={0}
          className="numeric-table"
          aria-label="Financial spread"
        >
          <caption>INR · selected values</caption>
          <thead>
            <tr>
              <th>Metric</th>
              <th>{result.priorPeriod ?? "Prior FY"}</th>
              <th>{result.currentPeriod ?? "Current FY"}</th>
            </tr>
          </thead>
          <tbody>
            {result.spread.map((row) => (
              <tr key={row.key}>
                <th>{row.key.replaceAll("_", " ")}</th>
                <td>{source(row.key, result.priorPeriod, row.prior)}</td>
                <td>{source(row.key, result.currentPeriod, row.current)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="workspace-panel">
        <h2>Five ratios</h2>
        <table
          tabIndex={0}
          className="ratio-table"
          aria-label="Five financial ratios"
        >
          <thead>
            <tr>
              <th>Ratio</th>
              <th>Definition</th>
              <th>Value</th>
              <th>Source inputs</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(result.ratios).map(([key, value]) => (
              <tr key={key}>
                <th>{titles[key]}</th>
                <td>{formulas[key]}</td>
                <td>
                  {value === null
                    ? "Unknown"
                    : ["revenue_growth", "ebitda_margin"].includes(key)
                      ? new Prisma.Decimal(value).mul(100).toFixed(6) + "%"
                      : value + "×"}
                </td>
                <td>
                  {ratioSources[key].map(([field, period]) => (
                    <span key={field + "/" + period}>
                      {field} {period}{" "}
                      {source(
                        field,
                        period,
                        input.facts.find(
                          (f) => f.key === field && f.period === period,
                        )?.value ?? null,
                      )}
                      <br />
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="workspace-panel">
        <h2>Historical monthly cash</h2>
        <table
          tabIndex={0}
          className="numeric-table"
          aria-label="Historical monthly cash"
        >
          <caption>INR · opening + credits − debits = closing</caption>
          <thead>
            <tr>
              <th>Month</th>
              <th>Opening</th>
              <th>Credits</th>
              <th>Debits</th>
              <th>Net</th>
              <th>Closing</th>
              <th>Validation</th>
            </tr>
          </thead>
          <tbody>
            {result.history.map((row) => (
              <tr key={row.month}>
                <th>{row.month}</th>
                <td>{source("bank_opening", row.month, row.opening)}</td>
                <td>{source("bank_credits", row.month, row.credits)}</td>
                <td>{source("bank_debits", row.month, row.debits)}</td>
                <td>{row.net ?? "Unknown"}</td>
                <td>{source("bank_closing", row.month, row.closing)}</td>
                <td>{row.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="workspace-panel">
        <h2>180-day base forecast</h2>
        <p>
          Financial as of {result.asOf ?? "Unknown"}. Opening cash INR{" "}
          {source(
            "cash",
            result.currentPeriod,
            input.facts.find(
              (f) => f.key === "cash" && f.period === result.currentPeriod,
            )?.value ?? null,
          )}
          .
        </p>
        <table
          tabIndex={0}
          className="numeric-table"
          aria-label="180-day base forecast"
        >
          <caption>INR · historical proxy</caption>
          <thead>
            <tr>
              <th>Bucket end</th>
              <th>Prior-year source month</th>
              <th>Net movement</th>
              <th>Closing cash</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {result.forecast.map((row) => (
              <tr key={row.day}>
                <th>Day {row.day}</th>
                <td>{row.sourceMonth ?? "Unknown"}</td>
                <td>{row.net ?? "Unknown"}</td>
                <td>{row.closing ?? "Unknown"}</td>
                <td>
                  {source("bank_credits", row.sourceMonth, "Credits")} /{" "}
                  {source("bank_debits", row.sourceMonth, "Debits")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="workspace-panel">
        <h2>Indicative funding requirement</h2>
        <dl>
          <dt>Minimum projected cash</dt>
          <dd>{result.recommendation.minimumCash ?? "Unknown"}</dd>
          <dt>Reserve assumption</dt>
          <dd>{result.recommendation.reserve ?? "Unknown"}</dd>
          <dt>Reviewed available headroom</dt>
          <dd>
            {source("cc_headroom", "CURRENT", result.recommendation.headroom)}
          </dd>
          <dt>Incremental gap, max(0, reserve − minimum cash − headroom)</dt>
          <dd>{result.recommendation.rawGap ?? "Unknown"}</dd>
          <dt>Gap rounded up to the next lakh</dt>
          <dd>{result.recommendation.roundedGap ?? "Unknown"}</dd>
          <dt>Requested amount</dt>
          <dd>
            {source(
              "requested_amount",
              "CURRENT",
              result.recommendation.requested,
            )}
          </dd>
          <dt>Recommendation</dt>
          <dd>
            {
              {
                HOLD: "Hold for review",
                NO_INCREMENTAL_FINANCE: "No incremental finance",
                INDICATIVE_INVENTORY_FINANCE: "Indicative inventory finance",
              }[result.recommendation.decision]
            }
          </dd>
          <dt>Indicative amount</dt>
          <dd>{result.recommendation.amount ?? "Unknown"}</dd>
        </dl>
        <p>
          The historical proxy requires analyst review of cash recovery,
          duration, repayment source and proposed facility costs. It does not
          establish affordability or lender eligibility.
        </p>
      </section>
      <section className="workspace-panel">
        <h2>Input checks</h2>
        {result.issues.length ? (
          <ul>
            {result.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        ) : (
          <p>Required financial inputs reconcile for this calculation.</p>
        )}
        <table tabIndex={0} aria-label="Statement validation">
          <thead>
            <tr>
              <th>Period</th>
              <th>Statement check</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {result.tieOuts.map((check) => (
              <tr key={check.period + check.check}>
                <td>{check.period}</td>
                <td>{check.check}</td>
                <td>{check.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
