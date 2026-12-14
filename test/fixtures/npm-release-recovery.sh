#!/usr/bin/env bash
# Run the real reconciliation script with local doubles for GitHub and npm.
set -euo pipefail
RUNNER_TEMP=$(mktemp -d)
export RUNNER_TEMP GH_REPO=example/test TAG_OBJECT=abc RELEASE_TAG=v1.2.3
export PACKAGE_NAME=@sample/widget TARBALL_DIRECTORY="$RUNNER_TEMP/npm"
export GITHUB_WORKFLOW_REF=example/test/.github/workflows/release.yml@refs/tags/v1.2.3
action=packages/actions/actions/publish-npm-release
trap 'rm -rf "$RUNNER_TEMP"' EXIT
mkdir "$RUNNER_TEMP/npm"
ball="$RUNNER_TEMP/npm/widget-1.2.3.tgz"
echo original > "$ball"
digest=$(openssl dgst -sha512 -binary "$ball" | openssl base64 -A)
export digest
curl() {
  echo "{\"_npmUser\":{\"trustedPublisher\":{\"id\":\"github\"}},\"dist\":{\"integrity\":\"sha512-$digest\",\"attestations\":{\"provenance\":{\"predicateType\":\"slsa\"}}}}"
}
gh() {
  local root=$RUNNER_TEMP assets='[]' draft=true
  echo "$*" >> "$root/log"
  case "$*" in
    *git/ref/*) echo abc ;;
    *--paginate*)
      if [[ ! -f $root/draft ]]; then echo '[]'; return; fi
      if [[ -f $root/live ]]; then draft=false; fi
      if [[ -f $root/upload ]]; then assets='[{"id":2,"name":"widget-1.2.3.tgz"}]'; fi
      echo "[{\"id\":1,\"tag_name\":\"v1.2.3\",\"draft\":$draft,\"assets\":$assets}]" ;;
    'api -X POST repos/example/test/releases '*)
      touch "$root/draft"
      echo '{"id":1,"tag_name":"v1.2.3","draft":true,"assets":[]}' ;;
    *'POST '*)
      if [[ -f $root/fail ]]; then exit 1; fi
      cp "$ball" "$root/upload"
      echo '{"id":2}' ;;
    *'application/octet-stream'*) cat "$root/upload" ;;
    *'PATCH '*) touch "$root/live" ;;
    *) exit 2 ;;
  esac
}
export -f gh curl
reconcile() { bash "$action/reconcile.sh"; }
touch "$RUNNER_TEMP/fail"
if reconcile; then exit 1; fi
[[ -f $RUNNER_TEMP/draft && ! -f $RUNNER_TEMP/live ]]
# Even if list reads lag, the first upload must use the creation response.
[[ $(grep -c -- '--paginate' "$RUNNER_TEMP/log") == 1 ]]
grep -q 'uploads.github.com/repos/example/test/releases/1/assets' "$RUNNER_TEMP/log"
rm "$RUNNER_TEMP/fail"
reconcile
[[ -f $RUNNER_TEMP/live ]]
reconcile
rm "$RUNNER_TEMP/live"
reconcile
[[ $(grep -c 'POST repos/example/test/releases ' "$RUNNER_TEMP/log") == 1 ]]
[[ $(grep -c 'POST .*uploads.github.com' "$RUNNER_TEMP/log") == 2 ]]
[[ $(grep -c 'PATCH ' "$RUNNER_TEMP/log") == 2 ]]
echo changed > "$RUNNER_TEMP/upload"
if reconcile; then exit 1; fi

# A valid signature alone cannot establish that the package belongs to this commit.
# Supply the verified payload boundary here. The production script uses the Sigstore CLI.
npm() { [[ $* == *'sigstore verify'* ]]; }
curl() {
  jq -cn --arg commit "$fixture_commit" --arg digest "$fixture_digest" '
    "https://github.com/example/test" as $repo |
    "refs/tags/v1.2.3" as $ref |
    "https://slsa.dev/provenance/v1" as $type |
    {predicateType:$type,subject:[{name:"pkg:npm/%40sample/widget@1.2.3",digest:{sha512:$digest}}],
     predicate:{buildDefinition:{externalParameters:{workflow:{ref:$ref,repository:$repo,path:".github/workflows/release.yml"}},
      resolvedDependencies:[{uri:("git+"+$repo+"@"+$ref),digest:{gitCommit:$commit}}]}}} |
    {attestations:[{predicateType:$type,bundle:{dsseEnvelope:{payload:(tojson|@base64)}}}]}'
}
export -f npm curl
fixture_digest=$(sha512sum "$ball" | cut -d' ' -f1)
export fixture_digest fixture_commit=abc SOURCE_SHA=abc GITHUB_REPOSITORY=example/test
bash "$action/verify.sh"
if fixture_commit=bad bash "$action/verify.sh"; then exit 1; fi
if fixture_digest=bad bash "$action/verify.sh"; then exit 1; fi

gh() { echo 1471750563; }
beepboop() {
  if [[ $1 == secrets ]]; then
    echo "{\"grants\":$grants}"
  else
    echo "[{\"repository\":\"sample/widget\",\"stream\":\"main\",\"operation\":\"observe-release\",\"state\":\"succeeded\",\"runId\":49351413258,\"publications\":[
      {\"manager\":\"npm\",\"name\":\"@sample/widget\",\"version\":\"0.8.0\",\"outcome\":\"succeeded\"},
      {\"manager\":\"github-release\",\"name\":\"sample/widget\",\"version\":\"v0.8.0\",\"outcome\":\"$outcome\"}
    ]}]"
  fi
}
export -f gh beepboop
export grants='[]' outcome=succeeded
bash scripts/check-release-observation.sh sample/widget 0.8.0 49351413258
if outcome=pending bash scripts/check-release-observation.sh sample/widget 0.8.0 49351413258; then exit 1; fi
if grants='[{"repositoryId":1471750563,"alias":"npm-token"}]' bash scripts/check-release-observation.sh sample/widget 0.8.0 49351413258; then exit 1; fi

export GITHUB_OUTPUT="$RUNNER_TEMP/outputs" GITHUB_EVENT_NAME=push
unset DIRECTORY
curl() { echo "$status"; }
export -f curl
check() { bash packages/actions/actions/npm-release-artifact/check.sh; }
status=404 check
grep -qx 'existing=false' "$GITHUB_OUTPUT"
if status=404 GITHUB_EVENT_NAME=workflow_dispatch check; then exit 1; fi
if status=503 check; then exit 1; fi
status=200 check
grep -qx 'existing=true' "$GITHUB_OUTPUT"

# A recovery dispatch must fetch the original registry bytes from a verified tag.
script="$PWD/packages/actions/actions/npm-release-artifact/check.sh"
cd "$RUNNER_TEMP"
echo '{"name":"@sample/widget","version":"1.2.3"}' > package.json
export DIRECTORY="$RUNNER_TEMP/recovered" VERSION=1.2.3 GITHUB_EVENT_NAME=workflow_dispatch
gh() { case "$*" in *git/ref/*) echo tagobject ;; *git/tags/tagobject*) echo abc ;; *) exit 2 ;; esac; }
git() { echo "${head:-abc}"; }
curl() {
  case "$*" in
    *'@sample%2fwidget/1.2.3') echo "{\"dist\":{\"integrity\":\"sha512-$digest\"}}" > "$5"; echo 200 ;;
    *'@sample/widget/-/widget-1.2.3.tgz'*) echo original > "$6" ;;
    *) exit 2 ;;
  esac
}
export -f gh git curl
bash "$script"
cmp "$ball" "$DIRECTORY/widget-1.2.3.tgz"
grep -qx 'tag=tagobject' "$GITHUB_OUTPUT"
grep -qx 'source=abc' "$GITHUB_OUTPUT"
if head=wrong bash "$script"; then exit 1; fi
if digest=wrong bash "$script"; then exit 1; fi
