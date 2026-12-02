import raw from '@/data/psy/catalogue.json'
import type { PsyCatalogueItem } from './types'

export const CATALOGUE_ITEMS: PsyCatalogueItem[] = raw.items.map(({ exposure, ...item }) => {
  if (exposure === undefined) return item
  if (exposure === 'criterion-a' || exposure === 'lec5') return { ...item, exposure }
  throw new Error(`Unknown exposure form for ${item.id}: ${exposure}`)
})
export const CATALOGUE_BY_ID = new Map(CATALOGUE_ITEMS.map((item) => [item.id, item]))
