import test from 'node:test'
import assert from 'node:assert/strict'
import { PSY_FILTERS, psyCategoryLabel } from '../lib/psy/categories.ts'
import catalogue from '../data/psy/catalogue.json' with { type: 'json' }

test('困扰与支持量表显示为「其他」，仍归入同一个筛选分类', () => {
  const filter = PSY_FILTERS.find(({ id }) => id === 'support')
  const items = catalogue.items.filter(({ category }) => category === filter.category)
  assert.equal(filter.label, '其他')
  assert.ok(items.length > 0)
  assert.ok(items.every(({ category }) => psyCategoryLabel(category) === '其他'))
})
