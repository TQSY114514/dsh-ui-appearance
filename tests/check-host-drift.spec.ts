/** Host drift dependency-graph traversal and false-positive isolation tests. */
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkHostDrift, collectBundleFiles } from '../scripts/check-host-drift.ts'

const tempDirs: string[] = []

function makeTempDir(prefix = 'dsh-drift-test-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function writePackage(
  dir: string,
  pkgJson: Record<string, unknown>,
  files: Record<string, string>,
): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkgJson, null, 2), 'utf8')
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = join(dir, relPath)
    mkdirSync(dirname(absPath), { recursive: true })
    writeFileSync(absPath, content, 'utf8')
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('collectBundleFiles', () => {
  it('scans declared transitive dependencies and optionalDependencies across nested and flat sibling layouts', () => {
    const root = makeTempDir()
    const scopeDir = join(root, 'node_modules', '@deepseek-ai')
    const dshDir = join(scopeDir, 'dsh')

    writePackage(
      dshDir,
      {
        name: '@deepseek-ai/dsh',
        version: '0.2.0',
        dependencies: {
          '@deepseek-ai/dsh-client-runtime': '^0.2.0',
        },
        optionalDependencies: {
          '@deepseek-ai/dsh-client-ui-theme': '^0.2.0',
          '@deepseek-ai/dsh-missing-optional': '^0.2.0',
        },
      },
      {
        'lib/index.js': 'const rootToken = "root-lib-token"',
        'dist/app.css': '.root { color: var(--root-css-token); }',
      },
    )

    // Nested dependency inside dshDir/node_modules/@deepseek-ai/
    const runtimeDir = join(dshDir, 'node_modules', '@deepseek-ai', 'dsh-client-runtime')
    writePackage(
      runtimeDir,
      {
        name: '@deepseek-ai/dsh-client-runtime',
        dependencies: {
          '@deepseek-ai/dsh-client-store': '^0.2.0',
        },
      },
      {
        'lib/client.js': 'export const runtimeToken = "nested-runtime-token"',
        'lib/server.js': 'export const ignored = "non-client-lib-token"',
        'dist/runtime.js': 'const distToken = "nested-dist-token"',
      },
    )

    // Ancestor hoisted transitive dependency under root/node_modules/@deepseek-ai/
    writePackage(
      join(scopeDir, 'dsh-client-store'),
      { name: '@deepseek-ai/dsh-client-store' },
      {
        'dist/store.css': '.store { content: "hoisted-transitive-token"; }',
      },
    )

    // Flat sibling optionalDependency under root/node_modules/@deepseek-ai/
    writePackage(
      join(scopeDir, 'dsh-client-ui-theme'),
      { name: '@deepseek-ai/dsh-client-ui-theme' },
      {
        'lib/client.js': 'export const themeToken = "optional-sibling-token"',
      },
    )

    const bundles = collectBundleFiles(dshDir)
    const combined = bundles.map((b) => b.content).join('\n')

    expect(combined).toContain('root-lib-token')
    expect(combined).toContain('--root-css-token')
    expect(combined).toContain('nested-runtime-token')
    expect(combined).toContain('nested-dist-token')
    expect(combined).toContain('hoisted-transitive-token')
    expect(combined).toContain('optional-sibling-token')
    expect(combined).not.toContain('non-client-lib-token')
  })

  it('scans direct @deepseek-ai sibling layout even without a node_modules parent', () => {
    const root = makeTempDir()
    const scopeDir = join(root, '@deepseek-ai')
    const dshDir = join(scopeDir, 'dsh')

    writePackage(
      dshDir,
      {
        name: '@deepseek-ai/dsh',
        dependencies: {
          '@deepseek-ai/dsh-client-slots': 'workspace:*',
        },
      },
      { 'dist/index.js': 'const host = "host-entry"' },
    )

    writePackage(
      join(scopeDir, 'dsh-client-slots'),
      { name: '@deepseek-ai/dsh-client-slots' },
      { 'lib/client.js': 'export const slot = "settings.section"' },
    )

    const bundles = collectBundleFiles(dshDir)
    expect(bundles.map((b) => b.content).join('\n')).toContain('settings.section')
  })

  it('ignores unrelated siblings, unlisted packages, and devDependencies to avoid false positives', () => {
    const root = makeTempDir()
    const scopeDir = join(root, 'node_modules', '@deepseek-ai')
    const dshDir = join(scopeDir, 'dsh')

    writePackage(
      dshDir,
      {
        name: '@deepseek-ai/dsh',
        version: '0.2.0',
        dependencies: {
          '@deepseek-ai/dsh-client-ui-primitives': '^0.2.0',
          '@deepseek-ai/cordis': '^1.0.0',
        },
        devDependencies: {
          '@deepseek-ai/dsh-dev-tools': '^0.2.0',
        },
      },
      {
        'dist/index.js': 'const hostShell = "_frame _sidebarCol"',
      },
    )

    writePackage(
      join(scopeDir, 'dsh-client-ui-primitives'),
      { name: '@deepseek-ai/dsh-client-ui-primitives' },
      {
        'lib/client.js': 'export const button = "_primary"',
      },
    )

    // Unrelated third-party sibling carrying a host contract token (`data-composer-card`)
    writePackage(
      join(scopeDir, 'dsh-thirdparty-plugin'),
      { name: '@deepseek-ai/dsh-thirdparty-plugin' },
      {
        'lib/client.js': 'const leaked = "data-composer-card"',
        'dist/plugin.css': '[data-composer-card] { color: red; }',
      },
    )

    // Nested unlisted leftover package under dsh/node_modules/@deepseek-ai/
    writePackage(
      join(dshDir, 'node_modules', '@deepseek-ai', 'dsh-stale-pkg'),
      { name: '@deepseek-ai/dsh-stale-pkg' },
      {
        'dist/stale.js': 'const stale = "stale-pkg-token"',
      },
    )

    // devDependency only (must not be traversed)
    writePackage(
      join(scopeDir, 'dsh-dev-tools'),
      { name: '@deepseek-ai/dsh-dev-tools' },
      {
        'dist/dev.js': 'const devOnly = "dev-only-token"',
      },
    )

    // Non-dsh-@deepseek-ai package (must not be followed)
    writePackage(
      join(scopeDir, 'cordis'),
      { name: '@deepseek-ai/cordis' },
      {
        'dist/cordis.js': 'const cordis = "cordis-token"',
      },
    )

    const bundles = collectBundleFiles(dshDir)
    const combined = bundles.map((b) => b.content).join('\n')

    expect(combined).toContain('_frame _sidebarCol')
    expect(combined).toContain('_primary')
    expect(combined).not.toContain('data-composer-card')
    expect(combined).not.toContain('stale-pkg-token')
    expect(combined).not.toContain('dev-only-token')
    expect(combined).not.toContain('cordis-token')

    const report = checkHostDrift(dshDir)
    const composerContract = report.results.find((r) => r.contract.token === 'data-composer-card')
    expect(composerContract).toBeDefined()
    expect(composerContract?.found).toBe(false)
    expect(composerContract?.hitFiles).toEqual([])
  })

  it('terminates cleanly on circular dependencies and deduplicates symlinked paths', () => {
    const root = makeTempDir()
    const scopeDir = join(root, 'node_modules', '@deepseek-ai')
    const dshDir = join(scopeDir, 'dsh')

    writePackage(
      dshDir,
      {
        name: '@deepseek-ai/dsh',
        dependencies: {
          '@deepseek-ai/dsh-a': '^1.0.0',
        },
      },
      { 'dist/root.js': 'const r = "root-cycle"' },
    )

    const pkgADir = join(scopeDir, 'dsh-a')
    writePackage(
      pkgADir,
      {
        name: '@deepseek-ai/dsh-a',
        dependencies: {
          '@deepseek-ai/dsh-b': '^1.0.0',
        },
      },
      { 'lib/client.js': 'export const a = "pkg-a-cycle"' },
    )

    writePackage(
      join(scopeDir, 'dsh-b'),
      {
        name: '@deepseek-ai/dsh-b',
        dependencies: {
          '@deepseek-ai/dsh-a': '^1.0.0',
          '@deepseek-ai/dsh': '^1.0.0',
        },
      },
      { 'dist/b.js': 'export const b = "pkg-b-cycle"' },
    )

    // Nested symlink pointing back to the same hoisted dsh-a package
    const nestedScope = join(dshDir, 'node_modules', '@deepseek-ai')
    mkdirSync(nestedScope, { recursive: true })
    symlinkSync(pkgADir, join(nestedScope, 'dsh-a-alias'), 'junction')
    writeFileSync(
      join(dshDir, 'package.json'),
      JSON.stringify({
        name: '@deepseek-ai/dsh',
        dependencies: {
          '@deepseek-ai/dsh-a': '^1.0.0',
          '@deepseek-ai/dsh-a-alias': '^1.0.0',
        },
      }),
      'utf8',
    )

    const bundles = collectBundleFiles(dshDir)
    expect(bundles.filter((b) => b.content.includes('pkg-a-cycle'))).toHaveLength(1)
    expect(bundles.filter((b) => b.content.includes('pkg-b-cycle'))).toHaveLength(1)
    expect(bundles.filter((b) => b.content.includes('root-cycle'))).toHaveLength(1)
  })

  it('prefers realpath ancestor node_modules (.pnpm layout) over symlinked hoisted siblings', () => {
    const root = makeTempDir()
    const pnpmStore = join(root, 'node_modules', '.pnpm')
    const dshSlot = join(pnpmStore, '@deepseek-ai+dsh@0.2.0', 'node_modules', '@deepseek-ai')
    const dshRealDir = join(dshSlot, 'dsh')
    const runtimeRealDir = join(pnpmStore, '@deepseek-ai+dsh-client-runtime@0.2.0', 'node_modules', '@deepseek-ai', 'dsh-client-runtime')
    const hoistedScope = join(root, 'node_modules', '@deepseek-ai')

    writePackage(
      dshRealDir,
      {
        name: '@deepseek-ai/dsh',
        version: '0.2.0',
        dependencies: {
          '@deepseek-ai/dsh-client-runtime': '0.2.0',
        },
      },
      {
        'lib/index.js': 'export const dshRoot = true',
      },
    )
    writePackage(
      runtimeRealDir,
      {
        name: '@deepseek-ai/dsh-client-runtime',
        version: '0.2.0',
      },
      {
        'lib/client.js': 'export const source = "pnpm-peer-token"',
      },
    )
    // Link peer runtime into dsh's .pnpm virtual store slot
    symlinkSync(runtimeRealDir, join(dshSlot, 'dsh-client-runtime'), 'junction')
    // Link top-level dsh symlink and an incompatible hoisted runtime sibling
    mkdirSync(hoistedScope, { recursive: true })
    symlinkSync(dshRealDir, join(hoistedScope, 'dsh'), 'junction')
    writePackage(
      join(hoistedScope, 'dsh-client-runtime'),
      {
        name: '@deepseek-ai/dsh-client-runtime',
        version: '0.1.0',
      },
      {
        'lib/client.js': 'export const source = "wrong-hoisted-token"',
      },
    )

    const bundles = collectBundleFiles(join(hoistedScope, 'dsh'))
    const combined = bundles.map((b) => b.content).join('\n')
    expect(combined).toContain('pnpm-peer-token')
    expect(combined).not.toContain('wrong-hoisted-token')
  })

  it('collects symlinked bundle files and directories while ignoring symlink cycles and dangling links', () => {
    const root = makeTempDir()
    const dshDir = join(root, 'node_modules', '@deepseek-ai', 'dsh')
    const externalDir = join(root, 'external-assets')

    writePackage(
      dshDir,
      { name: '@deepseek-ai/dsh', version: '0.2.0' },
      { 'lib/base.js': 'export const base = "base-token"' },
    )
    mkdirSync(join(externalDir, 'nested'), { recursive: true })
    writeFileSync(join(externalDir, 'linked-bundle.js'), 'export const linked = "symlinked-js-token"', 'utf8')
    writeFileSync(join(externalDir, 'linked-style.css'), '.x { color: var(--symlinked-css-token); }', 'utf8')
    writeFileSync(join(externalDir, 'nested', 'dir-bundle.js'), 'export const fromDir = "symlinked-dir-token"', 'utf8')

    mkdirSync(join(dshDir, 'dist'), { recursive: true })
    symlinkSync(join(externalDir, 'linked-bundle.js'), join(dshDir, 'dist', 'linked.js'), 'file')
    symlinkSync(join(externalDir, 'linked-style.css'), join(dshDir, 'dist', 'linked.css'), 'file')
    symlinkSync(join(externalDir, 'nested'), join(dshDir, 'dist', 'linked-dir'), 'junction')
    symlinkSync(join(dshDir, 'dist'), join(externalDir, 'nested', 'cycle-back'), 'junction')
    symlinkSync(join(root, 'does-not-exist.js'), join(dshDir, 'dist', 'dangling.js'), 'file')

    const bundles = collectBundleFiles(dshDir)
    const combined = bundles.map((b) => b.content).join('\n')
    expect(combined).toContain('base-token')
    expect(combined).toContain('symlinked-js-token')
    expect(combined).toContain('--symlinked-css-token')
    expect(combined).toContain('symlinked-dir-token')
    expect(bundles.filter((b) => b.content.includes('symlinked-dir-token'))).toHaveLength(1)
  })
})
