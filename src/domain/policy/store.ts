import { readFile } from "node:fs/promises";
import { randomUUID,createHash } from "node:crypto";
import pg from "pg";
import { policySchema,policyInputs,evaluatePolicy } from "./engine";
import { FinancialInput,FinancialResult } from "../financials/engine";
import { jobConnection } from "../../workflows/document-jobs";

export async function seedPolicy() {
  const policy=policySchema.parse(JSON.parse(await readFile(new URL("../../../fixtures/shree-electricals/lender-policy.json",import.meta.url),"utf8")));
  const hash=createHash("sha256").update(JSON.stringify(policy)).digest("hex");
  const db=await jobConnection();
  try {
    await db.query(`INSERT INTO policies(id,lender_name,product,version,rules_json,terms_json,currency,content_hash)
      VALUES($1,$2,$3,$4,$5,$6,'INR',$7) ON CONFLICT(lender_name,product,version) DO NOTHING`,
      [randomUUID(),policy.lender,policy.product,policy.version,JSON.stringify(policy.rules),policy.terms,hash]);
    const existing=(await db.query("SELECT content_hash FROM policies WHERE lender_name=$1 AND product=$2 AND version=$3",[policy.lender,policy.product,policy.version])).rows[0];
    if(existing.content_hash!==hash) throw new Error("Published policy version has different content.");
  } finally {await db.end();}
}

export async function evaluateCurrentPolicy(db:pg.Client,applicationId:string,analysisId:string,input:FinancialInput,metrics:Omit<FinancialResult,"forecast">) {
  const published=(await db.query("SELECT * FROM policies ORDER BY version DESC,published_at DESC LIMIT 1")).rows[0];
  if(!published) return;
  const policy=policySchema.parse({lender:published.lender_name,product:published.product,version:published.version,
    currency:published.currency,terms:published.terms_json,rules:published.rules_json});
  const inputs=policyInputs(input,metrics),result=evaluatePolicy(policy,inputs);
  await db.query(`INSERT INTO evaluations(id,application_id,analysis_id,policy_id,results_json,inputs_json,decision)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(analysis_id,policy_id) DO NOTHING`,
    [randomUUID(),applicationId,analysisId,published.id,result,inputs,result.decision]);
  const saved=(await db.query("SELECT decision FROM evaluations WHERE analysis_id=$1 AND policy_id=$2",[analysisId,published.id])).rows[0];
  if(saved.decision==="FAIL") await db.query(`UPDATE applications SET state='HOLD',version=version+1
    WHERE id=$1 AND state NOT IN ('HOLD','REJECTED','SUBMITTED')`,[applicationId]);
}
