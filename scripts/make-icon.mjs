// Generates build/icon.svg, build/icon.png and build/icon.ico for MOVEXA for Windows.
// Rasterises with headless Chrome (no native deps) and packs the PNGs into a Vista+ .ico.
// Usage: node scripts/make-icon.mjs
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const buildDir = join(root, 'build')
const workDir = join(buildDir, '.icon-work')

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean)

const chrome = CHROME_CANDIDATES.find((p) => existsSync(p))
if (!chrome) {
  console.error('No Chromium browser found. Set CHROME_PATH to chrome.exe or msedge.exe.')
  process.exit(1)
}

/** Frosted Lynx app icon: obsidian glass tile, aurora glow, cyan→amethyst ring, frost-white lynx. */
const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="tile" x1="96" y1="36" x2="420" y2="476" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#16263f"/>
      <stop offset="0.5" stop-color="#0b0f1e"/>
      <stop offset="1" stop-color="#150f2c"/>
    </linearGradient>
    <linearGradient id="ring" x1="56" y1="36" x2="456" y2="476" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#7dd3fc"/>
      <stop offset="0.5" stop-color="#38bdf8"/>
      <stop offset="1" stop-color="#a78bfa"/>
    </linearGradient>
    <radialGradient id="glowA" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#38bdf8" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#38bdf8" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowB" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#a78bfa" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#a78bfa" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="fur" x1="256" y1="56" x2="256" y2="458" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#c9def3"/>
    </linearGradient>
    <linearGradient id="eye" x1="14" y1="23" x2="21" y2="28" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fde68a"/>
      <stop offset="1" stop-color="#f59e0b"/>
    </linearGradient>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="165%">
      <feDropShadow dx="0" dy="1.1" stdDeviation="1.4" flood-color="#020617" flood-opacity="0.62"/>
    </filter>
    <clipPath id="tileClip"><rect x="20" y="20" width="472" height="472" rx="114"/></clipPath>
  </defs>
  <rect x="20" y="20" width="472" height="472" rx="114" fill="url(#tile)"/>
  <g clip-path="url(#tileClip)">
    <circle cx="112" cy="84" r="236" fill="url(#glowA)"/>
    <circle cx="424" cy="436" r="232" fill="url(#glowB)"/>
    <path d="M20 352 L492 168 L492 206 L20 390 Z" fill="#7dd3fc" opacity="0.055"/>
    <path d="M20 404 L492 220 L492 236 L20 420 Z" fill="#a78bfa" opacity="0.05"/>
    <g opacity="0.5" fill="#e0f2fe">
      <circle cx="408" cy="120" r="3.2"/>
      <circle cx="100" cy="372" r="2.4"/>
      <circle cx="446" cy="252" r="2.2"/>
      <circle cx="72" cy="182" r="2"/>
    </g>
  </g>
  <rect x="23" y="23" width="466" height="466" rx="111" fill="none" stroke="url(#ring)" stroke-width="6"/>
  <rect x="35" y="35" width="442" height="442" rx="100" fill="none" stroke="#ffffff" stroke-opacity="0.08" stroke-width="2"/>
  <g filter="url(#shadow)" transform="translate(256 256) scale(11.4) translate(-23.5 -23.5)">
    <!-- ears -->
    <path d="M10.2 18.4 L12.4 6.6 L21.8 12 Z" fill="url(#fur)"/>
    <path d="M37.8 18.4 L35.6 6.6 L26.2 12 Z" fill="url(#fur)"/>
    <path d="M13.6 14.4 L14.2 10.2 L17.6 12.4 Z" fill="#38bdf8"/>
    <path d="M34.4 14.4 L33.8 10.2 L30.4 12.4 Z" fill="#a78bfa"/>
    <!-- cheek tufts -->
    <path d="M12.4 23.6 L6.4 28.2 L12.8 29.4 Z" fill="url(#fur)"/>
    <path d="M35.6 23.6 L41.6 28.2 L35.2 29.4 Z" fill="url(#fur)"/>
    <path d="M15.4 31.4 L11.8 35.8 L18.6 35 Z" fill="url(#fur)"/>
    <path d="M32.6 31.4 L36.2 35.8 L29.4 35 Z" fill="url(#fur)"/>
    <!-- head -->
    <path d="M9.6 19.2 L24 14.2 L38.4 19.2 L36.6 27.8 L32.2 32 L29.6 37.8 L24 40.4 L18.4 37.8 L15.8 32 L11.4 27.8 Z" fill="url(#fur)"/>
    <!-- forehead mark -->
    <path d="M24 16.8 L25.5 19.6 L24 22.4 L22.5 19.6 Z" fill="#38bdf8" opacity="0.9"/>
    <!-- eyes -->
    <path d="M14.2 23.2 L20.9 24.7 L17.1 27.8 Z" fill="url(#eye)"/>
    <path d="M33.8 23.2 L27.1 24.7 L30.9 27.8 Z" fill="url(#eye)"/>
    <path d="M15.6 24.1 L19.6 25 L17.3 27 Z" fill="#1c1206" opacity="0.85"/>
    <path d="M32.4 24.1 L28.4 25 L30.7 27 Z" fill="#1c1206" opacity="0.85"/>
    <!-- nose + mouth -->
    <path d="M21.7 30.2 L26.3 30.2 L24 32.9 Z" fill="#0b1220"/>
    <path d="M24 32.9 L24 34.4 M24 34.4 Q22.4 36.1 20.8 34.5 M24 34.4 Q25.6 36.1 27.2 34.5" stroke="#0b1220" stroke-width="1.15" stroke-linecap="round" fill="none"/>
  </g>
</svg>
`

mkdirSync(buildDir, { recursive: true })
rmSync(workDir, { recursive: true, force: true })
mkdirSync(workDir, { recursive: true })

const svgPath = join(buildDir, 'icon.svg')
writeFileSync(svgPath, ICON_SVG, 'utf8')

const htmlPath = join(workDir, 'icon.html')
writeFileSync(
  htmlPath,
  `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}svg{display:block;width:100vw;height:100vh}</style></head><body>${ICON_SVG}</body></html>`,
  'utf8'
)

const SIZES = [512, 256, 128, 64, 48, 32, 24, 16]
const icoSizes = [256, 128, 64, 48, 32, 24, 16]

function render(size) {
  const out = join(workDir, `icon-${size}.png`)
  const profile = mkdtempSync(join(tmpdir(), 'movexa-icon-'))
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--force-device-scale-factor=1',
    '--default-background-color=00000000',
    `--user-data-dir=${profile}`,
    `--window-size=${size},${size}`,
    `--screenshot=${out}`,
    pathToFileURL(htmlPath).href
  ]
  const res = spawnSync(chrome, args, { encoding: 'utf8', timeout: 60000, windowsHide: true })
  try {
    rmSync(profile, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
  if (!existsSync(out)) {
    console.error(`Failed to rasterise ${size}px icon (exit ${res.status}):\n${res.stderr || ''}`)
    process.exit(1)
  }
  return readFileSync(out)
}

const pngs = new Map()
for (const size of SIZES) {
  pngs.set(size, render(size))
  console.log(`rendered ${size}x${size}`)
}

writeFileSync(join(buildDir, 'icon.png'), pngs.get(512))

// Pack PNG-encoded images into an ICO container.
const entries = icoSizes.map((size) => ({ size, data: pngs.get(size) }))
const headerSize = 6 + entries.length * 16
let offset = headerSize
const dir = Buffer.alloc(headerSize)
dir.writeUInt16LE(0, 0)
dir.writeUInt16LE(1, 2)
dir.writeUInt16LE(entries.length, 4)
entries.forEach((entry, i) => {
  const base = 6 + i * 16
  dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, base)
  dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, base + 1)
  dir.writeUInt8(0, base + 2)
  dir.writeUInt8(0, base + 3)
  dir.writeUInt16LE(1, base + 4)
  dir.writeUInt16LE(32, base + 6)
  dir.writeUInt32LE(entry.data.length, base + 8)
  dir.writeUInt32LE(offset, base + 12)
  offset += entry.data.length
})
const ico = Buffer.concat([dir, ...entries.map((e) => e.data)])
writeFileSync(join(buildDir, 'icon.ico'), ico)
rmSync(workDir, { recursive: true, force: true })

console.log(`wrote build/icon.ico (${ico.length} bytes, ${entries.length} sizes), build/icon.png, build/icon.svg`)
