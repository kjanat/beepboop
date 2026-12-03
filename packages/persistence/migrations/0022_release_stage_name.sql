WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM repositories d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey, p.fullkey AS parent_path,
  CASE WHEN n.type = 'object' THEN CASE n.key WHEN 'promote' THEN 'release' ELSE 'observe-release' END END AS renamed_key,
  CASE n.atom
   WHEN 'promote' THEN 'release'
   WHEN 'release' THEN 'observe-release'
   WHEN 'refs:promote' THEN 'refs:release'
   WHEN 'refs:release' THEN 'refs:observe-release'
  END AS replaced_atom,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.type = 'object', n.id) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 LEFT JOIN nodes g ON g.row_key = n.row_key AND g.id = p.parent
 WHERE (n.type = 'object' AND n.key = 'promote' AND g.key = 'streams')
  OR (n.type = 'object' AND n.key = 'release' AND p.key = 'workflows')
  OR (n.type = 'text' AND n.atom IN ('refs:promote', 'refs:release'))
  OR (n.type = 'text' AND n.atom IN ('promote', 'release') AND (
   n.key = 'operation' OR p.key = 'needs' OR (n.key IN ('id', 'name') AND g.key IN ('operations', 'observe'))
  ))
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM repositories d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, CASE
  WHEN e.renamed_key IS NULL THEN json_replace(f.document, e.fullkey, e.replaced_atom)
  ELSE json_remove(
   json_set(f.document, e.parent_path || '."' || e.renamed_key || '"', json(json_extract(f.document, e.fullkey))),
   e.fullkey
  )
 END
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE repositories SET document = (SELECT f.document FROM folded f WHERE f.row_key = repositories.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM executions d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey, p.fullkey AS parent_path,
  CASE WHEN n.type = 'object' THEN CASE n.key WHEN 'promote' THEN 'release' ELSE 'observe-release' END END AS renamed_key,
  CASE n.atom
   WHEN 'promote' THEN 'release'
   WHEN 'release' THEN 'observe-release'
   WHEN 'refs:promote' THEN 'refs:release'
   WHEN 'refs:release' THEN 'refs:observe-release'
  END AS replaced_atom,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.type = 'object', n.id) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 LEFT JOIN nodes g ON g.row_key = n.row_key AND g.id = p.parent
 WHERE (n.type = 'object' AND n.key = 'promote' AND g.key = 'streams')
  OR (n.type = 'object' AND n.key = 'release' AND p.key = 'workflows')
  OR (n.type = 'text' AND n.atom IN ('refs:promote', 'refs:release'))
  OR (n.type = 'text' AND n.atom IN ('promote', 'release') AND (
   n.key = 'operation' OR p.key = 'needs' OR (n.key IN ('id', 'name') AND g.key IN ('operations', 'observe'))
  ))
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM executions d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, CASE
  WHEN e.renamed_key IS NULL THEN json_replace(f.document, e.fullkey, e.replaced_atom)
  ELSE json_remove(
   json_set(f.document, e.parent_path || '."' || e.renamed_key || '"', json(json_extract(f.document, e.fullkey))),
   e.fullkey
  )
 END
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE executions SET document = (SELECT f.document FROM folded f WHERE f.row_key = executions.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.repository_id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM onboarding d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey, p.fullkey AS parent_path,
  CASE WHEN n.type = 'object' THEN CASE n.key WHEN 'promote' THEN 'release' ELSE 'observe-release' END END AS renamed_key,
  CASE n.atom
   WHEN 'promote' THEN 'release'
   WHEN 'release' THEN 'observe-release'
   WHEN 'refs:promote' THEN 'refs:release'
   WHEN 'refs:release' THEN 'refs:observe-release'
  END AS replaced_atom,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.type = 'object', n.id) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 LEFT JOIN nodes g ON g.row_key = n.row_key AND g.id = p.parent
 WHERE (n.type = 'object' AND n.key = 'promote' AND g.key = 'streams')
  OR (n.type = 'object' AND n.key = 'release' AND p.key = 'workflows')
  OR (n.type = 'text' AND n.atom IN ('refs:promote', 'refs:release'))
  OR (n.type = 'text' AND n.atom IN ('promote', 'release') AND (
   n.key = 'operation' OR p.key = 'needs' OR (n.key IN ('id', 'name') AND g.key IN ('operations', 'observe'))
  ))
),
folded(row_key, step, document) AS (
 SELECT d.repository_id, 0, d.document FROM onboarding d WHERE d.repository_id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, CASE
  WHEN e.renamed_key IS NULL THEN json_replace(f.document, e.fullkey, e.replaced_atom)
  ELSE json_remove(
   json_set(f.document, e.parent_path || '."' || e.renamed_key || '"', json(json_extract(f.document, e.fullkey))),
   e.fullkey
  )
 END
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE onboarding SET document = (SELECT f.document FROM folded f WHERE f.row_key = onboarding.repository_id ORDER BY f.step DESC LIMIT 1)
WHERE repository_id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM subscription_deliveries d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey, p.fullkey AS parent_path,
  CASE WHEN n.type = 'object' THEN CASE n.key WHEN 'promote' THEN 'release' ELSE 'observe-release' END END AS renamed_key,
  CASE n.atom
   WHEN 'promote' THEN 'release'
   WHEN 'release' THEN 'observe-release'
   WHEN 'refs:promote' THEN 'refs:release'
   WHEN 'refs:release' THEN 'refs:observe-release'
  END AS replaced_atom,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.type = 'object', n.id) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 LEFT JOIN nodes g ON g.row_key = n.row_key AND g.id = p.parent
 WHERE (n.type = 'object' AND n.key = 'promote' AND g.key = 'streams')
  OR (n.type = 'object' AND n.key = 'release' AND p.key = 'workflows')
  OR (n.type = 'text' AND n.atom IN ('refs:promote', 'refs:release'))
  OR (n.type = 'text' AND n.atom IN ('promote', 'release') AND (
   n.key = 'operation' OR p.key = 'needs' OR (n.key IN ('id', 'name') AND g.key IN ('operations', 'observe'))
  ))
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM subscription_deliveries d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, CASE
  WHEN e.renamed_key IS NULL THEN json_replace(f.document, e.fullkey, e.replaced_atom)
  ELSE json_remove(
   json_set(f.document, e.parent_path || '."' || e.renamed_key || '"', json(json_extract(f.document, e.fullkey))),
   e.fullkey
  )
 END
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE subscription_deliveries SET document = (SELECT f.document FROM folded f WHERE f.row_key = subscription_deliveries.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

UPDATE audit SET action = 'release.publish' WHERE action = 'promotion.approve';
UPDATE audit SET action = 'release.' || substr(action, length('promotion.') + 1) WHERE action LIKE 'promotion.%';
