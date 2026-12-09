CREATE TABLE lender_catalog_products (
 id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL,
 lender_name text NOT NULL,
 product_name text NOT NULL,
 UNIQUE(tenant_id,lender_name),
 UNIQUE(id,tenant_id)
);
CREATE TABLE lender_catalog_versions (
 id uuid PRIMARY KEY,
 product_id uuid NOT NULL,
 tenant_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 payload jsonb NOT NULL,
 created_by uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 legacy_policy_id uuid UNIQUE REFERENCES policies(id),
 FOREIGN KEY(product_id,tenant_id) REFERENCES lender_catalog_products(id,tenant_id),
 UNIQUE(product_id,revision),
 UNIQUE(id,product_id,tenant_id)
);
CREATE TABLE lender_catalog_publications (
 id uuid PRIMARY KEY,
 version_id uuid NOT NULL UNIQUE,
 product_id uuid NOT NULL,
 tenant_id uuid NOT NULL,
 published_by uuid REFERENCES users(id),
 review_note text NOT NULL,
 UNIQUE(version_id,product_id,tenant_id),
 published_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(version_id,product_id,tenant_id) REFERENCES lender_catalog_versions(id,product_id,tenant_id)
);
CREATE TRIGGER immutable_lender_product BEFORE UPDATE OR DELETE ON lender_catalog_products
 FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TRIGGER immutable_lender_version BEFORE UPDATE OR DELETE ON lender_catalog_versions
 FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TRIGGER immutable_lender_publication BEFORE UPDATE OR DELETE ON lender_catalog_publications
 FOR EACH ROW EXECUTE FUNCTION immutable_history();

-- The VS-01 demo policy is global. Map only its explicit synthetic tenant and product.
-- Existing policy, evaluation, CAM, and submission rows stay authoritative.
INSERT INTO lender_catalog_products(id,tenant_id,lender_name,product_name)
 SELECT 'f0000000-0000-4000-8000-000000000001','c0ed1700-0000-4000-8000-000000000001',
  'Fictional Bank A','Inventory dealer finance'
 WHERE EXISTS(SELECT 1 FROM policies WHERE lender_name='Fictional Bank A' AND product='Inventory dealer finance')
 ON CONFLICT DO NOTHING;
INSERT INTO lender_catalog_versions(id,product_id,tenant_id,revision,payload,created_at,legacy_policy_id)
 SELECT id,'f0000000-0000-4000-8000-000000000001','c0ed1700-0000-4000-8000-000000000001',
  version,jsonb_build_object('terms',terms_json,'rules',rules_json,'legacy',true),published_at,id
 FROM policies WHERE lender_name='Fictional Bank A' AND product='Inventory dealer finance'
 ON CONFLICT DO NOTHING;
INSERT INTO lender_catalog_publications(id,version_id,product_id,tenant_id,review_note,published_at)
 SELECT id,id,product_id,tenant_id,'Archived legacy policy publication',created_at
 FROM lender_catalog_versions WHERE legacy_policy_id IS NOT NULL;
