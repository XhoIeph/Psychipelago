/**
 * Local-only helpers for the data console: project root, .env.local access, git status.
 * The Amap service key never leaves this process unmasked.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, copyFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const ENV_FILE = '.env.local'
export const KEY_NAME = 'AMAP_WEB_SERVICE_KEY'

export type GitInfo = { branch: string; dirty: number; error?: string }

function parseEnv(text: string): Map<string, string> {
  const values = new Map<string, string>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    values.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim())
  }
  return values
}

/** Read the service key from the process env or .env.local, without exposing it. */
export function getAmapKey(root = PROJECT_ROOT): string | null {
  const fromEnv = process.env[KEY_NAME]?.trim()
  if (fromEnv) return fromEnv
  const file = resolve(root, ENV_FILE)
  if (!existsSync(file)) return null
  const value = parseEnv(readFileSync(file, 'utf8')).get(KEY_NAME)?.trim()
  return value ? value : null
}

export function keyConfigured(root = PROJECT_ROOT): boolean {
  return getAmapKey(root) !== null
}

/** Only the last four characters may be shown in the UI or API responses. */
export function maskKey(key: string | null): string | null {
  if (!key) return null
  return key.length <= 4 ? '••••' : `••••${key.slice(-4)}`
}

export function gitInfo(root = PROJECT_ROOT): GitInfo {
  try {
    const branch = execFileSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' }).trim()
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' })
    const dirty = status.split(/\r?\n/).filter((line) => line.trim().length > 0).length
    return { branch: branch || '(detached)', dirty }
  } catch (error) {
    return { branch: '(unknown)', dirty: 0, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Write the key into .env.local, keeping a one-generation backup.
 * Used by the M2 config screen; M1 only reads the key to decide whether geocode can run.
 */
export function writeAmapKey(root: string, key: string): { masked: string; backup: string | null } {
  const file = resolve(root, ENV_FILE)
  const backupFile = `${file}.bak`
  if (existsSync(file)) copyFileSync(file, backupFile)
  const current = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const lines = current.split(/\r?\n/).filter((line) => !line.startsWith(`${KEY_NAME}=`))
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  lines.push(`${KEY_NAME}=${key}`)
  writeFileSync(file, `${lines.join('\n')}\n`, 'utf8')
  return { masked: maskKey(key) ?? '', backup: existsSync(backupFile) ? backupFile : null }
}
