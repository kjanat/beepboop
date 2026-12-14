#!/usr/bin/env bash
set -euo pipefail
tag=${RELEASE_TAG:?}
[[ $tag =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
[[ ${PACKAGE_NAME:?} =~ ^(@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*$ ]]
version=${tag#v}
if [[ -n ${DIRECTORY:-} ]]; then
  [[ $version == "${VERSION:?}" && $(jq -er .version package.json) == "$version" && $(jq -er .name package.json) == "$PACKAGE_NAME" ]]
  object=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$tag" --jq .object.sha)
  commit=$(gh api "repos/$GITHUB_REPOSITORY/git/tags/$object" --jq 'select(.verification.verified) | .object | select(.type == "commit") | .sha')
  [[ $commit == "$(git rev-parse HEAD)" ]]
  echo "tag=$object" >> "$GITHUB_OUTPUT"
  echo "source=$commit" >> "$GITHUB_OUTPUT"
  mkdir -p "$DIRECTORY"
fi
metadata=$(mktemp)
trap 'rm -f "$metadata"' EXIT
status=$(curl -sS --retry 3 -o "$metadata" -w '%{http_code}' "https://registry.npmjs.org/${PACKAGE_NAME//\//%2f}/$version")
case "$status" in
  404)
    [[ $GITHUB_EVENT_NAME == push ]] || { echo 'Retry the original tag workflow to publish with tag provenance.' >&2; exit 1; }
    echo 'existing=false' >> "$GITHUB_OUTPUT" ;;
  200)
    if [[ -n ${DIRECTORY:-} ]]; then
      name="${PACKAGE_NAME##*/}-$version.tgz"
      curl -fsSL --retry 3 "https://registry.npmjs.org/$PACKAGE_NAME/-/$name" -o "$DIRECTORY/$name"
      [[ "sha512-$(openssl dgst -sha512 -binary "$DIRECTORY/$name" | openssl base64 -A)" == "$(jq -er .dist.integrity "$metadata")" ]]
    fi
    echo 'existing=true' >> "$GITHUB_OUTPUT" ;;
  *) echo "Unexpected registry status $status" >&2; exit 1 ;;
esac
