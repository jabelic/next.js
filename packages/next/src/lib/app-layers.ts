import { realpathSync, statSync } from 'fs'
import { createRequire } from 'module'
import { isAbsolute, join, relative, resolve, sep } from 'path'
import type { NextConfigComplete } from '../server/config-shared'
import { normalizePathSep } from '../shared/lib/page-path/normalize-path-sep'

export function resolveAppLayerDirs(
  config: NextConfigComplete,
  projectDir: string,
  appDir: string | undefined,
  turbopack = true
): string[] {
  const layers = config.experimental.appLayers
  if (!layers?.length) return []
  if (!turbopack || !appDir) {
    throw new Error(
      'experimental.appLayers requires Turbopack and a local app/ or src/app/ directory.'
    )
  }

  const requireFromApp = createRequire(join(projectDir, 'package.json'))
  const root = realpathSync(
    config.turbopack?.root || config.outputFileTracingRoot || projectDir
  )
  const result = new Set<string>()

  for (const layer of layers) {
    let layerAppDir: string
    try {
      const packageDir =
        layer === '.' || layer === '..' || /^\.\.?[\\/]/.test(layer)
          ? resolve(projectDir, layer)
          : resolve(requireFromApp.resolve(`${layer}/package.json`), '..')
      layerAppDir = realpathSync(join(packageDir, 'app'))
      if (!statSync(layerAppDir).isDirectory())
        throw new Error('app/ is not a directory')
    } catch (cause) {
      throw new Error(
        `Cannot load App Router layer "${layer}". Provide a relative directory or an installed package that exposes its package.json and contains app/.`,
        { cause }
      )
    }

    if (!pathIsWithin(root, layerAppDir)) {
      throw new Error(
        `App Router layer "${layer}" is outside the Turbopack root. Set turbopack.root to a directory containing the app and its layers.`
      )
    }
    if (layerAppDir === realpathSync(appDir)) {
      throw new Error(
        `App Router layer "${layer}" resolves to the host app directory.`
      )
    }
    result.add(layerAppDir)
  }

  return [...result]
}

export function pathIsWithin(dir: string, file: string): boolean {
  const offset = relative(dir, file)
  return (
    offset !== '..' && !offset.startsWith('..' + sep) && !isAbsolute(offset)
  )
}

// Match the native scanner: skip private directories, and key by segment and
// convention instead of the file extension.
export function appLayerFileKey(
  relativePath: string,
  pageExtensions: readonly string[]
) {
  const parts = normalizePathSep(relativePath).split('/')
  const file = parts.pop()!
  const dot = file.indexOf('.')
  if (
    dot === -1 ||
    parts.some((part) => part.startsWith('_')) ||
    file.endsWith('.d.ts')
  ) {
    return
  }
  const convention = file.slice(0, dot)
  if (
    (convention === 'page' || convention === 'layout') &&
    pageExtensions.includes(file.slice(dot + 1))
  ) {
    return [...parts, convention].join('/')
  }
}

export function collectInheritedAppLayerFiles(
  hostFiles: Iterable<string>,
  layerFiles: Iterable<readonly [dir: string, files: string[]]>,
  pageExtensions: readonly string[]
): Map<string, { dir: string; relativePath: string }> {
  const seen = new Set<string>()
  for (const file of hostFiles) {
    const key = appLayerFileKey(file, pageExtensions)
    if (key) seen.add(key)
  }

  const inherited = new Map<string, { dir: string; relativePath: string }>()
  for (const [dir, files] of layerFiles) {
    // The Rust scanner reads filenames in ascending order and retains the last
    // file for a convention within one directory.
    for (const relativePath of files.sort().reverse()) {
      const key = appLayerFileKey(relativePath, pageExtensions)
      if (!key || seen.has(key)) continue
      seen.add(key)
      inherited.set(join(dir, relativePath), { dir, relativePath })
    }
  }
  return inherited
}
