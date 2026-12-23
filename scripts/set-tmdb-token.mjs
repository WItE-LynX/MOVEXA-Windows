// Copies the TMDB read token from the local Android env file into MOVEXA's
// untracked user-data config (metadata.json). The token is never printed.
//
// Usage:
//   node scripts/set-tmdb-token.mjs [--from=<path-to-dev.json>] [--data-dir=<dir>]
//
// Defaults:
//   --from      D:\MOVEXA\app\env\dev.json (or MOVEXA_TMDB_ENV_FILE)
//   --data-dir  %APPDATA%\MOVEXA            (or MOVEXA_USER_DATA)

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

function arg(name) {
  const prefix = `--${name}=`
  const hit = process.argv.slice(2).find((a) => a.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : ''
}

const from = resolve(arg('from') || process.env.MOVEXA_TMDB_ENV_FILE || 'D:\\MOVEXA\\app\\env\\dev.json')
const dataDir = resolve(
  arg('data-dir') ||
    process.env.MOVEXA_USER_DATA ||
    join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'MOVEXA')
)

if (!existsSync(from)) {
  console.error(`Source env file not found: ${from}`)
  process.exit(1)
}

let parsed
try {
  parsed = JSON.parse(readFileSync(from, 'utf8'))
} catch {
  console.error('Source env file is not valid JSON.')
  process.exit(1)
}

const rawToken = typeof parsed?.TMDB_READ_TOKEN === 'string' ? parsed.TMDB_READ_TOKEN.trim() : ''
if (!rawToken || rawToken.toUpperCase() === 'REPLACE_ME') {
  console.error('TMDB_READ_TOKEN is missing or still a placeholder in the source env file.')
  process.exit(1)
}

if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true })
const target = join(dataDir, 'metadata.json')

let existing = {}
if (existsSync(target)) {
  try {
    existing = JSON.parse(readFileSync(target, 'utf8')) || {}
  } catch {
    existing = {}
  }
}

const next = {
  ...existing,
  tmdbReadToken: rawToken,
  language: typeof existing.language === 'string' && existing.language ? existing.language : 'en-US',
  region: typeof existing.region === 'string' && /^[A-Za-z]{2}$/.test(existing.region) ? existing.region.toUpperCase() : 'IN'
}
writeFileSync(target, JSON.stringify(next, null, 2), 'utf8')

console.log(`TMDB read token saved (length ${rawToken.length}, redacted) -> ${target}`)
console.log('The token is stored only in untracked user data and is never printed or logged by MOVEXA.')
