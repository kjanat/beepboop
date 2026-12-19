CREATE INDEX executions_successful_target ON executions(
 repository_id,
 (CASE WHEN json_valid(document) THEN json_extract(document,'$.stream') END),
 (CASE WHEN json_valid(document) THEN json_extract(document,'$.operation') END),
 (CASE WHEN json_valid(document) THEN json_extract(document,'$.version') END),
 (CASE WHEN json_valid(document) THEN json_extract(document,'$.createdAt') END)
) WHERE state='succeeded';
