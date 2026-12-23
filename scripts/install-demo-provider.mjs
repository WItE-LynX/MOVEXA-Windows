// Installs the local Lynx Demo fixture (scripts/demo-provider) into a data
// directory so it can be picked by the capture harness or a manual test run.
//
// Usage: node scripts/install-demo-provider.mjs <dataDir> [id]
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dataDir = resolve(process.argv[2] || '')
if (!process.argv[2]) {
  console.error('Usage: node scripts/install-demo-provider.mjs <dataDir> [id]')
  process.exit(2)
}
const id = process.argv[3] || 'lynxdemo'
const src = join(__dirname, 'demo-provider', 'provider.js')
const code = readFileSync(src)
const sha256 = createHash('sha256').update(code).digest('hex')
const dir = join(dataDir, 'providers', id)
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'provider.js'), code)
const now = Date.now()
const meta = {
  id,
  name: 'Lynx Demo',
  version: '1.0.0',
  type: 'anime',
  lang: 'en',
  description: 'Local player test fixture (public sample streams).',
  domain: 'https://example.invalid',
  sourceUrl: '',
  iconUrl: '',
  nsfw: false,
  repoUrl: '',
  sha256,
  scriptUrl: '',
  installedAt: now,
  updatedAt: now,
  enabled: true,
  info: { name: 'Lynx Demo', lang: 'en', baseUrl: 'https://example.invalid', logo: '', type: 'anime', version: '1.0.0' }
}
writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8')
const iconSrc = join(__dirname, '..', 'build', 'icon.png')
if (existsSync(iconSrc)) copyFileSync(iconSrc, join(dir, 'icon.png'))
console.log(`[demo-provider] installed "${id}" into ${dir} (sha256 ${sha256.slice(0, 12)}…)`)
