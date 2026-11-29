import { expect, it } from 'vitest'

import { createScriptedHost, install, type HarnessPorts } from '@cherrystudio/agent-behavior'

import { openDurableHarness } from './behaviorHarness'

const installPackage = (ports: HarnessPorts): void => {
  install(
    ports,
    createScriptedHost({
      settings: {
        goalDefaults: { maxGoalRounds: 8, maxGoalRoundsCeiling: 50, blockedAfter: 3 },
        autonomy: 'auto',
        permissionMode: 'auto',
        attendance: 'stream',
        maxBackground: 4,
        offloadThreshold: 20_000
      }
    })
  )
}

// Catches a deferral the Durable adapter drops, which would put every goal schema in every request, and one that
// spreads to get_goal: a goal round would then start with no declared goal tool at all.
// PiDurableRuntimeConnection's goal scenario covers the other half: a loaded update_goal actually runs.
it('defers create_goal and update_goal while keeping get_goal and the frequent tools declared', async () => {
  const h = await openDurableHarness(installPackage)
  const tools = h.behavior().extension.tools ?? []
  const deferred = tools.filter((tool) => tool.deferred === true).map((tool) => tool.name)
  const declared = tools.filter((tool) => tool.deferred !== true).map((tool) => tool.name)

  expect(deferred.sort()).toEqual(['create_goal', 'update_goal'])
  expect(declared).toEqual(
    expect.arrayContaining([
      'get_goal',
      'todo_write',
      'vcc_recall',
      'subagent',
      'message_subagent',
      'stop_subagent',
      'AskUserQuestion'
    ])
  )
})
