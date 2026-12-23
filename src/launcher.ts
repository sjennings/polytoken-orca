// Where the launcher (`bin/crush`) lives, and how it is started. The launcher itself stays a shell
// script: it holds every rule about flags and the process name, and works without this plugin.
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

type Env = Record<string, string | undefined>

/** The copy shipped in this plugin. Its folder is named after its content, so it moves on update. */
export const BUNDLED_LAUNCHER = fileURLToPath(new URL('../bin/crush', import.meta.url))

/** Quotes one word for a POSIX shell. */
export function shellQuote(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`
}

/** Why through /bin/sh: it works even when an install did not keep the file's executable bit. */
export function newSessionCommand(launcher: string): string {
  return `/bin/sh ${shellQuote(launcher)}`
}

/** A path that survives plugin updates; beside the process alias, never on PATH. */
export function stableLauncherPath(env: Env): string {
  const home = env.HOME && isAbsolute(env.HOME) ? env.HOME : homedir()
  const data =
    env.XDG_DATA_HOME && isAbsolute(env.XDG_DATA_HOME)
      ? env.XDG_DATA_HOME
      : join(home, '.local', 'share')
  return join(data, 'polytoken-orca', 'launcher', 'crush')
}

/** Copies the bundled launcher to its stable path, replacing an older copy in one step. */
export function installLauncher(env: Env): string {
  const target = stableLauncherPath(env)
  const staged = `${target}.${process.pid}`
  mkdirSync(join(target, '..'), { recursive: true, mode: 0o700 })
  try {
    writeFileSync(staged, readFileSync(BUNDLED_LAUNCHER))
    chmodSync(staged, 0o755)
    renameSync(staged, target)
  } catch (error) {
    rmSync(staged, { force: true })
    throw error
  }
  return target
}
