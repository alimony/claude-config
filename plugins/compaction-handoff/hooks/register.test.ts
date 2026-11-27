import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const MSG = [{ role: 'user' as const, text: 'summary', toolUses: [] }]

// The engine beneath the mod: a main loop at `main` tokens compacting at 400K, one subagent `a1` with a 1M window.
function engine(on: On, state: { main: number; agent: number; files: string[] }) {
  on('session.id', () => ({ value: 's1' }))
  on('clock.now', () => ({ value: 0 }))
  on('env.get', () => ({ value: '/home/me' }))
  on('fs.exists', (_, e) => ({ value: state.files.includes(e.path) }))
  on('session.usage', (_, e) => ({
    value: {
      startedAt: 0,
      rateLimits: [],
      context: {
        tokens: state.main,
        window: 1_000_000,
        ...(e.breakdown ? { breakdown: { isAutoCompactEnabled: true, autoCompactThreshold: 400_000 } as never } : {}),
      },
    },
  }))
  on('agent.list', () => ({ value: [{ id: 'a1', contextWindowSize: 1_000_000, tokenCount: state.agent } as never] }))
  on('tool.call', () => ({ result: 'ok', text: 'ok' }))
  on('session.compact', () => ({ messages: MSG }))
}

async function call($: Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[0], agentId?: string) {
  const ran = await $.tool.call({ tool: 'Bash', command: 'ls', ...(agentId ? { agentId } : {}) })
  return ran.context ?? []
}

test('the main loop is warned once near its compaction point, and again after a compaction', async ($, on) => {
  const state = { main: 100_000, agent: 0, files: [] as string[] }
  engine(on, state)

  expect(await call($)).toEqual([])
  state.main = 385_000
  const [warning] = await call($)
  expect(warning).toContain('auto-compaction runs at about 400K')
  expect(warning).toContain('/home/me/.local/state/claude-handoffs/s1.md')
  expect(await call($)).toEqual([])

  await $.session.compact({ trigger: 'plugin', messages: MSG })
  expect((await call($))[0]).toContain('Write a handoff file')
})

test('a subagent is warned at its own handoff path and pointed at it after compaction', async ($, on) => {
  const state = { main: 100_000, agent: 390_000, files: ['/home/me/.local/state/claude-handoffs/s1-a1.md'] }
  engine(on, state)

  expect((await call($, 'a1'))[0]).toContain('s1-a1.md')
  expect(await call($)).toEqual([])

  await $.session.compact({ trigger: 'plugin', messages: MSG, agentId: 'a1' })
  state.agent = 50_000
  const [reread] = await call($, 'a1')
  expect(reread).toContain('Read the handoff file at /home/me/.local/state/claude-handoffs/s1-a1.md')
})

test('a failed lookup leaves the tool call as the engine answered it, run once', async ($, on) => {
  let runs = 0
  on('tool.call', () => {
    runs++
    return { result: 'ok', text: 'ok' }
  })
  on('session.usage', () => {
    throw new Error('usage unavailable')
  })

  const ran = await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(ran.text).toBe('ok')
  expect(ran.context ?? []).toEqual([])
  expect(runs).toBe(1)
})
