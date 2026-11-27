// The Node built-ins this plugin uses, declared by hand so `tsc -p .` passes with only the typings
// `orca plugin types` writes (no npm install, no @types/node). Add a line here when a file starts
// using another built-in.

declare module 'node:fs' {
  export type Stats = {
    isFile(): boolean
    dev: number
    ino: number
    size: number
    mode: number
    nlink: number
    mtimeMs: number
    atime: Date
    mtime: Date
  }
  export const constants: { X_OK: number }
  export function accessSync(path: string, mode?: number): void
  export function chmodSync(path: string, mode: number): void
  export function copyFileSync(source: string, destination: string): void
  export function existsSync(path: string): boolean
  export function linkSync(existingPath: string, newPath: string): void
  export function mkdirSync(path: string, options?: { recursive?: boolean; mode?: number }): void
  export function mkdtempSync(prefix: string): string
  export function realpathSync(path: string): string
  export function renameSync(from: string, to: string): void
  export function rmSync(path: string, options?: { force?: boolean; recursive?: boolean }): void
  export function statSync(path: string): Stats
  export function symlinkSync(target: string, path: string): void
  export function utimesSync(path: string, atime: Date | number, mtime: Date | number): void
  export function writeFileSync(path: string, data: string, options?: { mode?: number }): void
}

declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}

declare module 'node:path' {
  export const delimiter: string
  export function basename(path: string): string
  export function isAbsolute(path: string): boolean
  export function join(...parts: string[]): string
}

declare const process: {
  readonly pid: number
  readonly env: Record<string, string | undefined>
}
