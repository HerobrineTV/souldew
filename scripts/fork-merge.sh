#!/usr/bin/env bash
# Merges a release of souldew (tag, e.g. v3.3.5) into main and main into fork-build – locally, nothing is pushed.
# Branch fork-build only; used by .github/workflows/fork-sync.yml. Stops at a conflict.
set -euo pipefail
tag=$1
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "not a release tag: $tag"; exit 1; }
git rev-parse -q --verify "refs/tags/$tag" > /dev/null || git fetch -q https://github.com/souldewapp/souldew.git "refs/tags/$tag:refs/tags/$tag"
# (the merges are the fork owner's, as those made by hand)
export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
GIT_AUTHOR_NAME=$(git log -1 --format=%an origin/fork-build) GIT_AUTHOR_EMAIL=$(git log -1 --format=%ae origin/fork-build)
GIT_COMMITTER_NAME=$GIT_AUTHOR_NAME GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL
# Both sides add their section at the top of the changelog each time: keep both.
attrs=$(git rev-parse --git-path info/attributes)
mkdir -p "$(dirname "$attrs")"
grep -qs '^CHANGELOG.md merge=union$' "$attrs" || echo 'CHANGELOG.md merge=union' >> "$attrs"

merge() { # <what> <message>
  git merge --no-edit -m "$2" "$1" || { echo "::error::$2: conflict in $(git diff --name-only --diff-filter=U | tr '\n' ' ')– merge it by hand"; exit 1; }
}
before=$(git show origin/fork-build:package.json | node -p 'JSON.parse(require("fs").readFileSync(0)).version')
git checkout -q -B main origin/main
merge "$tag" "Merge souldew ${tag#v}"
git checkout -q -B fork-build origin/fork-build
merge main "Merge main into fork-build"
version=$(node -p 'require("./package.json").version')
if [ "$version" != "$before" ]; then # the fork's builds are counted anew for each souldew version
  node -e 'const fs=require("fs"),s=fs.readFileSync("package.json","utf8"),n=s.replace(/("fork": \{[^}]*"build": )\d+/,(_,a)=>a+"1");if(JSON.parse(n).updates.fork.build!==1)throw Error("updates.fork.build not found");fs.writeFileSync("package.json",n)'
  git diff --quiet || git commit -q -am "Fork build 1 of souldew $version"
fi
echo "main and fork-build are at souldew $version"
