#!/usr/bin/env bash
# The npm version is immutable. Never replace an existing asset with different bytes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
registry="https://registry.npmjs.org/$registry_name/$version"
metadata=$(curl -fsS --retry 5 --retry-all-errors "$registry")
expected=$(jq -er '.dist.integrity' <<<"$metadata")
actual="sha512-$(openssl dgst -sha512 -binary "$ball" | openssl base64 -A)"
if [[ $actual != "$expected" ]]; then
  echo 'The checked artifact differs from npm. Stop and investigate.' >&2
  exit 1
fi
echo "$name $actual"
jq -er '.dist.attestations.provenance.predicateType' <<<"$metadata"

jq -e '._npmUser.trustedPublisher.id == "github"' <<<"$metadata" >/dev/null ||
  { echo 'Expected npm GitHub Trusted Publishing.' >&2; exit 1; }

ref=$(gh api "repos/$GH_REPO/git/ref/tags/$tag" --jq .object.sha)
[[ $ref == "${TAG_OBJECT:?}" ]] || { echo 'Tag moved after packaging.' >&2; exit 1; }
lookup() {
  gh api --paginate "repos/$GH_REPO/releases?per_page=100" |
    jq -c --arg tag "$tag" '.[] | select(.tag_name == $tag)'
}
release=$(lookup)
if [[ -z $release ]]; then
  # A newly created draft may not appear in the releases list immediately.
  release=$(gh api -X POST "repos/$GH_REPO/releases" -f tag_name="$tag" -f name="$tag" \
    -F draft=true -F generate_release_notes=true)
fi
if ! id=$(jq -ser --arg tag "$tag" 'select(length == 1) | .[0] | select(.tag_name == $tag) | .id' <<<"$release") ||
  [[ ! $id =~ ^[0-9]+$ ]]; then
  echo "Expected exactly one GitHub release with a numeric ID for $tag." >&2
  exit 1
fi
echo "Reconciling $tag with GitHub release $id"
asset=$(jq -c --arg name "$name" '.assets[] | select(.name == $name)' <<<"$release")
# GitHub can leave an empty starter after an interrupted upload.
if [[ -n $asset ]] && jq -e '.state == "starter" and .size == 0' <<<"$asset" >/dev/null; then
  gh api -X DELETE "repos/$GH_REPO/releases/assets/$(jq -er .id <<<"$asset")"
  asset=''
fi
if [[ -z $asset ]]; then
  asset=$(gh api -X POST -H 'Content-Type: application/gzip' --input "$ball" \
    "https://uploads.github.com/repos/$GH_REPO/releases/$id/assets?name=$name")
fi
asset_id=$(jq -er '.id' <<<"$asset")
gh api -H 'Accept: application/octet-stream' "repos/$GH_REPO/releases/assets/$asset_id" | cmp "$ball" -
if jq -e '.draft' <<<"$release" >/dev/null; then
  gh api -X PATCH "repos/$GH_REPO/releases/$id" -F draft=false -f make_latest=legacy --silent
fi
