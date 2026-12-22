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
# Paths upstream changes outside OWNED and ALLOWED (app files such as index.html or
# icon.png, new files, tool configuration) reach the app: such a merge is never
# pushed automatically, it is reported in an issue to be reviewed and merged by hand.
#
# Run it from a copy made before the merge (the Maintain workflow copies it with git-push.sh
# to RUNNER_TEMP): the merge rewrites the working tree.
#
# It never fails: a conflict, a merge to review or a refused push becomes an issue, so the
# Jellyfin Web update that follows in the workflow always runs. A later successful
# sync closes those issues.
#
# Environment: PUSH_TOKEN (token for the push only, see git-push.sh), PUSH_REMOTE (default:
# https://github.com/$GITHUB_REPOSITORY.git), HAS_SYNC_TOKEN
# (true when PUSH_TOKEN is the SYNC_TOKEN secret), GH_TOKEN (issues).
# Output (GITHUB_OUTPUT): upstream=<the latest upstream commit contained in HEAD>, the one
# actually merged (not upstream master when its merge failed).
set -uo pipefail

UPSTREAM_REPO=${UPSTREAM_REPO:-jellyfin/jellyfin-tizen}
UPSTREAM_URL=${UPSTREAM_URL:-https://github.com/$UPSTREAM_REPO.git}
PUSH_BRANCH=${PUSH_BRANCH:-master}
PUSH_REMOTE=${PUSH_REMOTE:-https://github.com/$GITHUB_REPOSITORY.git}
OWNED=(.github README.md config.xml package.json package-lock.json gulpfile.babel.js tizen.js)
# Upstream changes merged without review: not in the app, no tool reads them
ALLOWED=(LICENSE)
# Tool configuration, pointed out in the review issue: read by npm, node, git or a build tool
TOOL_CONFIG='(^|/)(\.npmrc|\.env[^/]*|\.nvmrc|\.node-version|[^/]*\.config\.[^/]*|\.gitattributes|package[^/]*\.json)$'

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
    close_issue "Upstream sync: merge failed" "$1"
    close_issue "Upstream sync: push refused" "$1"
    close_issue "Upstream sync: review needed" "$1"
}

issue_mentions() { # <number> <text>: the latest comment of the issue (its body when it has none) has this text
    gh issue view "$1" -R "$GITHUB_REPOSITORY" --json body,comments \
        --jq 'if (.comments | length) > 0 then .comments[-1].body else .body end' 2> /dev/null \
        | grep -qF -- "$2"
}

# Every sync issue goes through this one, with the upstream SHA as the marker: the nightly run
# does not repost the same report while upstream has not moved (a new cause comments again)
open_issue_once() { # <title> <body> <marker>: as open_issue, but no comment when the latest post of the open issue already has the marker
    local existing
    existing=$(find_issue "$1")
    if [ -n "$existing" ] && issue_mentions "$existing" "$3"; then
        return 0
    fi
    open_issue "$1" "$2"
}

# The upstream commit HEAD contains, whatever happens below (release notes cite it)
# shellcheck disable=SC2329 # invoked by the EXIT trap below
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

# The merge by hand, for the issues: as below, the owned paths go back to HEAD. git checkout restores
# nothing when one of its paths is not in HEAD: only those that are there are listed, the others
# stay removed. A conflict elsewhere stops at git commit, to be solved first.
in_head=()
for path in "${OWNED[@]}"; do
    if git cat-file -e "$before:$path" 2> /dev/null; then in_head+=("$path"); fi
done
manual_merge="\`\`\`sh
git fetch https://github.com/$UPSTREAM_REPO.git $upstream &&
{ git merge --no-ff --no-commit -X no-renames FETCH_HEAD || git rev-parse -q --verify MERGE_HEAD > /dev/null; } &&
git rm -r -q -f --ignore-unmatch -- ${OWNED[*]} &&
git checkout HEAD -- ${in_head[*]} &&
git commit
\`\`\`

If \`git commit\` reports unmerged files, solve their conflicts, \`git add\` them and run it again."

# no-renames: upstream tizen.js changes must not be merged blindly into src/
merge_log=$(git merge --no-ff --no-commit -X no-renames "$upstream" 2>&1) || true

# A merge that stopped before merging (untracked files in the way, strategy error...) leaves no
# MERGE_HEAD: what follows would commit and push the fork alone as if upstream were merged
if ! git rev-parse -q --verify MERGE_HEAD > /dev/null; then
    git reset -q --hard "$before"
    echo "::warning::Upstream merge of $short failed without conflict"
    summary "Upstream: merge of $short failed, see issues"
    open_issue_once "Upstream sync: merge failed" "Merging [$UPSTREAM_REPO@$short](https://github.com/$UPSTREAM_REPO/commit/$upstream) failed before any conflict, nothing was pushed:

\`\`\`
$(head -c 20000 <<< "$merge_log")
\`\`\`

Merge it by hand:

$manual_merge

Jellyfin Web updates keep running in the meantime." "$upstream"
    exit 0
fi

# Fork-owned paths: keep the fork version (or keep them deleted)
for path in "${OWNED[@]}"; do
    git rm -r -q -f --ignore-unmatch -- "$path" > /dev/null
    if git cat-file -e "$before:$path" 2> /dev/null; then
        git checkout "$before" -- "$path"
    fi
done

# Upstream changes outside the owned (kept as in the fork) and allowed paths: not pushed, to be
# reviewed (renames as a deletion and an addition, so that no path hides behind another)
unreviewed_spec=(. "${OWNED[@]/#/:(exclude)}" "${ALLOWED[@]/#/:(exclude)}")
unreviewed=$(git diff --no-renames --name-status "$base" "$upstream" -- "${unreviewed_spec[@]}")

conflicts=$(git diff --name-only --diff-filter=U)
if [ -n "$conflicts" ]; then
    git merge --abort
    unreviewed_note=""
    if [ -n "$unreviewed" ]; then
        unreviewed_note="
All the changes to review (paths that may reach the app or the build, in conflict or not):

\`\`\`
$unreviewed
\`\`\`
"
    fi
    echo "::warning::Upstream merge conflict: $conflicts"
    summary "Upstream: conflict with $short, see issues"
    open_issue_once "Upstream sync: merge conflict" "Merging [$UPSTREAM_REPO@$short](https://github.com/$UPSTREAM_REPO/commit/$upstream) conflicts on:

\`\`\`
$conflicts
\`\`\`
$unreviewed_note
Merge it by hand, keeping this fork's own files:

$manual_merge

Jellyfin Web updates keep running in the meantime." "$upstream"
    exit 0
fi

if [ -n "$unreviewed" ]; then
    git merge --abort
    stat=$(git diff --no-renames --stat=200 "$base" "$upstream" -- "${unreviewed_spec[@]}" | head -c 30000)
    tools=$(cut -f2- <<< "$unreviewed" | grep -E "$TOOL_CONFIG" || true)
    tools_note=""
    if [ -n "$tools" ]; then
        tools_note="
**Tool configuration** (read by npm, node, git or the build: check it first):

\`\`\`
$tools
\`\`\`
"
    fi
    echo "::warning::Upstream changes outside the reviewed paths, merge not pushed: $(cut -f2- <<< "$unreviewed" | tr '\n' ' ')"
    summary "Upstream: $short changes unreviewed paths, not merged, see issues"
    open_issue_once "Upstream sync: review needed" "Upstream [$UPSTREAM_REPO@$short](https://github.com/$UPSTREAM_REPO/commit/$upstream) changes paths that may reach the app or the build, outside the files this fork owns (\`OWNED\`) or merges without review (\`ALLOWED\`, in \`.github/scripts/sync-upstream.sh\`). It was not merged:

\`\`\`
$unreviewed
\`\`\`
$tools_note
<details><summary>Diff stat</summary>

\`\`\`
$stat
\`\`\`
</details>

Review these changes, then merge it by hand, keeping this fork's own files:

$manual_merge

Jellyfin Web updates keep running in the meantime." "$upstream"
    exit 0
fi

# Only a merge commit whose second parent is upstream is reported and pushed as merged
if ! git commit -q --no-edit -m "Merge upstream $UPSTREAM_REPO $short" \
   || [ "$(git rev-parse -q --verify HEAD^2)" != "$upstream" ]; then
    git merge --abort 2> /dev/null || true
    git reset -q --hard "$before"
    echo "::warning::Upstream merge commit of $short not created"
    summary "Upstream: merge of $short failed, see issues"
    open_issue_once "Upstream sync: merge failed" "The merge commit of [$UPSTREAM_REPO@$short](https://github.com/$UPSTREAM_REPO/commit/$upstream) could not be created, nothing was pushed. Merge it by hand:

$manual_merge

Jellyfin Web updates keep running in the meantime." "$upstream"
    exit 0
fi

# Report upstream changes to fork-owned files, to be ported by hand
ported=$(git diff --name-only "$base" "$upstream" -- "${OWNED[@]}")
if [ -n "$ported" ]; then
    files=$(tr '\n' ' ' <<< "$ported")
    diff=$(git diff "$base" "$upstream" -- "${OWNED[@]}" | head -c 50000)
    open_issue_once "Upstream sync: changes to port" "Upstream [$UPSTREAM_REPO@$short](https://github.com/$UPSTREAM_REPO/commit/$upstream) changed files that this fork replaced or owns. They were kept as they are in the fork: port what is relevant (\`tizen.js\` → \`src/\`, \`gulpfile.babel.js\` → \`scripts/build.ts\`, \`config.xml\` changes by hand).

Files: $files

<details><summary>Upstream diff</summary>

\`\`\`diff
$diff
\`\`\`
</details>" "$upstream"
fi

if bash "$(dirname "$0")/git-push.sh" -q -f "$PUSH_REMOTE" "HEAD:refs/heads/$PUSH_BRANCH"; then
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
    open_issue_once "Upstream sync: push refused" "The merge of [$UPSTREAM_REPO@$short](https://github.com/$UPSTREAM_REPO/commit/$upstream) could not be pushed to \`$PUSH_BRANCH\`. The Jellyfin Web update went on without it.

$why Or merge it by hand and push it:

$manual_merge" "$upstream"
fi
exit 0
