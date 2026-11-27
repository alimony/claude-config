#!/usr/bin/env bash
# Compaction hooks for long sessions.
#   precompact: PreCompact hook. Its stdout becomes instructions for the compaction summary.
#   resume:     SessionStart hook with the "compact" matcher. Its stdout is added to the session.
# The compaction-handoff mod tells an agent to write a handoff file at the path below shortly before compaction.
# Keep the path in step with HANDOFF_DIR in plugins/compaction-handoff/hooks/register.ts.
set -euo pipefail

mode=${1:?usage: compaction-handoff.sh precompact|resume}
input=$(cat)
session=$(jq -r '.session_id // empty' <<<"$input")
agent=$(jq -r '.agent_id // empty' <<<"$input")
file="$HOME/.local/state/claude-handoffs/${session}${agent:+-$agent}.md"

case $mode in
    precompact)
        cat <<'EOF'
Write the summary so that the work can go on without the transcript. Keep these, in this order:
1. Rules about how to work, word for word: the rules from CLAUDE.md files that apply to this task, and every correction or preference the user gave in this conversation. Rules about scope and process matter as much as the description of what to build.
2. The goal, the plan with its finished and open steps, and the next step.
3. The files changed, the commands to run, and the tests that fail.
4. The approaches tried and ruled out, each with the reason.
5. The names of the skills loaded for the task.
EOF
        if [ -n "$session" ] && [ -f "$file" ]; then
            echo "6. The path of the handoff file, $file, and the instruction to read it first after compaction."
        fi
        ;;
    resume)
        echo "This conversation was compacted. Load again, with the Skill tool, each skill that the summary names before you continue."
        if [ -n "$session" ] && [ -f "$file" ]; then
            echo "Read the handoff file at $file before you continue. It is newer and more exact than the summary."
        fi
        ;;
    *)
        echo "compaction-handoff.sh: unknown mode '$mode'" >&2
        exit 1
        ;;
esac
