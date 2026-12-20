CREATE TABLE workflow_grants (
 id TEXT PRIMARY KEY NOT NULL,
 -- Registry permissions have no alias and always belong to one repository.
 alias TEXT,
 owner_id INTEGER NOT NULL,
 repository_id INTEGER,
 document TEXT NOT NULL,
 CHECK (alias IS NOT NULL OR repository_id IS NOT NULL)
);

CREATE INDEX workflow_grants_scope ON workflow_grants(owner_id,alias,repository_id);

-- The two kinds of grant share the same revocation and audit identifiers.
CREATE TRIGGER workflow_grants_distinct_id BEFORE INSERT ON workflow_grants
WHEN EXISTS (SELECT 1 FROM grants WHERE id=NEW.id)
BEGIN
 SELECT RAISE(ABORT,'Grant ID already in use');
END;

CREATE TRIGGER grants_distinct_id BEFORE INSERT ON grants
WHEN EXISTS (SELECT 1 FROM workflow_grants WHERE id=NEW.id)
BEGIN
 SELECT RAISE(ABORT,'Grant ID already in use');
END;
