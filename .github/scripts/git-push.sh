#!/usr/bin/env bash
# git push with PUSH_TOKEN given to this one git command only: the token is never stored in
# .git/config (checkout uses persist-credentials: false), where code checked out or merged
# from upstream could read it.
# Usage: PUSH_TOKEN=... git-push.sh <git push arguments>
set -euo pipefail

if [ -z "${PUSH_TOKEN:-}" ]; then
    echo "::error::PUSH_TOKEN is not set: cannot push" >&2
    exit 1
fi
auth=$(printf 'x-access-token:%s' "$PUSH_TOKEN" | base64 -w0)
echo "::add-mask::$auth"
exec git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $auth" push "$@"
