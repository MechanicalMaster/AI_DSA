import { randomUUID } from "node:crypto";
import { z } from "zod";
import type pg from "pg";
import { transaction } from "../cam/service";
import { release02Features } from "../release02/features";
import { WorkflowError } from "../../workflows/transition";
import { draftSchema } from "./rules";

export const catalogNames = ["Fictional Bank A","Fictional NBFC B"] as const;
const productTitle = "Inventory dealer finance";

async function adminIn(db:pg.Client,id:string) {
  if (!release02Features().LENDER_V2) throw new WorkflowError(404,"Lender catalog unavailable.");
  const actor = (await db.query("SELECT tenant_id FROM users WHERE id=$1 AND role='ADMIN' AND active FOR SHARE",[id])).rows[0];
  if (!actor) throw new WorkflowError(403,"Lender catalog admin access required.");
  return actor.tenant_id as string;
}

export async function lenderCatalog(actorId:string) {
  return transaction(async db => {
    const tenant = await adminIn(db,actorId);
    return (await db.query(`SELECT p.id,p.lender_name,p.product_name,
      COALESCE(jsonb_agg(jsonb_build_object('id',v.id,'revision',v.revision,'payload',v.payload,
       'published',q.published_at,'review',q.review_note) ORDER BY v.revision DESC)
        FILTER(WHERE v.id IS NOT NULL),'[]'::jsonb) AS versions
      FROM lender_catalog_products p LEFT JOIN lender_catalog_versions v ON v.product_id=p.id
      LEFT JOIN lender_catalog_publications q ON q.version_id=v.id
      WHERE p.tenant_id=$1 GROUP BY p.id ORDER BY p.lender_name`,[tenant])).rows;
  });
}

export async function saveLenderDraft(actorId:string,raw:unknown) {
  const input = z.object({ lender:z.enum(catalogNames), draft:draftSchema, expectedRevision:z.number().int().nonnegative() }).strict().parse(raw);
  return transaction(async db => {
    const tenant = await adminIn(db,actorId);
    await db.query(`INSERT INTO lender_catalog_products(id,tenant_id,lender_name,product_name)
      VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id,lender_name) DO NOTHING`,[randomUUID(),tenant,input.lender,productTitle]);
    const product = (await db.query(`SELECT id FROM lender_catalog_products WHERE tenant_id=$1 AND lender_name=$2 FOR UPDATE`,
      [tenant,input.lender])).rows[0];
    const latest = Number((await db.query("SELECT max(revision) AS n FROM lender_catalog_versions WHERE product_id=$1",[product.id])).rows[0].n ?? 0);
    if (latest!==input.expectedRevision) throw new WorkflowError(409,"A newer policy version exists. Refresh before editing.");
    const id = randomUUID();
    await db.query(`INSERT INTO lender_catalog_versions(id,product_id,tenant_id,revision,payload,created_by)
      VALUES($1,$2,$3,$4,$5,$6)`,[id,product.id,tenant,latest+1,input.draft,actorId]);
    return {id,revision:latest+1};
  });
}

export async function publishLenderDraft(actorId:string,raw:unknown) {
  const input = z.object({versionId:z.uuid(),review:z.string().trim().min(10).max(1000),confirmed:z.literal(true)}).strict().parse(raw);
  return transaction(async db => {
    const tenant = await adminIn(db,actorId);
    const version = (await db.query(`SELECT v.*,p.id AS product FROM lender_catalog_versions v
      JOIN lender_catalog_products p ON p.id=v.product_id WHERE v.id=$1 AND p.tenant_id=$2 FOR UPDATE OF p`,
    [input.versionId,tenant])).rows[0];
    if (!version) throw new WorkflowError(404,"Policy version unavailable.");
    const existing = (await db.query("SELECT id,review_note FROM lender_catalog_publications WHERE version_id=$1",[version.id])).rows[0];
    if (existing) {
      if(existing.review_note!==input.review) throw new WorkflowError(409,"Policy version is already published.");
      return {id:existing.id};
    }
    const latest = (await db.query("SELECT max(revision) AS n FROM lender_catalog_versions WHERE product_id=$1",[version.product])).rows[0].n;
    if (version.revision!==latest) throw new WorkflowError(409,"Publish the latest draft.");
    draftSchema.parse(version.payload);
    const id = randomUUID();
    await db.query(`INSERT INTO lender_catalog_publications(id,version_id,product_id,tenant_id,published_by,review_note)
      VALUES($1,$2,$3,$4,$5,$6)`,[id,version.id,version.product,tenant,actorId,input.review]);
    return {id};
  });
}
