#!/usr/bin/env node
/**
 * Check whether the official npm `freebuff` package exposes `--acp`.
 *
 * This is a fork-only release watcher. It runs `freebuff --help` once for the
 * requested version, which prints help and exits before any login or prompt.
 * It never sends an ACP `session/prompt` and never uses a self-built binary.
 *
 * Usage:
 *   node .github/scripts/check-freebuff-acp.mjs --version 0.2.38
 *   node .github/scripts/check-freebuff-acp.mjs --version 0.2.38 \
 *     --cache-dir .acp-watch-cache
 *
 * Exit codes:
 *   0  check completed (result is in result.txt; ready may be true or false)
 *   2  usage or check failure
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function value(flag) {
  const index = process.argv.indexOf(flag)
  return index === -1 ? undefined : process.argv[index + 1]
}

const version = value('--version')
const cacheDir = path.resolve(value('--cache-dir') ?? '.acp-watch-cache')

if (!version || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(
    'usage: node .github/scripts/check-freebuff-acp.mjs --version <x.y.z> [--cache-dir <dir>]',
  )
  process.exit(2)
}

fs.mkdirSync(cacheDir, { recursive: true })
const resultPath = path.join(cacheDir, 'result.txt')

// The cache key is the npm version, but check the file too: a partial or
// stale cache must never turn a different version into a false result.
if (fs.existsSync(resultPath)) {
  const cached = fs.readFileSync(resultPath, 'utf8')
  if (cached.split('\n').includes(`version=${version}`)) {
    process.stdout.write(cached)
    process.exit(0)
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'freebuff-acp-watch-'))
try {
  fs.mkdirSync(path.join(tmp, 'home'), { recursive: true })
  fs.mkdirSync(path.join(tmp, 'config'), { recursive: true })

  // `npm exec` installs the exact published package and its dependencies in
  // npm's cache, then runs its `freebuff` bin. `--help` is the only argument:
  // no --acp, no session/new, no session/prompt.
  const result = spawnSync(
    'npm',
    [
      'exec',
      '--yes',
      `--package=freebuff@${version}`,
      '--',
      'freebuff',
      '--help',
    ],
    {
      cwd: tmp,
      encoding: 'utf8',
      timeout: 240_000,
      env: {
        ...process.env,
        CI: '1',
        NO_COLOR: '1',
        HOME: path.join(tmp, 'home'),
        XDG_CONFIG_HOME: path.join(tmp, 'config'),
        npm_config_cache: path.join(tmp, 'npm-cache'),
      },
    },
  )

  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()

  if (result.error || result.status !== 0) {
    console.error(output.slice(-4000))
    console.error(
      `freebuff --help failed: ${result.error?.message ?? `exit ${result.status}`}`,
    )
    process.exit(2)
  }

  const ready = /(^|\s)--acp\b/m.test(output)
  const summary = [
    `ready=${ready}`,
    `version=${version}`,
    `checked_at=${new Date().toISOString()}`,
    '',
  ].join('\n')

  fs.writeFileSync(resultPath, summary)
  process.stdout.write(summary)
  console.log(
    ready
      ? 'READY: official freebuff exposes --acp'
      : 'NOT READY: official freebuff has no --acp',
  )
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
