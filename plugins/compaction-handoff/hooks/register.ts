import type { EngineInterface, Register } from 'claude-code'

// Warn an agent when its context comes within this share of its compaction point.
const MARGIN = 0.05
// Read the main loop's compaction point again after this long, or when its model's window changes.
const REFRESH_MS = 10 * 60_000
// Keep in step with scripts/compaction-handoff.sh in the claude-config repository.
const HANDOFF_DIR = '.local/state/claude-handoffs'
const MAIN = 'main'

let mainLimit: { tokens: number | undefined; window: number; at: number } | undefined
// Loops warned since their last compaction, and subagents compacted since their last tool call.
const warned = new Set<string>()
const compacted = new Set<string>()

async function handoffPath($: EngineInterface, agentId: string | undefined): Promise<string> {
  const home = await $.env.get('HOME')
  const session = await $.session.id()
  return `${home}/${HANDOFF_DIR}/${session}${agentId ? `-${agentId}` : ''}.md`
}

// The main loop's tokens and the point at which it compacts; undefined while auto-compaction is off.
async function mainUsage($: EngineInterface): Promise<{ tokens: number; limit: number } | undefined> {
  const { context } = await $.session.usage()
  const now = await $.clock.now()
  if (!mainLimit || mainLimit.window !== context.window || now - mainLimit.at > REFRESH_MS) {
    const { breakdown } = (await $.session.usage({ breakdown: 'summary' })).context
    const tokens = breakdown?.isAutoCompactEnabled ? breakdown.autoCompactThreshold : undefined
    mainLimit = { tokens, window: context.window, at: now }
  }
  if (context.tokens === undefined || mainLimit.tokens === undefined) return undefined
  return { tokens: context.tokens, limit: mainLimit.tokens }
}

// A subagent's tokens and compaction point. The engine does not report a subagent's own compaction point,
// so this takes the lower of its model's window and the main loop's compaction point.
async function agentUsage($: EngineInterface, agentId: string): Promise<{ tokens: number; limit: number } | undefined> {
  const agent = (await $.agent.list()).find(a => a.id === agentId)
  if (!agent?.contextWindowSize) return undefined
  const main = await mainUsage($)
  return { tokens: agent.tokenCount, limit: Math.min(agent.contextWindowSize, main?.limit ?? Infinity) }
}

function warning(tokens: number, limit: number, path: string): string {
  const k = (n: number) => `${Math.round(n / 1000)}K`
  return [
    `Your context holds about ${k(tokens)} tokens, and auto-compaction runs at about ${k(limit)}.`,
    'Compaction replaces the conversation with a summary, and summaries often lose rules about how to work. Before you go on with the task:',
    '1. Save finished work. Commit it only where the task or the project rules already call for commits.',
    `2. Write a handoff file at ${path}. Give the goal; the rules and constraints in force, from CLAUDE.md files and from the user's corrections, word for word; the plan with its finished and open steps; the files changed; the failing tests; the approaches ruled out, with the reason; the skills in use; and the next step.`,
    '3. Name the path of the handoff file in your reply.',
    'After compaction, read the handoff file before you continue.',
  ].join('\n')
}

// The mod only adds context. When one of its hooks fails, the `.catch` handlers below answer with what the engine
// settled to, so the tool call or compaction goes on unchanged and nothing beneath runs twice.
export const register: Register = on => {
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined) return ran
    const loop = e.agentId ?? MAIN
    const extra: string[] = []

    if (e.agentId && compacted.has(e.agentId)) {
      compacted.delete(e.agentId)
      const path = await handoffPath($, e.agentId)
      if (await $.fs.exists(path)) {
        extra.push(`Your conversation was compacted. Read the handoff file at ${path} before you continue. It is newer and more exact than the summary.`)
      }
    }

    if (!warned.has(loop)) {
      const usage = e.agentId ? await agentUsage($, e.agentId) : await mainUsage($)
      if (usage && usage.tokens >= usage.limit * (1 - MARGIN)) {
        warned.add(loop)
        extra.push(warning(usage.tokens, usage.limit, await handoffPath($, e.agentId)))
      }
    }

    return extra.length ? { ...ran, context: [...(ran.context ?? []), ...extra] } : ran
  }).catch(($, e, next) => next(e))

  on('session.compact', async ($, e, next) => {
    const done = await next(e)
    if (done.skip === undefined && e.trigger !== 'precompute') {
      warned.delete(e.agentId ?? MAIN)
      // The main loop's SessionStart hook points it at its handoff file; a subagent has no such hook.
      if (e.agentId) compacted.add(e.agentId)
    }
    return done
  }).catch(($, e, next) => next(e))
}
