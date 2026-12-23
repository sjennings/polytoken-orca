// The few Node APIs this plugin uses, so type-checking needs no `node_modules`.
declare module 'node:fs' {
  export function chmodSync(path: string, mode: number): void
  export function existsSync(path: string): boolean
  export function mkdirSync(path: string, options?: { recursive?: boolean; mode?: number }): void
  export function mkdtempSync(prefix: string): string
  export function readFileSync(path: string): Uint8Array
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function readdirSync(path: string): string[]
  export function renameSync(from: string, to: string): void
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void
  export function statSync(path: string): { mode: number }
  export function writeFileSync(path: string, data: string | Uint8Array): void
}
declare module 'node:child_process' {
  export function execFileSync(
    file: string,
    args: string[],
    options: { env: Record<string, string>; encoding: 'utf8' }
  ): string
}
declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}
declare module 'node:path' {
  export function isAbsolute(path: string): boolean
  export function join(...parts: string[]): string
}
declare module 'node:url' {
  export function fileURLToPath(url: URL | string): string
}
declare const process: { env: Record<string, string | undefined>; pid: number }
