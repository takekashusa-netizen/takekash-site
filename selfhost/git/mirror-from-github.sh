#!/usr/bin/env bash
# mirror-from-github.sh <github-owner/repo> -> pushes a full copy (all branches and tags) to your own git server.
# Needs FORGEJO_URL (https://git.takekash.com), FORGEJO_USER and FORGEJO_TOKEN in your shell. The token stays on your computer.
set -euo pipefail
repo="${1:?usage: mirror-from-github.sh owner/repo}"; name="${repo##*/}"
: "${FORGEJO_URL:?}" "${FORGEJO_USER:?}" "${FORGEJO_TOKEN:?}"
curl -sf -X POST "$FORGEJO_URL/api/v1/user/repos" -H "Authorization: token $FORGEJO_TOKEN" -H "Content-Type: application/json" -d "{\"name\":\"$name\",\"private\":true}" >/dev/null || echo "(repo may already exist)"
tmp="$(mktemp -d)"; git clone --mirror "https://github.com/$repo.git" "$tmp/r"; cd "$tmp/r"
git push --mirror "${FORGEJO_URL/https:\/\//https://$FORGEJO_USER:$FORGEJO_TOKEN@}/$FORGEJO_USER/$name.git"
rm -rf "$tmp"; echo "mirrored $repo to $FORGEJO_URL/$FORGEJO_USER/$name"
