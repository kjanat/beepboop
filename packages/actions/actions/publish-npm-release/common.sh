set -euo pipefail

tag=${RELEASE_TAG:?}
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
version=${tag#v}
[[ ${PACKAGE_NAME:?} =~ ^(@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*$ ]]
name="${PACKAGE_NAME##*/}-$version.tgz"
ball="${TARBALL_DIRECTORY:?}/$name"
[[ -f $ball && ! -L $ball ]]
registry_name=${PACKAGE_NAME//\//%2f}
