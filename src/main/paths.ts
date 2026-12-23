import { app } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

export function dataDir(): string {
  return app.getPath('userData')
}

export function providersDir(): string {
  return join(dataDir(), 'providers')
}

export function providerDir(id: string): string {
  return join(providersDir(), id)
}

export function cacheDir(): string {
  return join(dataDir(), 'cache')
}

export function imageCacheDir(): string {
  return join(cacheDir(), 'images')
}

export function repoCacheFile(): string {
  return join(cacheDir(), 'repo.json')
}

export function logsDir(): string {
  return join(dataDir(), 'logs')
}

export function ensureDirs(): void {
  for (const dir of [dataDir(), providersDir(), cacheDir(), imageCacheDir(), logsDir()]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  }
}
