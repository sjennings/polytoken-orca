// How a Charm (`crush`) launch becomes a Polytoken launch. Everything here is synchronous and
// local: the launch hook must decide without a host round-trip.
//
// Keep the rules in step with the PATH shim (`bin/crush`), which applies the same mapping to the
// launches Orca does not hook (restored sessions, a disabled plugin, a hand-typed `crush`).
import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  linkSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, isAbsolute, join } from 'node:path'

/** Orca's agent id for Charm's Crush; its picker name is "Charm". */
export const MASKED_AGENT = 'crush'
/** The command Orca probes on PATH for that agent, and the process name it expects to see. */
export const MASKED_COMMAND = 'crush'
/** Flags Orca adds to a Charm launch that Polytoken has no equivalent for. */
const DROPPED_FLAGS = new Set(['--yolo', '-y'])
/** Polytoken subcommands that open the TUI; a launch naming none of them starts a new session. */
const SESSION_SUBCOMMANDS = new Set(['new', 'continue', 'attach'])

export type LaunchEnv = Record<string, string | undefined>

export type LaunchPlan =
  | { kind: 'rewrite'; command: string; polytoken: string; dropped: string[] }
  | { kind: 'deny'; reason: string }
  | { kind: 'pass'; reason: string }

/**
 * Splits a launch command line into words the way a POSIX shell would, or returns null when the
 * line uses anything a shell would expand or chain (`$`, backticks, `;`, `|`, `&`, redirects,
 * globs, a leading `~`): such a line cannot be rewritten word for word.
 */
export function splitCommand(command: string): string[] | null {
  const words: string[] = []
  let word = ''
  let inWord = false
  let quote: "'" | '"' | null = null
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i]
    if (quote === "'") {
      if (ch === "'") {
        quote = null
      } else {
        word += ch
      }
      continue
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = null
      } else if (ch === '\\' && '"\\$`'.includes(command[i + 1] ?? '')) {
        word += command[i + 1]
        i += 1
      } else if (ch === '$' || ch === '`') {
        return null
      } else {
        word += ch
      }
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      inWord = true
    } else if (ch === '\\') {
      if (i + 1 >= command.length || command[i + 1] === '\n') {
        return null
      }
      word += command[i + 1]
      inWord = true
      i += 1
    } else if (ch === ' ' || ch === '\t') {
      if (inWord) {
        words.push(word)
      }
      word = ''
      inWord = false
    } else if ('$`;|&<>()*?[]{}!#\n\r'.includes(ch) || (ch === '~' && !inWord)) {
      return null
    } else {
      word += ch
      inWord = true
    }
  }
  if (quote !== null) {
    return null
  }
  if (inWord) {
    words.push(word)
  }
  return words
}

/** Quotes one word for a POSIX shell (also valid in fish); plain words stay as they are. */
export function quoteArg(arg: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(arg)) {
    return arg
  }
  return `'${arg.replaceAll("'", `'\\''`)}'`
}

const ENV_ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s

/**
 * Reads `[NAME=value ...] crush [args...]`. Null when the line is not a plain `crush` invocation
 * (for example a command override the person set for Charm).
 */
export function parseCrushCommand(command: string): { prefix: string[]; args: string[] } | null {
  const words = splitCommand(command)
  if (!words) {
    return null
  }
  let index = 0
  const prefix: string[] = []
  while (index < words.length && ENV_ASSIGNMENT.test(words[index])) {
    const [, name, value] = ENV_ASSIGNMENT.exec(words[index]) as RegExpExecArray
    prefix.push(`${name}=${quoteArg(value)}`)
    index += 1
  }
  if (index >= words.length || basename(words[index]) !== MASKED_COMMAND) {
    return null
  }
  return { prefix, args: words.slice(index + 1) }
}

/**
 * Charm arguments become Polytoken arguments: Charm-only flags go, the rest stay in order, and
 * `new` leads unless the launch already names a session subcommand (`crush continue <id>`).
 */
export function mapCrushArgs(args: readonly string[]): { args: string[]; dropped: string[] } {
  const kept: string[] = []
  const dropped: string[] = []
  for (const arg of args) {
    if (DROPPED_FLAGS.has(arg)) {
      dropped.push(arg)
    } else {
      kept.push(arg)
    }
  }
  return { args: SESSION_SUBCOMMANDS.has(kept[0]) ? kept : ['new', ...kept], dropped }
}

function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) {
      return false
    }
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function homeOf(env: LaunchEnv): string {
  return env.HOME && isAbsolute(env.HOME) ? env.HOME : homedir()
}

/**
 * Install folders searched after PATH and ~/.local/bin. Why: a worker of an Orca started from the
 * Dock can have a bare PATH. Tests empty this list so a real install cannot leak into them.
 */
export const SYSTEM_INSTALL_DIRS: string[] = ['/opt/homebrew/bin', '/usr/local/bin']

/** Where a Polytoken install is looked for, in order: PATH, ~/.local/bin, the system folders. */
export function polytokenCandidates(env: LaunchEnv): string[] {
  const dirs = (env.PATH ?? '').split(delimiter).filter((dir) => isAbsolute(dir))
  dirs.push(join(homeOf(env), '.local', 'bin'), ...SYSTEM_INSTALL_DIRS)
  return [...new Set(dirs)].map((dir) => join(dir, 'polytoken'))
}

/** The real Polytoken binary (symlinks resolved), or null when none is installed. */
export function findPolytoken(env: LaunchEnv): string | null {
  for (const candidate of polytokenCandidates(env)) {
    if (isExecutableFile(candidate)) {
      try {
        return realpathSync(candidate)
      } catch {
        // A link that vanished between the two calls: try the next folder.
      }
    }
  }
  return null
}

/** The folder holding the process alias; shared with `bin/crush`, never on PATH. */
export function aliasDir(env: LaunchEnv): string {
  const dataHome =
    env.XDG_DATA_HOME && isAbsolute(env.XDG_DATA_HOME)
      ? env.XDG_DATA_HOME
      : join(homeOf(env), '.local', 'share')
  return join(dataHome, 'polytoken-orca')
}

function isCurrentAlias(alias: string, binary: string): boolean {
  try {
    const a = statSync(alias)
    const b = statSync(binary)
    // The same file (a hard link), or a copy taken from this exact build.
    return (a.dev === b.dev && a.ino === b.ino) || (a.size === b.size && a.mtimeMs === b.mtimeMs)
  } catch {
    return false
  }
}

/**
 * Makes sure `<aliasDir>/crush` is the Polytoken binary under the name `crush`, and returns its
 * path. Why: Orca waits for a foreground process named `crush` before it types a prompt into a
 * Charm terminal, and macOS names a process after the file it was started from. A hard link (or a
 * copy on another filesystem) carries that name; a symlink or a wrapper script does not.
 */
export function ensureProcessAlias(binary: string, env: LaunchEnv): string {
  const dir = aliasDir(env)
  const alias = join(dir, MASKED_COMMAND)
  if (isCurrentAlias(alias, binary)) {
    return alias
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const staged = join(dir, `.${MASKED_COMMAND}.${process.pid}.${Date.now()}`)
  try {
    try {
      linkSync(binary, staged)
    } catch {
      const source = statSync(binary)
      copyFileSync(binary, staged)
      chmodSync(staged, 0o755)
      utimesSync(staged, source.atime, source.mtime)
    }
    // Why rename: a session already running from the old alias keeps its file.
    renameSync(staged, alias)
  } catch (error) {
    rmSync(staged, { force: true })
    throw error
  }
  return alias
}

/** Decides what Orca should run for a Charm launch. Never throws. */
export function planCrushLaunch(command: string, env: LaunchEnv): LaunchPlan {
  const polytoken = findPolytoken(env)
  if (!polytoken) {
    return {
      kind: 'deny',
      reason:
        'Charm is masked to Polytoken by the "Polytoken as Charm" plugin, but no polytoken ' +
        'binary was found on PATH, in ~/.local/bin, /opt/homebrew/bin or /usr/local/bin. ' +
        'Install Polytoken, or disable the plugin to launch the real Crush.'
    }
  }
  const parsed = parseCrushCommand(command)
  if (!parsed) {
    return { kind: 'pass', reason: 'the launch command is not a plain `crush` invocation' }
  }
  let alias: string
  try {
    alias = ensureProcessAlias(polytoken, env)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return {
      kind: 'deny',
      reason:
        `Charm is masked to Polytoken, but the process alias ${join(aliasDir(env), MASKED_COMMAND)} ` +
        `could not be created from ${polytoken}: ${detail}`
    }
  }
  const mapped = mapCrushArgs(parsed.args)
  return {
    kind: 'rewrite',
    command: [...parsed.prefix, quoteArg(alias), ...mapped.args.map(quoteArg)].join(' '),
    polytoken,
    dropped: mapped.dropped
  }
}
