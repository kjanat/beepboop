-- Version history moves with a credential. Remember each vacated name so an
-- outstanding edit cannot apply to a different credential at the same version.
CREATE TABLE credential_alias_generations (
 alias TEXT PRIMARY KEY NOT NULL,
 generation TEXT NOT NULL
);
