ALTER TABLE documents ADD COLUMN parent_id uuid, ADD COLUMN first_page integer, ADD COLUMN last_page integer;
ALTER TABLE documents ADD CONSTRAINT documents_parent_fk
 FOREIGN KEY(parent_id,application_id) REFERENCES documents(id,application_id);
ALTER TABLE documents ADD CONSTRAINT documents_range_shape CHECK (
  (parent_id IS NULL AND first_page IS NULL AND last_page IS NULL)
  OR (parent_id IS NOT NULL AND parent_id<>id AND first_page IS NOT NULL AND last_page IS NOT NULL
      AND first_page BETWEEN 1 AND 100 AND last_page BETWEEN first_page AND 100
      AND page_count IS NOT NULL AND page_count=last_page-first_page+1 AND replaces_id IS NULL
      AND type IN ('FINANCIALS','BANK','GST'))
);
ALTER TABLE documents DROP CONSTRAINT documents_object_key_key, DROP CONSTRAINT documents_application_id_sha256_key;
CREATE UNIQUE INDEX documents_source_object_key ON documents(object_key) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX documents_source_application_hash ON documents(application_id,sha256) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX documents_parent_first_page ON documents(parent_id,first_page) WHERE parent_id IS NOT NULL;

CREATE FUNCTION guard_document_range() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source documents%ROWTYPE;
BEGIN
  IF TG_OP='UPDATE' AND (NEW.application_id,NEW.sha256,NEW.object_key,NEW.replaces_id) IS DISTINCT FROM
                         (OLD.application_id,OLD.sha256,OLD.object_key,OLD.replaces_id) THEN
    RAISE EXCEPTION 'Document source is immutable';
  END IF;
  IF TG_OP='UPDATE' AND OLD.type='COMPOSITE'
     AND (NEW.type,NEW.status,NEW.page_count) IS DISTINCT FROM (OLD.type,OLD.status,OLD.page_count) THEN
    RAISE EXCEPTION 'Scanned composite source is immutable';
  END IF;
  IF TG_OP='UPDATE' AND (NEW.parent_id,NEW.first_page,NEW.last_page) IS DISTINCT FROM
                         (OLD.parent_id,OLD.first_page,OLD.last_page) THEN
    RAISE EXCEPTION 'Document range is immutable';
  END IF;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT * INTO source FROM documents WHERE id=NEW.parent_id AND application_id=NEW.application_id FOR UPDATE;
    IF NOT FOUND OR source.parent_id IS NOT NULL OR source.status<>'READY' OR source.type<>'COMPOSITE'
       OR NEW.status<>'READY' OR NEW.sha256<>source.sha256 OR NEW.object_key<>source.object_key
       OR source.page_count IS NULL OR NEW.last_page>source.page_count
       OR EXISTS (SELECT 1 FROM documents d WHERE d.parent_id=source.id AND d.id<>NEW.id
          AND d.first_page<=NEW.last_page AND d.last_page>=NEW.first_page) THEN
      RAISE EXCEPTION 'Document range requires a matching scanned source and exclusive pages';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER documents_range_guard BEFORE INSERT OR UPDATE ON documents
 FOR EACH ROW EXECUTE FUNCTION guard_document_range();
