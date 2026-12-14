# Check an npm release artifact

On an Ubuntu runner with a checkout of the source commit, pass `package`, the stable `tag` (vX.Y.Z), the expected `version` and an empty `directory`. The action checks the root package manifest and signed annotated tag. It returns the tag object as `tag`, the source commit as `source` and whether npm already has the version as `existing`. An existing version is downloaded and checked against npm's SHA-512 integrity.

Omit both directory and version to probe npm again immediately before publication. Publish only on a tag push with `existing == 'false'`. A recovery dispatch fails if the package is missing.
