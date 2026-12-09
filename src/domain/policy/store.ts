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
    // On a fresh database the seed runs after the catalog migration.
    const catalog = (await db.query("SELECT to_regclass('public.lender_catalog_products') AS available")).rows[0].available;
    if (catalog && policy.lender==="Fictional Bank A" && policy.product==="Inventory dealer finance") {
      await db.query(`WITH product AS (
        INSERT INTO lender_catalog_products(id,tenant_id,lender_name,product_name)
        VALUES ('f0000000-0000-4000-8000-000000000001','c0ed1700-0000-4000-8000-000000000001',$1,$2)
        ON CONFLICT DO NOTHING
      ), version AS (
        INSERT INTO lender_catalog_versions(id,product_id,tenant_id,revision,payload,created_at,legacy_policy_id)
        SELECT id,'f0000000-0000-4000-8000-000000000001','c0ed1700-0000-4000-8000-000000000001',
          version,jsonb_build_object('terms',terms_json,'rules',rules_json,'legacy',true),published_at,id
        FROM policies WHERE lender_name=$1 AND product=$2 AND version=$3
        ON CONFLICT DO NOTHING RETURNING id,product_id,tenant_id,created_at
      )
      INSERT INTO lender_catalog_publications(id,version_id,product_id,tenant_id,review_note,published_at)
      SELECT id,id,product_id,tenant_id,'Archived legacy policy publication',created_at FROM version`,
      [policy.lender,policy.product,policy.version]);
    }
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
