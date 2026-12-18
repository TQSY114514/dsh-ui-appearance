/**
 * Minimal ambient Node declarations scoped strictly to `tsconfig.scripts.json`
 * (`scripts/check-host-drift.ts` and `tests/check-host-drift.spec.ts`), keeping
 * `src/` and browser/client tests isolated from Node globals and `@types/node`.
 */
declare const process: {
  argv: string[]
  exit(code?: number): never
}

declare module 'node:child_process' {
  export function execSync(
    command: string,
    options?: { encoding?: 'utf8'; stdio?: unknown },
  ): string
}

declare module 'node:fs' {
  export interface Dirent {
    name: string
    isDirectory(): boolean
    isFile(): boolean
    isSymbolicLink(): boolean
  }

  export interface Stats {
    isDirectory(): boolean
    isFile(): boolean
  }

  export function existsSync(path: string): boolean
  export function readdirSync(path: string, options: { withFileTypes: true }): Dirent[]
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function realpathSync(path: string): string
  export function statSync(path: string): Stats
  export function mkdtempSync(prefix: string): string
  export function mkdirSync(path: string, options?: { recursive?: boolean }): string | undefined
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void
  export function symlinkSync(target: string, path: string, type?: string): void
  export function writeFileSync(path: string, data: string, encoding?: string): void
}

declare module 'node:os' {
  export function tmpdir(): string
}

declare module 'node:path' {
  export function basename(path: string, suffix?: string): string
  export function dirname(path: string): string
  export function join(...paths: string[]): string
  export function relative(from: string, to: string): string
  export function resolve(...paths: string[]): string
}

declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string
}
