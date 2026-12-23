// Runs the live provider smoke test inside Electron with an isolated data dir.
// Usage: node scripts/run-smoke.mjs [--keep]
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'

const require = createRequire(import.meta.url)
const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const electronPath = require('electron')
const keep = process.argv.includes('--keep')
const dataDir = join(os.tmpdir(), 'movexa-smoke-data')
if (existsSync(dataDir)) rmSync(dataDir, { recursive: true, force: true })
mkdirSync(dataDir, { recursive: true })

if (!existsSync(join(root, 'out', 'main', 'index.js'))) {
  console.error('Build output missing. Run "npm run build" first.')
  process.exit(2)
}

const child = spawn(electronPath, ['.', '--smoke', `--data-dir=${dataDir}`], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' }
})

child.on('exit', (code) => {
  const reportFile = join(dataDir, 'smoke-report.json')
  if (existsSync(reportFile)) {
    try {
      const report = JSON.parse(readFileSync(reportFile, 'utf8'))
      console.log(`\nSmoke finished: ${report.failures} failure(s) across ${report.providers?.length ?? 0} providers.`)
      for (const p of report.providers ?? []) {
        console.log(`\n== ${p.id} ==`)
        for (const [k, v] of Object.entries(p.steps ?? {})) console.log(`  ${k}: ${v}`)
        if (p.error) console.log(`  error: ${p.error}`)
      }
      if (report.fatal) console.log(`  fatal: ${report.fatal}`)
    } catch (err) {
      console.error('Could not read smoke report:', err.message)
    }
  }
  if (!keep && existsSync(dataDir)) {
    try {
      rmSync(dataDir, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
  process.exit(code ?? 1)
})
