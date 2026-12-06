CREATE FUNCTION voice_lead_tenant_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.lead_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM leads WHERE id=NEW.lead_id AND tenant_id=NEW.tenant_id) THEN RAISE EXCEPTION 'Lead/application tenant mismatch'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER application_lead_tenant BEFORE INSERT OR UPDATE OF lead_id,tenant_id ON applications FOR EACH ROW EXECUTE FUNCTION voice_lead_tenant_guard();
CREATE FUNCTION voice_call_binding_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM leads l JOIN users u ON u.tenant_id=l.tenant_id WHERE l.id=NEW.lead_id AND u.id=NEW.actor_id) THEN RAISE EXCEPTION 'Call actor/lead mismatch'; END IF;
 IF NEW.application_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM applications WHERE id=NEW.application_id AND lead_id=NEW.lead_id) THEN RAISE EXCEPTION 'Call/application mismatch'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER voice_call_binding BEFORE INSERT OR UPDATE OF lead_id,actor_id,application_id ON voice_calls FOR EACH ROW EXECUTE FUNCTION voice_call_binding_guard();
