/**
 * Host selector drift check (dev-only; never included in published tarball).
 *
 * Scans an installed `@deepseek-ai/dsh` package (`lib/**\/*.{js,css}`,
 * `dist/**\/*.{js,css}`) and its declared `@deepseek-ai/dsh-*` dependencies
 * (`lib/client.js`, `dist/**\/*.{js,css}`) for every DSH-host-owned contract in
 * `HOST_DRIFT_CONTRACTS` and reports any missing tokens.
 *
 * Usage:
 *   pnpm check:host-drift
 *   pnpm check:host-drift -- --dsh-dir <path> --strict
 */
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HOST_DRIFT_CONTRACTS, type HostDriftContract } from '../src/client/host-selectors.ts'

const DEEPSEEK_SCOPE = '@deepseek-ai'
const DEEPSEEK_DSH_DEP_RE = /^@deepseek-ai\/dsh-/

interface CliOptions {
  dshDir: string | undefined
  strict: boolean
}

export interface BundleFile {
  relPath: string
  content: string
}

export interface ContractCheckResult {
  contract: HostDriftContract
  found: boolean
  hitFiles: string[]
}

export interface HostDriftReport {
  version: string
  dshDir: string
  bundleCount: number
  results: ContractCheckResult[]
  requiredFoundCount: number
  missingRequired: ContractCheckResult[]
  missingOptional: ContractCheckResult[]
}

function parseArgs(argv: readonly string[]): CliOptions {
  let dshDir: string | undefined
  let strict = false

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--') continue
    if (arg === '--strict') {
      strict = true
      continue
    }
    if (arg === '--dsh-dir') {
      const next = argv[i + 1]
      if (!next || next.startsWith('--')) {
        throw new Error('Missing value for --dsh-dir')
      }
      dshDir = resolve(next)
      i += 1
      continue
    }
    if (arg.startsWith('--dsh-dir=')) {
      const val = arg.slice('--dsh-dir='.length)
      if (!val) {
        throw new Error('Missing value for --dsh-dir=')
      }
      dshDir = resolve(val)
      continue
    }
    throw new Error(`Unknown argument: ${arg}`)
  }

  return { dshDir, strict }
}

function discoverGlobalDshDir(): string | undefined {
  try {
    const root = execSync('npm root -g', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    if (!root) return undefined
    const candidate = join(root, DEEPSEEK_SCOPE, 'dsh')
    return existsSync(candidate) ? candidate : undefined
  } catch {
    return undefined
  }
}

function safeRealpath(targetPath: string): string {
  try {
    return realpathSync(targetPath)
  } catch {
    return resolve(targetPath)
  }
}

function isDirectory(targetPath: string): boolean {
  try {
    return statSync(targetPath).isDirectory()
  } catch {
    return false
  }
}

function isFile(targetPath: string): boolean {
  try {
    return statSync(targetPath).isFile()
  } catch {
    return false
  }
}

function readDshVersion(dshDir: string): string {
  const pkgPath = join(dshDir, 'package.json')
  if (!existsSync(pkgPath)) return 'unknown'
  try {
    const raw = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: unknown }
    return typeof raw.version === 'string' && raw.version.length > 0 ? raw.version : 'unknown'
  } catch {
    return 'unknown'
  }
}

function readDeepseekDeps(pkgDir: string): string[] {
  const pkgPath = join(pkgDir, 'package.json')
  if (!existsSync(pkgPath)) return []
  try {
    const raw = JSON.parse(readFileSync(pkgPath, 'utf8')) as unknown
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return []
    const record = raw as Record<string, unknown>
    const deps = new Set<string>()
    for (const field of ['dependencies', 'optionalDependencies'] as const) {
      const section = record[field]
      if (typeof section !== 'object' || section === null || Array.isArray(section)) continue
      for (const depName of Object.keys(section)) {
        if (DEEPSEEK_DSH_DEP_RE.test(depName)) {
          deps.add(depName)
        }
      }
    }
    return [...deps]
  } catch {
    return []
  }
}

function resolveDeepseekDep(pkgDir: string, depName: string): string | undefined {
  const shortName = depName.slice(`${DEEPSEEK_SCOPE}/`.length)
  const resolved = resolve(pkgDir)
  const realPkgDir = safeRealpath(pkgDir)
  const searchRoots = realPkgDir !== resolved ? [realPkgDir, resolved] : [resolved]

  for (const startDir of searchRoots) {
    // 1. Direct nested dependency inside pkgDir/node_modules/@deepseek-ai/<shortName>.
    const nested = join(startDir, 'node_modules', DEEPSEEK_SCOPE, shortName)
    if (isDirectory(nested)) return nested

    // 2. Direct sibling inside an @deepseek-ai directory (flat hoisted/global or .pnpm layouts).
    const parent = dirname(startDir)
    if (basename(parent) === DEEPSEEK_SCOPE) {
      const sibling = join(parent, shortName)
      if (isDirectory(sibling)) return sibling
    }

    // 3. Walk ancestor node_modules/@deepseek-ai/<shortName> upward to root.
    let current = parent
    while (true) {
      const ancestorCandidate = join(current, 'node_modules', DEEPSEEK_SCOPE, shortName)
      if (isDirectory(ancestorCandidate)) return ancestorCandidate
      const next = dirname(current)
      if (next === current) break
      current = next
    }
  }

  return undefined
}

function collectFilesRecursive(
  dir: string,
  pattern: RegExp,
  out: string[],
  visitedDirs: Set<string> = new Set(),
): void {
  if (!isDirectory(dir)) return
  const realDir = safeRealpath(dir)
  if (visitedDirs.has(realDir)) return
  visitedDirs.add(realDir)

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory() || (entry.isSymbolicLink() && isDirectory(full))) {
      collectFilesRecursive(full, pattern, out, visitedDirs)
    } else if ((entry.isFile() || (entry.isSymbolicLink() && isFile(full))) && pattern.test(entry.name)) {
      out.push(full)
    }
  }
}

export function collectBundleFiles(dshDir: string): BundleFile[] {
  const resolvedRoot = resolve(dshDir)
  const rootReal = safeRealpath(resolvedRoot)
  const fileSet = new Set<string>()

  const directFiles: string[] = []
  collectFilesRecursive(join(resolvedRoot, 'lib'), /\.(js|css)$/, directFiles)
  collectFilesRecursive(join(resolvedRoot, 'dist'), /\.(js|css)$/, directFiles)
  for (const file of directFiles) fileSet.add(file)

  const visited = new Set<string>([rootReal])
  const queue: string[] = [resolvedRoot]

  while (queue.length > 0) {
    const pkgDir = queue.shift()!
    if (safeRealpath(pkgDir) !== rootReal) {
      const clientJs = join(pkgDir, 'lib', 'client.js')
      if (isFile(clientJs)) fileSet.add(clientJs)

      const distFiles: string[] = []
      collectFilesRecursive(join(pkgDir, 'dist'), /\.(js|css)$/, distFiles)
      for (const file of distFiles) fileSet.add(file)
    }

    for (const depName of readDeepseekDeps(pkgDir)) {
      const depDir = resolveDeepseekDep(pkgDir, depName)
      if (!depDir) continue
      const depReal = safeRealpath(depDir)
      if (visited.has(depReal)) continue
      visited.add(depReal)
      queue.push(depDir)
    }
  }

  const bundles: BundleFile[] = []
  for (const absPath of [...fileSet].sort()) {
    bundles.push({
      relPath: relative(resolvedRoot, absPath).replaceAll('\\', '/'),
      content: readFileSync(absPath, 'utf8'),
    })
  }
  return bundles
}

export function checkHostDrift(dshDir: string): HostDriftReport {
  const version = readDshVersion(dshDir)
  const bundles = collectBundleFiles(dshDir)

  const results: ContractCheckResult[] = HOST_DRIFT_CONTRACTS.map((contract) => {
    const hitFiles = bundles
      .filter((bundle) => bundle.content.includes(contract.token))
      .map((bundle) => bundle.relPath)
    return {
      contract,
      found: hitFiles.length > 0,
      hitFiles,
    }
  })

  const requiredResults = results.filter((r) => r.contract.required)
  const requiredFoundCount = requiredResults.filter((r) => r.found).length
  const missingRequired = requiredResults.filter((r) => !r.found)
  const missingOptional = results.filter((r) => !r.found && !r.contract.required)

  return {
    version,
    dshDir,
    bundleCount: bundles.length,
    results,
    requiredFoundCount,
    missingRequired,
    missingOptional,
  }
}

function printTable(results: readonly ContractCheckResult[]): void {
  const statusWidth = 18
  const kindWidth = 18
  const tokenWidth = 28

  const header = `${'STATUS'.padEnd(statusWidth)} ${'KIND'.padEnd(kindWidth)} ${'TOKEN'.padEnd(tokenWidth)} DETAILS`
  console.log(header)
  console.log('-'.repeat(header.length + 24))

  for (const { contract, found, hitFiles } of results) {
    const status = found ? 'FOUND' : contract.required ? 'MISSING' : 'OPTIONAL (absent)'
    const sample = found
      ? `${hitFiles.length} file${hitFiles.length === 1 ? '' : 's'} (e.g. ${hitFiles[0]})`
      : contract.required
        ? `REQUIRED by HOST_SELECTORS.${contract.selectorKey}`
        : `Optional (${contract.description})`
    console.log(
      `${status.padEnd(statusWidth)} ${contract.kind.padEnd(kindWidth)} ${contract.token.padEnd(tokenWidth)} ${sample}`,
    )
  }
}

function main(): void {
  const options = parseArgs(process.argv.slice(2))
  const explicit = options.dshDir !== undefined
  const dshDir = options.dshDir ?? discoverGlobalDshDir()

  if (!dshDir || !existsSync(dshDir)) {
    const location = options.dshDir ?? '<npm root -g>/@deepseek-ai/dsh'
    if (options.strict || explicit) {
      console.error(`check-host-drift: @deepseek-ai/dsh not found at ${location}`)
      process.exit(1)
      return
    }
    console.log(`check-host-drift: SKIPPED (@deepseek-ai/dsh not installed at ${location})`)
    process.exit(0)
    return
  }

  const report = checkHostDrift(dshDir)
  if (report.bundleCount === 0) {
    console.error(`check-host-drift: no client bundle files found under ${dshDir}`)
    process.exit(1)
  }

  console.log(`check-host-drift: @deepseek-ai/dsh@${report.version} (${dshDir})`)
  console.log(`Scanned ${report.bundleCount} bundle files against ${report.results.length} host contracts.\n`)
  printTable(report.results)
  console.log(
    `\nSummary: ${report.requiredFoundCount}/${report.requiredFoundCount + report.missingRequired.length} required found, ${report.missingRequired.length} missing required, ${report.missingOptional.length} optional absent.`,
  )

  if (report.missingRequired.length > 0) {
    console.error(
      `Missing required contracts: ${report.missingRequired.map((r) => r.contract.token).join(', ')}`,
    )
    process.exit(1)
  }
}

function isMainModule(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  const selfPath = fileURLToPath(import.meta.url)
  if (safeRealpath(entry) === safeRealpath(selfPath)) return true
  const entryDirName = basename(dirname(entry))
  const selfName = basename(selfPath)
  const entryName = basename(entry)
  return (
    (entryDirName === '.unrun' || entryDirName === 'unrun-cache')
    && entryName.startsWith(`${selfName}.`)
    && /\.[0-9a-f]+\.mjs$/i.test(entryName.slice(selfName.length))
  )
}

if (isMainModule()) {
  main()
}
