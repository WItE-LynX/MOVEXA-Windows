export interface Cue {
  start: number
  end: number
  text: string
}

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      try {
        return String.fromCodePoint(parseInt(h, 16))
      } catch {
        return ''
      }
    })
    .replace(/&#(\d+);/g, (_, d) => {
      try {
        return String.fromCodePoint(parseInt(d, 10))
      } catch {
        return ''
      }
    })
}

function cleanCueText(raw: string): string {
  return decodeEntities(
    raw
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\r/g, '')
  ).trim()
}

function parseTimestamp(input: string): number {
  const s = input.trim().replace(',', '.')
  const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/)
  if (!m) return NaN
  const h = m[1] ? parseInt(m[1], 10) : 0
  const min = parseInt(m[2], 10)
  const sec = parseFloat(m[3])
  if (!Number.isFinite(h) || !Number.isFinite(min) || !Number.isFinite(sec)) return NaN
  return h * 3600 + min * 60 + sec
}

const TIME_RE = /(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})/

function parseTimeToken(token: string): number {
  const m = token.match(TIME_RE)
  if (!m) return NaN
  const h = m[1] ? parseInt(m[1], 10) : 0
  const min = parseInt(m[2], 10)
  const sec = parseInt(m[3], 10)
  const ms = parseInt(m[4].padEnd(3, '0').slice(0, 3), 10)
  return h * 3600 + min * 60 + sec + ms / 1000
}

function parseAss(raw: string): Cue[] {
  const cues: Cue[] = []
  const lines = raw.split(/\r?\n/)
  for (const line of lines) {
    const m = line.match(/^Dialogue:\s*[^,]*,([^,]*),([^,]*),(.*)$/i)
    if (!m) continue
    const start = parseTimestamp(m[1])
    const end = parseTimestamp(m[2])
    const fields = m[3].split(',')
    const text = cleanCueText(fields.slice(8).join(',') || '')
    const clean = text.replace(/\\N/g, '\n').replace(/\\n/g, '\n').replace(/\\h/g, ' ')
    if (Number.isFinite(start) && Number.isFinite(end) && clean) {
      cues.push({ start, end, text: clean })
    }
  }
  return cues
}

/** Parses SubRip (.srt), WebVTT (.vtt) and basic ASS/SSA subtitle payloads. */
export function parseSubtitle(raw: string): Cue[] {
  if (!raw) return []
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (/^\s*\[Script Info\]/i.test(text) || /^Dialogue:/im.test(text)) {
    const ass = parseAss(text)
    if (ass.length > 0) return ass.sort((a, b) => a.start - b.start)
  }

  const cues: Cue[] = []
  const blocks = text.split(/\n{2,}/)
  for (const rawBlock of blocks) {
    const block = rawBlock.trim()
    if (!block) continue
    if (/^WEBVTT/i.test(block) && !block.includes('-->')) continue
    if (/^NOTE(\s|$)/.test(block)) continue
    const lines = block.split('\n')
    const arrowIdx = lines.findIndex((l) => l.includes('-->'))
    if (arrowIdx < 0) continue
    const timing = lines[arrowIdx]
    const parts = timing.split('-->')
    if (parts.length < 2) continue
    const start = parseTimeToken(parts[0])
    const end = parseTimeToken(parts[1])
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    const body = cleanCueText(lines.slice(arrowIdx + 1).join('\n'))
    if (!body) continue
    cues.push({ start, end, text: body })
  }
  cues.sort((a, b) => a.start - b.start)
  return cues
}

/** Returns the true when a cue is active at time t (cheap for progressive playback). */
export function activeCuesAt(cues: Cue[], t: number): Cue[] {
  if (cues.length === 0) return []
  // Binary search for the last cue with start <= t.
  let lo = 0
  let hi = cues.length - 1
  let idx = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid].start <= t) {
      idx = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  if (idx < 0) return []
  const out: Cue[] = []
  // Walk backwards while cues may still be active (overlapping dialogue etc.).
  for (let i = idx; i >= 0 && i >= idx - 6; i--) {
    if (cues[i].start <= t && cues[i].end >= t) out.unshift(cues[i])
  }
  return out
}

/** Re-encodes an image-free subtitle payload as a Blob URL for <track> fallback (unused). */
export function cuesToVtt(cues: Cue[]): string {
  const fmt = (sec: number): string => {
    const ms = Math.max(0, Math.round(sec * 1000))
    const h = Math.floor(ms / 3600000)
    const m = Math.floor((ms % 3600000) / 60000)
    const s = Math.floor((ms % 60000) / 1000)
    const r = ms % 1000
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(r).padStart(3, '0')}`
  }
  const lines = ['WEBVTT', '']
  for (const cue of cues) {
    lines.push(`${fmt(cue.start)} --> ${fmt(cue.end)}`, cue.text, '')
  }
  return lines.join('\n')
}
