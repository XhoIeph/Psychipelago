'use client'

import { InteractiveCardLink } from '@/components/InteractiveCardLink'
import { ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { PSY_FILTERS, psyCategoryLabel } from '@/lib/psy/categories'
import { FAMILY_DESCRIPTIONS, FAMILY_TITLES, versionFamily } from '@/lib/psy/versions'

gsap.registerPlugin(useGSAP)

export type PsyScale = {
  id: string
  name: string
  fullName: string
  category: string
  questionCount: number
  description: string
}

function groupVersions(items: PsyScale[]) {
  const grouped = new Map<string, { base: PsyScale; count: number }>()
  for (const item of items) {
    const key = versionFamily(item.id) ?? item.id
    const row = grouped.get(key)
    if (row) {
      row.count++
      if (item.id === key) row.base = item
    } else {
      grouped.set(key, { base: item, count: 1 })
    }
  }
  return Array.from(grouped)
}

export function PsyCatalogue({ items }: { items: PsyScale[] }) {
  const [active, setActive] = useState('all')
  const rootRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLUListElement>(null)
  const filters = useMemo(() => PSY_FILTERS.filter((filter) =>
    filter.id === 'all' || items.some((item) => item.category === filter.category),
  ), [items])

  useEffect(() => {
    const cat = new URLSearchParams(window.location.search).get('cat')
    if (cat && filters.some((f) => f.id === cat)) setActive(cat)
  }, [filters])

  const filter = filters.find((f) => f.id === active) ?? PSY_FILTERS[0]

  const visible = useMemo(
    () => filter.id === 'all' ? items : items.filter((item) => item.category === filter.category),
    [items, filter]
  )
  const rows = useMemo(() => groupVersions(visible), [visible])

  useGSAP(
    () => {
      const list = gridRef.current
      if (!list) return
      const cards = Array.from(list.children) as HTMLElement[]
      if (!cards.length) return
      const media = gsap.matchMedia()
      media.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.killTweensOf(cards)
        gsap.fromTo(
          cards,
          { opacity: 0, y: 12 },
          {
            opacity: 1,
            y: 0,
            duration: 0.34,
            stagger: { each: 0.016, amount: Math.min(0.24, cards.length * 0.016) },
            ease: 'power3.out',
            overwrite: 'auto',
            clearProps: 'transform,opacity',
          },
        )
      })
      return () => media.revert()
    },
    { scope: rootRef, dependencies: [active] },
  )

  return (
    <div className="tc-psy" ref={rootRef}>
      <header className="tc-psy-head">
        <h1>量表库</h1>
      </header>

      <div className="tc-psy-filters" role="group" aria-label="按分类筛选量表">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            className="tc-psy-chip"
            data-filter={f.id}
            aria-pressed={f.id === active}
            onClick={() => setActive(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="tc-psy-empty">这个分类下还没有量表。</p>
      ) : (
        <ul className="tc-psy-grid" ref={gridRef}>
          {rows.map(([key, { base, count }]) => (
            <li key={key}>
              <InteractiveCardLink href={`/psy/${base.id}/`} className="tc-psy-card">
                <h2 className="tc-psy-card-name">
                  <span className="tc-psy-card-code" lang="en">{base.name}</span>
                  <span className="tc-psy-card-full-name">{FAMILY_TITLES[key] ?? base.fullName}</span>
                </h2>
                <p className="tc-psy-card-desc">{FAMILY_DESCRIPTIONS[key] ?? base.description}</p>

                <div className="tc-psy-card-foot">
                  <span className="tc-psy-card-meta">
                    <span className="tc-lead-tag">{psyCategoryLabel(base.category)}</span>
                    {count === 1 && <span>{base.questionCount} 题</span>}
                  </span>
                  <span className="tc-psy-card-cta" aria-hidden="true">
                    查看量表
                    <ChevronRight size={16} aria-hidden="true" />
                  </span>
                </div>
              </InteractiveCardLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
