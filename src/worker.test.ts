// Runs the worker as Orca loads it, against Orca's mock host.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const context = { workspaceId: 'w1', branch: 'main', displayName: 'main', terminals: [] }
const listing = (hostId: string | null) => ({
  workspaces: [{ id: 'w1', kind: 'worktree', name: 'main', path: '/w1', branch: 'main', hostId }],
  truncated: false
})
const host = (results: Record<string, unknown>) =>
  mockHost({
    capabilities: ['workspace:read', 'workspace:write', 'terminal:send'],
    results: { 'terminal.create': { terminalId: 't9' }, 'terminal.focus': { focused: true }, ...results }
  })

test('New Session opens and focuses a terminal running Polytoken', async () => {
  for (const hostId of ['local', null]) {
    const mock = host({ 'workspace.readContext': context, 'workspace.list': listing(hostId) })
    const worker = await mountWorker(main, { host: mock })
    assert.equal(await worker.command('polytoken.new'), 'Polytoken session opened.')
    assert.deepEqual(mock.callsOf('terminal.create'), [
      { workspaceId: 'w1', title: 'Polytoken', command: 'polytoken new' }
    ])
    assert.deepEqual(mock.callsOf('terminal.focus'), [{ terminalId: 't9' }])
    assert.deepEqual(mock.refusals, [])
    await worker.deactivate()
  }
})

test('New Session starts nothing without a workspace, or in a remote one', async () => {
  const cases = [
    { 'workspace.readContext': null, 'workspace.list': listing('local') },
    { 'workspace.readContext': context, 'workspace.list': listing('ssh:box') },
    { 'workspace.readContext': context, 'workspace.list': { workspaces: [], truncated: false } }
  ]
  for (const results of cases) {
    const mock = host(results)
    const worker = await mountWorker(main, { host: mock })
    assert.match(String(await worker.command('polytoken.new')), /workspace/)
    assert.equal(mock.callsOf('terminal.create').length, 0)
    await worker.deactivate()
  }
})
