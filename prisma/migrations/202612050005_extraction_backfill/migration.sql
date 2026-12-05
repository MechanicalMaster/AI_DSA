-- Preserve pre-T05 scanned uploads and enqueue extraction exactly once.
INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,causation_id,payload,idempotency_key)
SELECT gen_random_uuid(), d.application_id, e.actor_id, 'document.ready', e.correlation_id, e.id,
 jsonb_build_object('schemaVersion',1,'documentId',d.id), 'ready/' || d.id
FROM documents d
JOIN workflow_events e ON e.application_id=d.application_id AND e.type='document.uploaded'
 AND e.payload->>'documentId'=d.id::text
WHERE d.status='READY' AND d.extraction_status='PENDING'
ON CONFLICT(idempotency_key) DO NOTHING;

INSERT INTO jobs(id,event_id,type,payload,idempotency_key)
SELECT gen_random_uuid(),e.id,'document.extract',e.payload,e.idempotency_key
FROM workflow_events e JOIN documents d ON e.payload->>'documentId'=d.id::text
WHERE e.type='document.ready' AND d.status='READY' AND d.extraction_status='PENDING'
ON CONFLICT(idempotency_key) DO NOTHING;
