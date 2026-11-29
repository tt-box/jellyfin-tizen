#!/usr/bin/env bash
# git push with PUSH_TOKEN given to this one git command only: the token is never stored in
# .git/config (checkout uses persist-credentials: false). No hook runs (pre-push and the
# others): the repository may hold code merged from upstream. Give the remote as a URL, not
# a remote name of .git/config.
# Usage: PUSH_TOKEN=... git-push.sh <git push arguments>
set -euo pipefail

if [ -z "${PUSH_TOKEN:-}" ]; then
    echo "::error::PUSH_TOKEN is not set: cannot push" >&2
    exit 1
fi
auth=$(printf 'x-access-token:%s' "$PUSH_TOKEN" | base64 -w0)
echo "::add-mask::$auth"
exec git -c core.hooksPath=/dev/null -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $auth" \
    push --no-verify "$@"
