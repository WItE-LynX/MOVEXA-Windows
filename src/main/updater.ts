import type { UpdateInfo } from '../shared/types'
import { isNewerVersion } from '../shared/util'
import { netRequestBytes } from './http'

const RELEASE_API = 'https://api.github.com/repos/WItE-LynX/MOVEXA-Windows/releases/latest'

export async function checkForUpdate(currentVersion: string): Promise<UpdateInfo | null> {
  const res = await netRequestBytes(RELEASE_API, {
    timeoutMs: 15000,
    maxBytes: 1024 * 1024,
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'MOVEXA-Windows'
    }
  })
  if (res.status === 404) return null
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Update check failed (HTTP ${res.status})`)
  }
  let data: Record<string, unknown>
  try {
    data = JSON.parse(new TextDecoder('utf-8').decode(res.bytes)) as Record<string, unknown>
  } catch {
    throw new Error('Update check returned invalid JSON')
  }
  const tag = typeof data.tag_name === 'string' ? data.tag_name : ''
  const version = tag.replace(/^v/i, '')
  if (!version || !isNewerVersion(version, currentVersion)) return null
  const assets = Array.isArray(data.assets) ? (data.assets as Record<string, unknown>[]) : []
  const exeAsset =
    assets.find((a) => typeof a.name === 'string' && /setup.*\.exe$/i.test(a.name)) ??
    assets.find((a) => typeof a.name === 'string' && /\.exe$/i.test(a.name))
  return {
    version,
    tag: tag || `v${version}`,
    url: typeof data.html_url === 'string' ? data.html_url : 'https://github.com/WItE-LynX/MOVEXA-Windows/releases',
    notes: typeof data.body === 'string' ? data.body : '',
    publishedAt: typeof data.published_at === 'string' ? data.published_at : '',
    downloadUrl: typeof exeAsset?.browser_download_url === 'string' ? exeAsset.browser_download_url : undefined
  }
}
