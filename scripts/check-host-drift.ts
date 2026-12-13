/**
 * Host selector drift check (dev-only; never included in published tarball).
 *
 * Scans an installed `@deepseek-ai/dsh` package's client bundles (`lib/client.js`,
 * `dist/**\/*.js`, `dist/**\/*.css`) for every DSH-host-owned contract in
 * `HOST_DRIFT_CONTRACTS` and reports any missing tokens.
 *
 * Usage:
 *   pnpm check:host-drift
 *   pnpm check:host-drift -- --dsh-dir <path> --strict
 */
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { HOST_DRIFT_CONTRACTS, type HostDriftContract } from '../src/client/host-selectors.ts'

interface CliOptions {
  dshDir: string | undefined
  strict: boolean
}

interface BundleFile {
  relPath: string
  content: string
}

interface ContractCheckResult {
  contract: HostDriftContract
  found: boolean
  hitFiles: string[]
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
    const candidate = join(root, '@deepseek-ai', 'dsh')
    return existsSync(candidate) ? candidate : undefined
  } catch {
    return undefined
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

function collectFilesRecursive(dir: string, pattern: RegExp, out: string[]): void {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      collectFilesRecursive(full, pattern, out)
    } else if (entry.isFile() && pattern.test(entry.name)) {
      out.push(full)
    }
  }
}

function collectBundleFiles(dshDir: string): BundleFile[] {
  const fileSet = new Set<string>()

  const directFiles: string[] = []
  collectFilesRecursive(join(dshDir, 'lib'), /\.(js|css)$/, directFiles)
  collectFilesRecursive(join(dshDir, 'dist'), /\.(js|css)$/, directFiles)
  for (const file of directFiles) fileSet.add(file)

  const scopeDirs = [
    join(dshDir, 'node_modules', '@deepseek-ai'),
    dirname(dshDir),
  ]

  for (const scopeDir of scopeDirs) {
    if (!existsSync(scopeDir)) continue
    for (const entry of readdirSync(scopeDir, { withFileTypes: true })) {
      if (!entry.name.startsWith('dsh-')) continue
      const pkgDir = join(scopeDir, entry.name)
      try {
        if (!statSync(pkgDir).isDirectory()) continue
      } catch {
        continue
      }

      const clientJs = join(pkgDir, 'lib', 'client.js')
      if (existsSync(clientJs)) fileSet.add(clientJs)

      const distFiles: string[] = []
      collectFilesRecursive(join(pkgDir, 'dist'), /\.(js|css)$/, distFiles)
      for (const file of distFiles) fileSet.add(file)
    }
  }

  const bundles: BundleFile[] = []
  for (const absPath of [...fileSet].sort()) {
    bundles.push({
      relPath: relative(dshDir, absPath).replaceAll('\\', '/'),
      content: readFileSync(absPath, 'utf8'),
    })
  }
  return bundles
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
    }
    console.log(`check-host-drift: SKIPPED (@deepseek-ai/dsh not installed at ${location})`)
    process.exit(0)
  }

  const version = readDshVersion(dshDir)
  const bundles = collectBundleFiles(dshDir)
  if (bundles.length === 0) {
    console.error(`check-host-drift: no client bundle files found under ${dshDir}`)
    process.exit(1)
  }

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

  console.log(`check-host-drift: @deepseek-ai/dsh@${version} (${dshDir})`)
  console.log(`Scanned ${bundles.length} bundle files against ${results.length} host contracts.\n`)
  printTable(results)
  console.log(
    `\nSummary: ${requiredFoundCount}/${requiredResults.length} required found, ${missingRequired.length} missing required, ${missingOptional.length} optional absent.`,
  )

  if (missingRequired.length > 0) {
    console.error(
      `Missing required contracts: ${missingRequired.map((r) => r.contract.token).join(', ')}`,
    )
    process.exit(1)
  }
}

main()
