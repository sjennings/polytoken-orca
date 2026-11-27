// The mapping rules on their own; `worker.test.ts` runs them through Orca's hook chain.
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import {
  SYSTEM_INSTALL_DIRS,
  ensureProcessAlias,
  findPolytoken,
  mapCrushArgs,
  parseCrushCommand,
  planCrushLaunch,
  quoteArg,
  splitCommand
} from './launch'

// A Polytoken installed system-wide on the machine running the tests must not be found.
const systemDirs = [...SYSTEM_INSTALL_DIRS]
beforeEach(() => {
  SYSTEM_INSTALL_DIRS.length = 0
})
afterEach(() => {
  SYSTEM_INSTALL_DIRS.splice(0, SYSTEM_INSTALL_DIRS.length, ...systemDirs)
})

function sandbox(): { root: string; bin: string; env: Record<string, string>; done: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'polytoken-crush-'))
  const bin = join(root, 'bin')
  mkdirSync(bin)
  return {
    root,
    bin,
    // PATH holds only the sandbox, and HOME is the sandbox, so no real install is ever found.
    env: { PATH: bin, HOME: root, XDG_DATA_HOME: join(root, 'data') },
    done: () => rmSync(root, { recursive: true, force: true })
  }
}

function fakePolytoken(dir: string, body = '#!/bin/sh\nexit 0\n'): string {
  const path = join(dir, 'polytoken')
  writeFileSync(path, body, { mode: 0o755 })
  return path
}

test('splitCommand reads quotes and escapes, and refuses anything a shell would expand', () => {
  assert.deepEqual(splitCommand('crush --yolo'), ['crush', '--yolo'])
  assert.deepEqual(splitCommand(`  '/opt/my tools/crush'  --model "a b" c\\ d ''`), [
    '/opt/my tools/crush',
    '--model',
    'a b',
    'c d',
    ''
  ])
  assert.deepEqual(splitCommand(`a "it's \\"q\\"" 'x"y'`), ['a', `it's "q"`, 'x"y'])
  for (const line of [
    'crush && rm -rf x',
    'crush; ls',
    'crush | tee log',
    'crush $HOME',
    'crush "$HOME"',
    'crush `id`',
    'crush > out',
    'crush ~/x',
    'crush *',
    "crush 'open",
    'crush "open',
    'crush \\'
  ]) {
    assert.equal(splitCommand(line), null, line)
  }
  // Inside single quotes those characters are plain text.
  assert.deepEqual(splitCommand(`crush '$HOME;|&'`), ['crush', '$HOME;|&'])
})

test('quoteArg leaves plain words alone and round-trips the rest', () => {
  assert.equal(quoteArg('/Users/a/.local/share/polytoken-orca/crush'), '/Users/a/.local/share/polytoken-orca/crush')
  assert.equal(quoteArg('--model=opus'), '--model=opus')
  assert.equal(quoteArg(''), `''`)
  assert.equal(quoteArg('a b'), `'a b'`)
  for (const word of ['a b', `it's`, '$HOME', 'semi;colon', '', 'tab\there', `'`]) {
    assert.deepEqual(splitCommand(quoteArg(word)), [word])
  }
})

test('parseCrushCommand accepts only a plain crush invocation', () => {
  assert.deepEqual(parseCrushCommand('crush'), { prefix: [], args: [] })
  assert.deepEqual(parseCrushCommand('crush --yolo'), { prefix: [], args: ['--yolo'] })
  assert.deepEqual(parseCrushCommand('/usr/local/bin/crush -y --model x'), {
    prefix: [],
    args: ['-y', '--model', 'x']
  })
  assert.deepEqual(parseCrushCommand(`FOO=1 BAR='a b' crush --yolo`), {
    prefix: ['FOO=1', `BAR='a b'`],
    args: ['--yolo']
  })
  assert.equal(parseCrushCommand(''), null)
  assert.equal(parseCrushCommand('FOO=1'), null)
  assert.equal(parseCrushCommand('claude --yolo'), null)
  assert.equal(parseCrushCommand('crushed'), null)
  assert.equal(parseCrushCommand('my-wrapper crush'), null)
  assert.equal(parseCrushCommand('crush && echo done'), null)
})

test('mapCrushArgs drops only the Charm-only flags and starts a new session by default', () => {
  assert.deepEqual(mapCrushArgs([]), { args: ['new'], dropped: [] })
  assert.deepEqual(mapCrushArgs(['--yolo', '--model', 'opus', '-y', '--facet', 'plan']), {
    args: ['new', '--model', 'opus', '--facet', 'plan'],
    dropped: ['--yolo', '-y']
  })
  // A session subcommand is kept instead of `new`, so a session can be resumed by hand.
  assert.deepEqual(mapCrushArgs(['--yolo', 'continue', '0abc-slug']), {
    args: ['continue', '0abc-slug'],
    dropped: ['--yolo']
  })
  assert.deepEqual(mapCrushArgs(['attach']), { args: ['attach'], dropped: [] })
  assert.deepEqual(mapCrushArgs(['new', '--model', 'x']), { args: ['new', '--model', 'x'], dropped: [] })
  // Only the first word counts: a value that happens to read `continue` is still a value.
  assert.deepEqual(mapCrushArgs(['--prompt', 'continue']), { args: ['new', '--prompt', 'continue'], dropped: [] })
})

test('findPolytoken looks on PATH then in ~/.local/bin, resolves links, skips non-executables', () => {
  const box = sandbox()
  try {
    assert.equal(findPolytoken(box.env), null)

    writeFileSync(join(box.bin, 'polytoken'), 'not executable', { mode: 0o644 })
    assert.equal(findPolytoken(box.env), null)
    rmSync(join(box.bin, 'polytoken'))

    const localBin = join(box.root, '.local', 'bin')
    mkdirSync(localBin, { recursive: true })
    const real = fakePolytoken(localBin)
    assert.equal(findPolytoken(box.env), realpathSync(real))

    // A PATH entry wins, and a symlink there resolves to the real file.
    symlinkSync(real, join(box.bin, 'polytoken'))
    assert.equal(findPolytoken({ ...box.env, HOME: join(box.root, 'nowhere') }), realpathSync(real))

    // Relative PATH entries are never searched.
    assert.equal(findPolytoken({ PATH: 'bin', HOME: join(box.root, 'nowhere') }), null)

    // The system folders are the last resort.
    SYSTEM_INSTALL_DIRS.push(localBin)
    assert.equal(findPolytoken({ PATH: '', HOME: join(box.root, 'nowhere') }), realpathSync(real))
  } finally {
    box.done()
  }
})

test('ensureProcessAlias hard-links the binary as crush and refreshes it after an update', () => {
  const box = sandbox()
  try {
    const real = fakePolytoken(box.bin)
    const alias = ensureProcessAlias(real, box.env)
    assert.equal(alias, join(box.root, 'data', 'polytoken-orca', 'crush'))
    assert.equal(statSync(alias).ino, statSync(real).ino)
    assert.equal(statSync(alias).nlink, 2)

    // Unchanged binary: the alias is left exactly as it is.
    assert.equal(ensureProcessAlias(real, box.env), alias)
    assert.equal(statSync(alias).ino, statSync(real).ino)

    // A self-update replaces the binary with a new file: the alias follows it.
    rmSync(real)
    fakePolytoken(box.bin, '#!/bin/sh\necho updated build\n')
    utimesSync(real, new Date(2001, 0, 1), new Date(2001, 0, 1))
    assert.notEqual(statSync(alias).ino, statSync(real).ino)
    ensureProcessAlias(real, box.env)
    assert.equal(statSync(alias).ino, statSync(real).ino)
  } finally {
    box.done()
  }
})

test('planCrushLaunch denies without polytoken, rewrites a crush line, passes anything else', () => {
  const box = sandbox()
  try {
    const denied = planCrushLaunch('crush --yolo', box.env)
    assert.equal(denied.kind, 'deny')
    assert.match(denied.kind === 'deny' ? denied.reason : '', /no polytoken binary was found/)

    fakePolytoken(box.bin)
    const alias = join(box.root, 'data', 'polytoken-orca', 'crush')

    const plain = planCrushLaunch('crush', box.env)
    assert.equal(plain.kind, 'rewrite')
    assert.equal(plain.kind === 'rewrite' ? plain.command : '', `${alias} new`)

    const withArgs = planCrushLaunch(`K=v crush --yolo --model 'opus (high)'`, box.env)
    assert.deepEqual(withArgs.kind === 'rewrite' ? [withArgs.command, withArgs.dropped] : null, [
      `K=v ${alias} new --model 'opus (high)'`,
      ['--yolo']
    ])

    const resumed = planCrushLaunch('crush --yolo continue 0abc-slug', box.env)
    assert.equal(resumed.kind === 'rewrite' ? resumed.command : '', `${alias} continue 0abc-slug`)

    assert.equal(planCrushLaunch('crush && echo hi', box.env).kind, 'pass')
    assert.equal(planCrushLaunch('some-wrapper --agent crush', box.env).kind, 'pass')

    // The alias folder cannot be created (a file is in the way): refuse, never run something else.
    const blocked = { ...box.env, XDG_DATA_HOME: join(box.bin, 'polytoken') }
    const refused = planCrushLaunch('crush', blocked)
    assert.equal(refused.kind, 'deny')
    assert.match(refused.kind === 'deny' ? refused.reason : '', /process alias .* could not be created/)
  } finally {
    box.done()
  }
})
