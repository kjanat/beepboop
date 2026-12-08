WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM repositories d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.atom AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 WHERE n.type = 'text' AND n.atom LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM repositories d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(f.document, e.path, 'pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END)
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE repositories SET document = (SELECT f.document FROM folded f WHERE f.row_key = repositories.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM repositories d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, NULL AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 JOIN nodes kind ON kind.row_key = n.row_key AND kind.parent = n.id AND kind.key = 'type' AND kind.atom = 'generic'
 JOIN nodes scope ON scope.row_key = n.row_key AND scope.parent = n.id AND scope.key = 'namespace' AND scope.atom = 'pypi'
 JOIN nodes label ON label.row_key = n.row_key AND label.parent = n.id AND label.key = 'name' AND label.type = 'text'
 WHERE n.type = 'object'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM repositories d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path || '.namespace'), e.path || '.type', 'pypi', e.path || '.name', lower(replace(json_extract(f.document, e.path || '.name'), '_', '-')))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE repositories SET document = (SELECT f.document FROM folded f WHERE f.row_key = repositories.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM repositories d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.key AS value, p.fullkey AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id DESC) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 WHERE p.type = 'object' AND n.key LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM repositories d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path), e.parent_path || '."' || ('pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END) || '"', json(f.document -> e.path))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE repositories SET document = (SELECT f.document FROM folded f WHERE f.row_key = repositories.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.repository_id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM onboarding d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.atom AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 WHERE n.type = 'text' AND n.atom LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.repository_id, 0, d.document FROM onboarding d WHERE d.repository_id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(f.document, e.path, 'pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END)
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE onboarding SET document = (SELECT f.document FROM folded f WHERE f.row_key = onboarding.repository_id ORDER BY f.step DESC LIMIT 1)
WHERE repository_id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.repository_id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM onboarding d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, NULL AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 JOIN nodes kind ON kind.row_key = n.row_key AND kind.parent = n.id AND kind.key = 'type' AND kind.atom = 'generic'
 JOIN nodes scope ON scope.row_key = n.row_key AND scope.parent = n.id AND scope.key = 'namespace' AND scope.atom = 'pypi'
 JOIN nodes label ON label.row_key = n.row_key AND label.parent = n.id AND label.key = 'name' AND label.type = 'text'
 WHERE n.type = 'object'
),
folded(row_key, step, document) AS (
 SELECT d.repository_id, 0, d.document FROM onboarding d WHERE d.repository_id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path || '.namespace'), e.path || '.type', 'pypi', e.path || '.name', lower(replace(json_extract(f.document, e.path || '.name'), '_', '-')))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE onboarding SET document = (SELECT f.document FROM folded f WHERE f.row_key = onboarding.repository_id ORDER BY f.step DESC LIMIT 1)
WHERE repository_id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.repository_id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM onboarding d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.key AS value, p.fullkey AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id DESC) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 WHERE p.type = 'object' AND n.key LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.repository_id, 0, d.document FROM onboarding d WHERE d.repository_id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path), e.parent_path || '."' || ('pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END) || '"', json(f.document -> e.path))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE onboarding SET document = (SELECT f.document FROM folded f WHERE f.row_key = onboarding.repository_id ORDER BY f.step DESC LIMIT 1)
WHERE repository_id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM preparations d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.atom AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 WHERE n.type = 'text' AND n.atom LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM preparations d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(f.document, e.path, 'pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END)
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE preparations SET document = (SELECT f.document FROM folded f WHERE f.row_key = preparations.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM preparations d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, NULL AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 JOIN nodes kind ON kind.row_key = n.row_key AND kind.parent = n.id AND kind.key = 'type' AND kind.atom = 'generic'
 JOIN nodes scope ON scope.row_key = n.row_key AND scope.parent = n.id AND scope.key = 'namespace' AND scope.atom = 'pypi'
 JOIN nodes label ON label.row_key = n.row_key AND label.parent = n.id AND label.key = 'name' AND label.type = 'text'
 WHERE n.type = 'object'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM preparations d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path || '.namespace'), e.path || '.type', 'pypi', e.path || '.name', lower(replace(json_extract(f.document, e.path || '.name'), '_', '-')))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE preparations SET document = (SELECT f.document FROM folded f WHERE f.row_key = preparations.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM preparations d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.key AS value, p.fullkey AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id DESC) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 WHERE p.type = 'object' AND n.key LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM preparations d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path), e.parent_path || '."' || ('pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END) || '"', json(f.document -> e.path))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE preparations SET document = (SELECT f.document FROM folded f WHERE f.row_key = preparations.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM executions d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.atom AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 WHERE n.type = 'text' AND n.atom LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM executions d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(f.document, e.path, 'pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END)
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE executions SET document = (SELECT f.document FROM folded f WHERE f.row_key = executions.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM executions d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, NULL AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 JOIN nodes kind ON kind.row_key = n.row_key AND kind.parent = n.id AND kind.key = 'type' AND kind.atom = 'generic'
 JOIN nodes scope ON scope.row_key = n.row_key AND scope.parent = n.id AND scope.key = 'namespace' AND scope.atom = 'pypi'
 JOIN nodes label ON label.row_key = n.row_key AND label.parent = n.id AND label.key = 'name' AND label.type = 'text'
 WHERE n.type = 'object'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM executions d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path || '.namespace'), e.path || '.type', 'pypi', e.path || '.name', lower(replace(json_extract(f.document, e.path || '.name'), '_', '-')))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE executions SET document = (SELECT f.document FROM folded f WHERE f.row_key = executions.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM executions d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.key AS value, p.fullkey AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id DESC) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 WHERE p.type = 'object' AND n.key LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM executions d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path), e.parent_path || '."' || ('pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END) || '"', json(f.document -> e.path))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE executions SET document = (SELECT f.document FROM folded f WHERE f.row_key = executions.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM executions d, json_tree(d.view) t
 WHERE json_valid(d.view)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.atom AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 WHERE n.type = 'text' AND n.atom LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.view FROM executions d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(f.document, e.path, 'pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END)
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE executions SET view = (SELECT f.document FROM folded f WHERE f.row_key = executions.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM executions d, json_tree(d.view) t
 WHERE json_valid(d.view)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, NULL AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 JOIN nodes kind ON kind.row_key = n.row_key AND kind.parent = n.id AND kind.key = 'type' AND kind.atom = 'generic'
 JOIN nodes scope ON scope.row_key = n.row_key AND scope.parent = n.id AND scope.key = 'namespace' AND scope.atom = 'pypi'
 JOIN nodes label ON label.row_key = n.row_key AND label.parent = n.id AND label.key = 'name' AND label.type = 'text'
 WHERE n.type = 'object'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.view FROM executions d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path || '.namespace'), e.path || '.type', 'pypi', e.path || '.name', lower(replace(json_extract(f.document, e.path || '.name'), '_', '-')))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE executions SET view = (SELECT f.document FROM folded f WHERE f.row_key = executions.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM executions d, json_tree(d.view) t
 WHERE json_valid(d.view)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.key AS value, p.fullkey AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id DESC) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 WHERE p.type = 'object' AND n.key LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.view FROM executions d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path), e.parent_path || '."' || ('pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END) || '"', json(f.document -> e.path))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE executions SET view = (SELECT f.document FROM folded f WHERE f.row_key = executions.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM release_sets d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.atom AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 WHERE n.type = 'text' AND n.atom LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM release_sets d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(f.document, e.path, 'pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END)
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE release_sets SET document = (SELECT f.document FROM folded f WHERE f.row_key = release_sets.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM release_sets d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, NULL AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 JOIN nodes kind ON kind.row_key = n.row_key AND kind.parent = n.id AND kind.key = 'type' AND kind.atom = 'generic'
 JOIN nodes scope ON scope.row_key = n.row_key AND scope.parent = n.id AND scope.key = 'namespace' AND scope.atom = 'pypi'
 JOIN nodes label ON label.row_key = n.row_key AND label.parent = n.id AND label.key = 'name' AND label.type = 'text'
 WHERE n.type = 'object'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM release_sets d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path || '.namespace'), e.path || '.type', 'pypi', e.path || '.name', lower(replace(json_extract(f.document, e.path || '.name'), '_', '-')))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE release_sets SET document = (SELECT f.document FROM folded f WHERE f.row_key = release_sets.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM release_sets d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.key AS value, p.fullkey AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id DESC) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 WHERE p.type = 'object' AND n.key LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM release_sets d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path), e.parent_path || '."' || ('pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END) || '"', json(f.document -> e.path))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE release_sets SET document = (SELECT f.document FROM folded f WHERE f.row_key = release_sets.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM releases d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.atom AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 WHERE n.type = 'text' AND n.atom LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM releases d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(f.document, e.path, 'pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END)
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE releases SET document = (SELECT f.document FROM folded f WHERE f.row_key = releases.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM releases d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, NULL AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 JOIN nodes kind ON kind.row_key = n.row_key AND kind.parent = n.id AND kind.key = 'type' AND kind.atom = 'generic'
 JOIN nodes scope ON scope.row_key = n.row_key AND scope.parent = n.id AND scope.key = 'namespace' AND scope.atom = 'pypi'
 JOIN nodes label ON label.row_key = n.row_key AND label.parent = n.id AND label.key = 'name' AND label.type = 'text'
 WHERE n.type = 'object'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM releases d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path || '.namespace'), e.path || '.type', 'pypi', e.path || '.name', lower(replace(json_extract(f.document, e.path || '.name'), '_', '-')))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE releases SET document = (SELECT f.document FROM folded f WHERE f.row_key = releases.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM releases d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.key AS value, p.fullkey AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id DESC) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 WHERE p.type = 'object' AND n.key LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM releases d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path), e.parent_path || '."' || ('pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END) || '"', json(f.document -> e.path))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE releases SET document = (SELECT f.document FROM folded f WHERE f.row_key = releases.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM release_events d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.atom AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 WHERE n.type = 'text' AND n.atom LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM release_events d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(f.document, e.path, 'pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END)
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE release_events SET document = (SELECT f.document FROM folded f WHERE f.row_key = release_events.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM release_events d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, NULL AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 JOIN nodes kind ON kind.row_key = n.row_key AND kind.parent = n.id AND kind.key = 'type' AND kind.atom = 'generic'
 JOIN nodes scope ON scope.row_key = n.row_key AND scope.parent = n.id AND scope.key = 'namespace' AND scope.atom = 'pypi'
 JOIN nodes label ON label.row_key = n.row_key AND label.parent = n.id AND label.key = 'name' AND label.type = 'text'
 WHERE n.type = 'object'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM release_events d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path || '.namespace'), e.path || '.type', 'pypi', e.path || '.name', lower(replace(json_extract(f.document, e.path || '.name'), '_', '-')))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE release_events SET document = (SELECT f.document FROM folded f WHERE f.row_key = release_events.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM release_events d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.key AS value, p.fullkey AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id DESC) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 WHERE p.type = 'object' AND n.key LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM release_events d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path), e.parent_path || '."' || ('pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END) || '"', json(f.document -> e.path))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE release_events SET document = (SELECT f.document FROM folded f WHERE f.row_key = release_events.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM subscription_deliveries d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.atom AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 WHERE n.type = 'text' AND n.atom LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM subscription_deliveries d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(f.document, e.path, 'pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END)
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE subscription_deliveries SET document = (SELECT f.document FROM folded f WHERE f.row_key = subscription_deliveries.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM subscription_deliveries d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, NULL AS value, NULL AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id ASC) AS step
 FROM nodes n
 JOIN nodes kind ON kind.row_key = n.row_key AND kind.parent = n.id AND kind.key = 'type' AND kind.atom = 'generic'
 JOIN nodes scope ON scope.row_key = n.row_key AND scope.parent = n.id AND scope.key = 'namespace' AND scope.atom = 'pypi'
 JOIN nodes label ON label.row_key = n.row_key AND label.parent = n.id AND label.key = 'name' AND label.type = 'text'
 WHERE n.type = 'object'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM subscription_deliveries d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path || '.namespace'), e.path || '.type', 'pypi', e.path || '.name', lower(replace(json_extract(f.document, e.path || '.name'), '_', '-')))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE subscription_deliveries SET document = (SELECT f.document FROM folded f WHERE f.row_key = subscription_deliveries.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);

WITH RECURSIVE
nodes AS (
 SELECT d.id AS row_key, t.id, t.parent, t.key, t.type, t.atom, t.fullkey
 FROM subscription_deliveries d, json_tree(d.document) t
 WHERE json_valid(d.document)
),
edits AS (
 SELECT n.row_key, n.fullkey AS path, n.key AS value, p.fullkey AS parent_path,
  row_number() OVER (PARTITION BY n.row_key ORDER BY n.id DESC) AS step
 FROM nodes n
 JOIN nodes p ON p.row_key = n.row_key AND p.id = n.parent
 WHERE p.type = 'object' AND n.key LIKE 'pkg:generic/pypi/%'
),
folded(row_key, step, document) AS (
 SELECT d.id, 0, d.document FROM subscription_deliveries d WHERE d.id IN (SELECT row_key FROM edits)
 UNION ALL
 SELECT f.row_key, f.step + 1, json_set(json_remove(f.document, e.path), e.parent_path || '."' || ('pkg:pypi/' || lower(replace(CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN substr(substr(e.value, 18), 1, instr(substr(e.value, 18), '@') - 1) ELSE substr(e.value, 18) END, '_', '-')) || CASE WHEN instr(substr(e.value, 18), '@') > 0 THEN lower(substr(substr(e.value, 18), instr(substr(e.value, 18), '@'))) ELSE '' END) || '"', json(f.document -> e.path))
 FROM folded f JOIN edits e ON e.row_key = f.row_key AND e.step = f.step + 1
)
UPDATE subscription_deliveries SET document = (SELECT f.document FROM folded f WHERE f.row_key = subscription_deliveries.id ORDER BY f.step DESC LIMIT 1)
WHERE id IN (SELECT row_key FROM edits);
