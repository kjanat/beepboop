#!/usr/bin/env bash
set -euo pipefail

fail() {
	printf '%s\n' "$1" >&2
	exit 1
}

[[ ${GITHUB_REF_TYPE:-} == tag && -n ${GITHUB_REF_NAME:-} ]] || fail 'This action requires a tag ref.'
: "${GH_TOKEN:?Missing Beepboop App token}"
: "${GH_REPO:?Missing workflow repository}"
tag=${GITHUB_REF_NAME}
flags=(--verify-tag --title "${RELEASE_TITLE:-${tag}}")
draft=${RELEASE_DRAFT:-false}
case ${draft} in
	true) flags+=(--draft) ;;
	false) ;;
	*) fail 'draft must be true or false.' ;;
esac
prerelease=${RELEASE_PRERELEASE:-false}
latest=${RELEASE_LATEST:-auto}
case ${prerelease} in
	true) flags+=(--prerelease) ;;
	false) ;;
	*) fail 'prerelease must be true or false.' ;;
esac
if [[ ${prerelease} == true ]]; then
	[[ ${latest} != true ]] || fail 'A prerelease cannot be marked Latest.'
	[[ ${latest} != auto ]] || latest=false
fi
case ${latest} in
	true | false) flags+=("--latest=${latest}") ;;
	auto) ;;
	*) fail 'latest must be true, false or auto.' ;;
esac

assets=()
if [[ -n ${RELEASE_ASSET_DIRECTORY:-} ]]; then
	dir=${RELEASE_ASSET_DIRECTORY}
	[[ -d ${dir} && ! -L ${dir} ]] || fail "Expected a release asset directory: ${dir}"
	shopt -s nullglob
	for asset in "${dir}"/*; do
		[[ -f ${asset} && ! -L ${asset} ]] || fail "Expected a regular release asset: ${asset}"
		[[ ${asset} != *\#* ]] || fail "Release asset paths cannot contain #: ${asset}"
		assets+=("${asset}")
	done
	((${#assets[@]} > 0)) || fail "No release assets found in: ${dir}"
fi

publish() {
	gh release create "${flags[@]}" "$@" -- "${tag}" "${assets[@]}"
}

# The section under `## [NAME]`. GitHub shows each line break of release notes, so a wrapped
# paragraph or list item becomes one line.
changelog_section() {
	NAME=$1 awk '
    function finish() {
      if (started) print text
      started = joins = 0
    }
    function verbatim(line) {
      finish()
      print line
    }
    BEGIN {
      heading = "## [" ENVIRON["NAME"] "]"
      blank = 1
    }
    { sub(/\r$/, "") }
    fence != "" {
      if (match($0, /^[ \t]*(```+|~~~+)/)) {
        delimiter = substr($0, 1, RLENGTH)
        sub(/^[ \t]+/, "", delimiter)
        if (index(delimiter, fence) == 1 && substr($0, RLENGTH + 1) ~ /^[ \t]*$/) {
          fence = ""
          blank = 1
        }
      }
      if (found) verbatim($0)
      next
    }
    /^[ \t]*$/ {
      if (found) verbatim($0)
      blank = 1
      if (!in_pre) as_written = 0
      next
    }
    !in_pre && /^##[ \t]/ {
      if (found) exit
      if ($0 == heading || index($0, heading " ") == 1) found = 1
      blank = 1
      in_list = 0
      next
    }
    {
      is_item = /^[ \t]*([-*+]|[0-9]+[.)])[ \t]/
      if (is_item && !/^    |^\t/) in_list = 1
      else if (/^[^ \t]/) in_list = 0
      is_code = (blank || is_code) && /^(\t|    )/
      blank = 0
    }
    (!is_code || in_list) && match($0, /^[ \t]*(```+|~~~+)/) {
      fence = substr($0, 1, RLENGTH)
      sub(/^[ \t]+/, "", fence)
      if (found) verbatim($0)
      next
    }
    !found { next }
    /^[ \t]*[-=*_|:][-=*_|: \t]*$/ {
      if (/\|/) as_written = 1
      verbatim($0)
      next
    }
    (!is_code || in_list) && /^[ \t]*(\[[^]]+\]:|<[\/!]?[A-Za-z][A-Za-z0-9-]*([ \/>]|$))/ {
      as_written = 1
      if (/<[Pp][Rr][Ee]([ >]|$)/) in_pre = 1
    }
    in_pre && /<\/[Pp][Rr][Ee]>/ { in_pre = 0 }
    !in_pre && !is_code && /^[ \t]*#+[ \t]/ {
      verbatim($0)
      as_written = 0
      blank = !in_list
      next
    }
    is_code || as_written || /^[ \t]*(#+[ \t]|>|\|)/ {
      verbatim($0)
      next
    }
    joins && !is_item {
      sub(/^[ \t]+/, "")
      text = text " " $0
      joins = !/(  |\\)$/
      next
    }
    {
      finish()
      text = $0
      started = 1
      joins = !/(  |\\)$/
    }
    END { finish() }
  ' <"${RELEASE_CHANGELOG}"
}

if [[ -n ${RELEASE_CHANGELOG:-} ]]; then
	[[ -z ${RELEASE_NOTES_FILE:-} ]] || fail 'Set changelog or notes-file, not both.'
	[[ -f ${RELEASE_CHANGELOG} ]] || fail "Changelog does not exist: ${RELEASE_CHANGELOG}"
	notes=$(changelog_section "${tag}")
	if [[ ! ${notes} =~ [^[:space:]] && ${tag} =~ (^|[^0-9.])([0-9]+\.[0-9]+\.[0-9]+([-+].*)?)$ ]]; then
		notes=$(changelog_section "${BASH_REMATCH[2]}")
	fi
	[[ ${notes} =~ [^[:space:]] ]] || fail "Changelog has no notes for ${tag}."
	publish --notes-file - <<<"${notes}"
elif [[ -n ${RELEASE_NOTES_FILE:-} ]]; then
	[[ -f ${RELEASE_NOTES_FILE} ]] || fail "Release notes file does not exist: ${RELEASE_NOTES_FILE}"
	publish --notes-file - <"${RELEASE_NOTES_FILE}"
else
	publish --generate-notes
fi
