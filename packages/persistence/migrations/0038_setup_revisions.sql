CREATE TABLE setup_revisions (
 repository_id INTEGER NOT NULL,
 revision TEXT NOT NULL,
 document TEXT NOT NULL,
 PRIMARY KEY (repository_id, revision)
) WITHOUT ROWID;
