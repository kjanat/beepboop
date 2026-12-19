ALTER TABLE executions ADD COLUMN attempt TEXT;

-- A previous Worker can still update the document during rollout.
CREATE TRIGGER executions_attempt_changed
AFTER UPDATE OF document,revision,repository_id ON executions
WHEN NEW.attempt IS NOT NULL AND NEW.attempt IS OLD.attempt AND (
 NEW.document IS NOT OLD.document OR NEW.repository_id IS NOT OLD.repository_id OR NEW.revision IS NOT OLD.revision
)
BEGIN
 UPDATE executions SET attempt=NULL WHERE id=NEW.id;
END;

CREATE INDEX executions_attempt_pending ON executions(id)
 WHERE NOT (state_version IS NOT NULL AND attempt IS NOT NULL);
CREATE INDEX executions_attempt_pending_repository ON executions(repository_id,id)
 WHERE NOT (state_version IS NOT NULL AND attempt IS NOT NULL);

CREATE INDEX executions_attempt_order ON executions(
 json_extract(attempt,'$.target'), json_extract(attempt,'$.at') DESC,
 json_extract(attempt,'$.run') DESC, json_extract(attempt,'$.created') DESC, id DESC
);
CREATE INDEX executions_observed_workflow ON executions(
 json_extract(attempt,'$.target'), json_extract(attempt,'$.run') DESC,
 json_extract(attempt,'$.created') DESC, id DESC
) WHERE json_extract(attempt,'$.workflow')=1 AND json_extract(attempt,'$.run')>0;
CREATE INDEX executions_attempt_scope ON executions(
 json_extract(attempt,'$.scope'), json_extract(attempt,'$.wholeScope') DESC, json_extract(attempt,'$.receipt')
)
 WHERE json_extract(attempt,'$.scope') IS NOT NULL;
