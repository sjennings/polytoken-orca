// Runs the worker as Orca loads it, against Orca's mock host. HOME points at a throwaway folder
// and `polytoken` is a stub, so no real install is touched.
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, mockHost, mountWorker, test } from 'orca/testing'
import { BUNDLED_LAUNCHER, newSessionCommand, shellQuote } from './launcher'
import * as main from './worker'

const saved = { HOME: process.env.HOME, XDG_DATA_HOME: process.env.XDG_DATA_HOME }
let home = ''

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "polytoken plugin's "))
  process.env.HOME = home
  delete process.env.XDG_DATA_HOME
})

afterEach(() => {
  for (const name of ['HOME', 'XDG_DATA_HOME'] as const) {
    if (saved[name] === undefined) delete process.env[name]
    else process.env[name] = saved[name]
  }
  rmSync(home, { recursive: true, force: true })
})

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

test('New Session opens and focuses a terminal running the bundled launcher', async () => {
  for (const hostId of ['local', null]) {
    const mock = host({ 'workspace.readContext': context, 'workspace.list': listing(hostId) })
    const worker = await mountWorker(main, { host: mock })
    assert.equal(await worker.command('polytoken.new'), 'Polytoken session opened.')
    assert.deepEqual(mock.callsOf('terminal.create'), [
      { workspaceId: 'w1', title: 'Polytoken', command: `/bin/sh ${shellQuote(BUNDLED_LAUNCHER)}` }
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

test('Install Launcher writes an executable copy, replaces an old one, and says where', async () => {
  const folder = join(home, '.local', 'share', 'polytoken-orca', 'launcher')
  const target = join(folder, 'crush')
  mkdirSync(folder, { recursive: true })
  writeFileSync(target, 'an older launcher')
  const worker = await mountWorker(main)
  const message = String(await worker.command('polytoken.installLauncher'))
  assert.ok(message.endsWith(target))
  assert.equal(readFileSync(target, 'utf8'), readFileSync(BUNDLED_LAUNCHER, 'utf8'))
  assert.equal(statSync(target).mode & 0o777, 0o755)
  assert.deepEqual(readdirSync(folder), ['crush'])
  await worker.deactivate()
})

test('the command line really starts Polytoken as crush, from a path with spaces and quotes', () => {
  const bin = join(home, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'polytoken'), '#!/bin/sh\necho "$0|$*"\n')
  chmodSync(join(bin, 'polytoken'), 0o755)
  // Not executable, as an install that dropped the mode bit would leave it.
  const copy = join(home, 'crush')
  writeFileSync(copy, readFileSync(BUNDLED_LAUNCHER))
  chmodSync(copy, 0o644)
  const alias = join(home, '.local', 'share', 'polytoken-orca', 'crush')
  const output = execFileSync('/bin/sh', ['-c', newSessionCommand(copy)], {
    env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` },
    encoding: 'utf8'
  })
  assert.equal(output, `${alias}|new\n`)
  assert.ok(existsSync(alias))
})
