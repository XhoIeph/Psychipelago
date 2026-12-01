/**
 * Design tokens are lifted from app/globals.css at startup so the console
 * follows the site palette instead of keeping a copy. app/ is never modified.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const TOKEN_PREFIX = '--tc-'

function block(css: string, selector: RegExp): string[] {
  const match = selector.exec(css)
  if (!match) return []
  return match[1]
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith(TOKEN_PREFIX))
}

export function extractTokens(css: string): { light: string[]; dark: string[] } {
  return {
    light: block(css, /:root\s*\{([\s\S]*?)\}/u),
    dark: block(css, /:root\[data-theme="dark"\]\s*\{([\s\S]*?)\}/u),
  }
}

export function tokensCss(css: string): string {
  const { light, dark } = extractTokens(css)
  const parts: string[] = []
  if (light.length > 0) parts.push(`:root {\n  ${light.join('\n  ')}\n}`)
  if (dark.length > 0) parts.push(`:root[data-theme="dark"] {\n  ${dark.join('\n  ')}\n}`)
  return `${parts.join('\n\n')}\n`
}

export function readSiteTokens(root: string): string {
  const css = readFileSync(resolve(root, 'app/globals.css'), 'utf8')
  return tokensCss(css)
}
