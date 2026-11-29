#!/usr/bin/env bash
# Merges jellyfin/jellyfin-tizen (upstream) into the current branch and pushes it to
# PUSH_BRANCH (default: master; the Maintain workflow pushes to maintain/next, built
# before master moves).
#
# This fork replaced the upstream gulp build (TypeScript 7 + Node script), so some
# paths are owned by the fork: they always keep the fork version. Upstream changes
# to them are reported in an issue to be ported by hand
# (tizen.js -> src/*.ts, gulpfile.babel.js -> scripts/build.ts, ...).
#
# It never fails: a conflict or a refused push becomes an issue, so the
# Jellyfin Web update that follows in the workflow always runs. A later successful
# sync closes those issues.
#
# Environment: PUSH_TOKEN (token for the push only, see git-push.sh), HAS_SYNC_TOKEN
# (true when PUSH_TOKEN is the SYNC_TOKEN secret), GH_TOKEN (issues).
# Output (GITHUB_OUTPUT): upstream=<the latest upstream commit contained in HEAD>, the one
# actually merged (not upstream master when its merge failed).
set -uo pipefail

UPSTREAM_REPO=${UPSTREAM_REPO:-jellyfin/jellyfin-tizen}
UPSTREAM_URL=${UPSTREAM_URL:-https://github.com/$UPSTREAM_REPO.git}
PUSH_BRANCH=${PUSH_BRANCH:-master}
OWNED=(.github README.md config.xml package.json package-lock.json gulpfile.babel.js tizen.js)

summary() { echo "$*" >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"; }

find_issue() { # <title>: number of the open issue with this exact title, if any
    gh issue list -R "$GITHUB_REPOSITORY" --state open --search "\"$1\" in:title" --json number,title \
        --jq ".[] | select(.title == \"$1\") | .number" | head -1
}

open_issue() { # <title> <body>: one open issue per title, later events are added as comments
    local existing
    existing=$(find_issue "$1")
    if [ -n "$existing" ]; then
        gh issue comment "$existing" -R "$GITHUB_REPOSITORY" --body "$2" > /dev/null \
            || echo "::warning::Could not comment issue #$existing"
    else
        gh issue create -R "$GITHUB_REPOSITORY" --title "$1" --body "$2" > /dev/null \
            || echo "::warning::Could not open issue: $1"
    fi
}

close_issue() { # <title> <comment>: closes the open issue with this title, if any
    local existing
    existing=$(find_issue "$1")
    if [ -n "$existing" ]; then
        gh issue close "$existing" -R "$GITHUB_REPOSITORY" --comment "$2" > /dev/null \
            || echo "::warning::Could not close issue #$existing"
    fi
}

resolved() { # <message>: the upstream merge is done, earlier sync issues are obsolete
    close_issue "Upstream sync: merge conflict" "$1"
    close_issue "Upstream sync: push refused" "$1"
}

# The upstream commit HEAD contains, whatever happens below (release notes cite it)
report_upstream() {
    if [ -n "${upstream:-}" ] && [ -n "${GITHUB_OUTPUT:-}" ]; then
        echo "upstream=$(git merge-base HEAD "$upstream")" >> "$GITHUB_OUTPUT"
    fi
}
trap report_upstream EXIT

if ! git fetch --no-tags --quiet "$UPSTREAM_URL" master; then
    echo "::warning::Cannot fetch $UPSTREAM_REPO, sync skipped"
    exit 0
fi
upstream=$(git rev-parse FETCH_HEAD)
short=${upstream:0:7}

if git merge-base --is-ancestor "$upstream" HEAD; then
    summary "Upstream: up to date ($short)"
    resolved "Upstream $short is merged."
    exit 0
fi

before=$(git rev-parse HEAD)
base=$(git merge-base HEAD "$upstream")

# no-renames: upstream tizen.js changes must not be merged blindly into src/
git merge --no-ff --no-commit -X no-renames "$upstream" > /dev/null 2>&1 || true

# Fork-owned paths: keep the fork version (or keep them deleted)
for path in "${OWNED[@]}"; do
    git rm -r -q -f --ignore-unmatch -- "$path" > /dev/null
    if git cat-file -e "$before:$path" 2> /dev/null; then
        git checkout "$before" -- "$path"
    fi
done

conflicts=$(git diff --name-only --diff-filter=U)
if [ -n "$conflicts" ]; then
    git merge --abort
    echo "::warning::Upstream merge conflict: $conflicts"
    summary "Upstream: conflict with $short, see issues"
    open_issue "Upstream sync: merge conflict" "Merging [$UPSTREAM_REPO@$short](https://github.com/$UPSTREAM_REPO/commit/$upstream) conflicts on:

\`\`\`
$conflicts
\`\`\`

Merge it by hand:

\`\`\`sh
git fetch https://github.com/$UPSTREAM_REPO.git master
git merge FETCH_HEAD
\`\`\`

Jellyfin Web updates keep running in the meantime."
    exit 0
fi

git commit -q --no-edit -m "Merge upstream $UPSTREAM_REPO $short"

# Report upstream changes to fork-owned files, to be ported by hand
ported=$(git diff --name-only "$base" "$upstream" -- "${OWNED[@]}")
if [ -n "$ported" ]; then
    files=$(tr '\n' ' ' <<< "$ported")
    diff=$(git diff "$base" "$upstream" -- "${OWNED[@]}" | head -c 50000)
    open_issue "Upstream sync: changes to port" "Upstream [$UPSTREAM_REPO@$short](https://github.com/$UPSTREAM_REPO/commit/$upstream) changed files that this fork replaced or owns. They were kept as they are in the fork: port what is relevant (\`tizen.js\` → \`src/\`, \`gulpfile.babel.js\` → \`scripts/build.ts\`, \`config.xml\` changes by hand).

Files: $files

<details><summary>Upstream diff</summary>

\`\`\`diff
$diff
\`\`\`
</details>"
fi

if bash "$(dirname "$0")/git-push.sh" -q -f origin "HEAD:refs/heads/$PUSH_BRANCH"; then
    summary "Upstream: merged $short"
    resolved "Upstream $short merged and pushed to \`$PUSH_BRANCH\`."
else
    # The default GITHUB_TOKEN may not push commits that touch .github/workflows
    git reset -q --hard "$before"
    echo "::warning::Push of the upstream merge refused"
    summary "Upstream: push of $short refused, see issues"
    if [ "${HAS_SYNC_TOKEN:-false}" = "true" ]; then
        why="The \`SYNC_TOKEN\` secret was refused: check that it has not expired and that it has *Contents* and *Workflows* write access on this repository."
    else
        why="Without a \`SYNC_TOKEN\` secret the default \`GITHUB_TOKEN\` is used, and it may not push upstream changes to \`.github/workflows\`: add a \`SYNC_TOKEN\` secret (fine-grained token with *Contents* and *Workflows* write access on this repository)."
    fi
    open_issue "Upstream sync: push refused" "The merge of [$UPSTREAM_REPO@$short](https://github.com/$UPSTREAM_REPO/commit/$upstream) could not be pushed to \`$PUSH_BRANCH\`. The Jellyfin Web update went on without it.

$why Or merge it by hand."
fi
exit 0
