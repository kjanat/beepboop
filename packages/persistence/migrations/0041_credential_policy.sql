ALTER TABLE credentials ADD COLUMN policy TEXT;

-- A rotation without a policy inherits the prior version, including writes
-- from a previous Worker during rollout.
CREATE TRIGGER credentials_inherit_policy
AFTER INSERT ON credentials WHEN NEW.active=1 AND NEW.policy IS NULL AND NEW.version>1
BEGIN
 UPDATE credentials SET policy=(
  SELECT policy FROM credentials
  WHERE alias=NEW.alias AND version<NEW.version ORDER BY version DESC LIMIT 1
 ) WHERE alias=NEW.alias AND version=NEW.version;
END;
