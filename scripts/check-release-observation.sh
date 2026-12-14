#!/usr/bin/env bash
# Read-only operator check. Print only the verified run and its two publication names.
set -euo pipefail
repo=${1:?pass owner/repository}
version=${2:?pass the version without v}
run=${3:?pass the GitHub Actions run ID}
repo_id=$(gh api "repos/$repo" --jq .id)
beepboop executions list --repository "$repo" --operation observe-release --release-version "$version" --json --full |
  jq -er --arg run "$run" --arg version "$version" --arg repo "$repo" '
    .[] | select(.repository == $repo and .stream == "main" and .operation == "observe-release"
      and (.runId | tostring) == $run and .state == "succeeded") |
    [.publications[] | select(.outcome == "succeeded" and (.version | ltrimstr("v")) == $version)] as $ok |
    select(any($ok[]; .manager == "npm") and any($ok[]; .manager == "github-release")) |
    [$run, ($ok[].name)] | @tsv'
beepboop secrets list --json |
  jq -e --arg repo "$repo_id" '
    (.grants | type == "array") and
    all(.grants[]; (.repositoryId | tostring) != $repo or .alias != "npm-token")
  ' >/dev/null || { echo 'Could not establish retirement of the repository npm-token grant.' >&2; exit 1; }
