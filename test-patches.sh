#!/usr/bin/env bash
# Applies one or more patch files, in the given order, to a clean checkout of
# apache/cassandra-nodejs-driver and runs the driver's own unit tests.
#
#   npm run test:unit                                            # all of patches/*.patch
#   npm run test:unit -- patches/0001-foo.patch [more.patch ...]
#
# Accepts `git format-patch` files and plain diffs. Exits non-zero if a patch does not apply or a
# test fails. The checkout is cached in node_modules/.cache and is independent of vendor/.
#
# Environment:
#   DRIVER_REF       tag or branch to test against (default: v4.10.0)
#   DRIVER_REPO_URL  repository to clone
set -euo pipefail

# project root folder
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

if [[ $# -eq 0 ]]; then
  set -- "$ROOT"/patches/*.patch
fi

# npm runs scripts from the package root; INIT_CWD is where the user ran npm.
cd "${INIT_CWD:-$PWD}"
patches=()
for patch in "$@"; do
  if [[ ! -f $patch ]]; then
    echo "Patch file not found: $patch" >&2
    exit 2
  fi
  patches+=("$(realpath -- "$patch")")
done

cd "$ROOT"
REPO_URL=${DRIVER_REPO_URL:-https://github.com/apache/cassandra-nodejs-driver.git}
REF=${DRIVER_REF:-v4.10.0}

# Absolute path of the folder where the driver is checked out, patched and tested.
#
# Advantages of using the .cache folder for driver-unit-tests are:
# - files are ignored by git
# - skipped by VS Code search
# - separate from the vendor folder: the script force-resets its checkout on 
#     every run, which would discard uncommitted work in cassandra-nodejs-driver.
DIR=$PWD/node_modules/.cache/driver-unit-tests

if [[ ! -d $DIR/.git ]]; then
  mkdir -p "$DIR"
  git init --quiet "$DIR"
fi
cd "$DIR"

echo "Checking out $REF from $REPO_URL"
git fetch --quiet --depth 1 "$REPO_URL" "$REF"
git -c advice.detachedHead=false checkout --quiet --force FETCH_HEAD
git clean -fdq -e node_modules

for patch in "${patches[@]}"; do
  echo "Applying $(basename -- "$patch")"
  if ! git apply --index "$patch"; then
    echo "Patch does not apply to $REF: $patch" >&2
    exit 1
  fi
done

# Reinstall only when the driver's package.json differs from the installed one.
if ! cmp -s package.json node_modules/.installed-package.json; then
  echo "Installing the driver's dependencies"
  npm install --ignore-scripts --no-package-lock --no-audit --no-fund --silent
  cp package.json node_modules/.installed-package.json
fi

# kerberos needs a native binary, which --ignore-scripts above does not provide. Its install script
# downloads a prebuilt one and compiles it if there is none. Without it the driver's test suite
# skips the tests that need kerberos, so a failure here is not an error.
kerberos_loads() {
  node -e "require('./node_modules/kerberos')" >/dev/null 2>&1
}
if [[ -d node_modules/kerberos ]] && ! kerberos_loads; then
  echo "Installing the kerberos binary (prebuilt, or compiled if there is none)"
  (cd node_modules/kerberos && npm run install) >node_modules/.kerberos-install.log 2>&1 || true
fi
if ! kerberos_loads; then
  echo "WARNING: kerberos is not available; the tests that need it will be skipped." >&2
  echo "         If an install was attempted, see node_modules/.cache/driver-unit-tests/node_modules/.kerberos-install.log" >&2
fi

npm run unit
