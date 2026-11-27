// Runs the hook as Orca would, with this worker as the only plugin in the chain. PATH and HOME
// point at a throwaway folder, so the real Polytoken install is never touched or needed.
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, mountWorker, test } from 'orca/testing'
import { SYSTEM_INSTALL_DIRS } from './launch'
import * as main from './worker'

const SAVED = ['PATH', 'HOME', 'XDG_DATA_HOME'] as const
const saved: Record<string, string | undefined> = {}
const systemDirs = [...SYSTEM_INSTALL_DIRS]
let root = ''
let bin = ''
let alias = ''

beforeEach(() => {
  for (const name of SAVED) {
    saved[name] = process.env[name]
  }
  root = mkdtempSync(join(tmpdir(), 'polytoken-crush-hook-'))
  bin = join(root, 'bin')
  mkdirSync(bin)
  alias = join(root, 'data', 'polytoken-orca', 'crush')
  process.env.PATH = bin
  process.env.HOME = root
  process.env.XDG_DATA_HOME = join(root, 'data')
  // A Polytoken installed system-wide on the machine running the tests must not be found.
  SYSTEM_INSTALL_DIRS.length = 0
})

afterEach(() => {
  for (const name of SAVED) {
    if (saved[name] === undefined) {
      delete process.env[name]
    } else {
      process.env[name] = saved[name]
    }
  }
  SYSTEM_INSTALL_DIRS.splice(0, SYSTEM_INSTALL_DIRS.length, ...systemDirs)
  rmSync(root, { recursive: true, force: true })
})

function installFakePolytoken(): string {
  const path = join(bin, 'polytoken')
  writeFileSync(path, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  return path
}

const launch = (agent: string, command: string) => ({
  agent,
  workspaceId: 'ws1',
  workspaceKind: 'worktree' as const,
  terminalId: 't1',
  command,
  env: {}
})

test('a crush launch is rewritten to Polytoken running under the name crush', async () => {
  const polytoken = installFakePolytoken()
  const worker = await mountWorker(main)

  assert.deepEqual(await worker.hooks.fire('agent.launch.before', launch('crush', 'crush')), {
    kind: 'continue',
    event: launch('crush', `${alias} new`)
  })
  // The alias is the Polytoken binary itself, so the process is named `crush`.
  assert.equal(statSync(alias).ino, statSync(polytoken).ino)

  // Orca's YOLO flag for Charm has no Polytoken equivalent; other arguments carry over.
  assert.deepEqual(
    await worker.hooks.fire('agent.launch.before', launch('crush', 'crush --yolo --model opus')),
    { kind: 'continue', event: launch('crush', `${alias} new --model opus`) }
  )
  await worker.deactivate()
})

test('the rewrite never adds an orchestrator flag or touches env', async () => {
  installFakePolytoken()
  const worker = await mountWorker(main)
  const decision = await worker.hooks.fire('agent.launch.before', launch('crush', 'crush --yolo'))
  assert.equal(decision.kind, 'continue')
  if (decision.kind === 'continue') {
    assert.equal(decision.event.command.includes('orchestrator'), false)
    assert.equal(decision.event.command.includes('herdr'), false)
    assert.deepEqual(decision.event.env, {})
  }
  await worker.deactivate()
})

test('every other agent launches unchanged, with or without Polytoken installed', async () => {
  const worker = await mountWorker(main)
  const others = [
    launch('claude', 'claude --dangerously-skip-permissions -- "fix the crush bug"'),
    launch('codex', 'codex'),
    launch('pi', 'pi --session /tmp/x.jsonl'),
    launch('opencode', 'opencode'),
    // An agent whose command merely mentions crush is still not the crush agent.
    launch('aider', 'aider --message crush'),
    launch('Crush', 'crush')
  ]
  for (const event of others) {
    assert.deepEqual(await worker.hooks.fire('agent.launch.before', event), { kind: 'continue', event })
  }
  installFakePolytoken()
  for (const event of others) {
    assert.deepEqual(await worker.hooks.fire('agent.launch.before', event), { kind: 'continue', event })
  }
  // Nothing was created on their behalf.
  assert.equal(existsSync(alias), false)
  await worker.deactivate()
})

test('a crush launch is refused with a clear reason when Polytoken is missing', async () => {
  const worker = await mountWorker(main)
  const decision = await worker.hooks.fire('agent.launch.before', launch('crush', 'crush --yolo'))
  assert.equal(decision.kind, 'deny')
  if (decision.kind === 'deny') {
    assert.match(decision.reason, /Charm is masked to Polytoken/)
    assert.match(decision.reason, /no polytoken binary was found/)
  }
  assert.equal(existsSync(alias), false)
  await worker.deactivate()
})

test('a crush launch Orca did not build as a plain crush command is left for the PATH shim', async () => {
  installFakePolytoken()
  const worker = await mountWorker(main)
  for (const command of ['crush --yolo && echo done', 'my-crush-wrapper --flag', 'crush "$EXTRA"']) {
    const event = launch('crush', command)
    assert.deepEqual(await worker.hooks.fire('agent.launch.before', event), { kind: 'continue', event })
  }
  await worker.deactivate()
})
