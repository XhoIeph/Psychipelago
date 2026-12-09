'use client'

import { useRef, useState, type PointerEvent } from 'react'
import { ArrowRight, BookOpen, Check, FileText, Search, X } from 'lucide-react'
import { TransitionLink } from '@/components/PageTransition'

const categories = ['全部资源', '概念整理', '专题文章'] as const
type Category = typeof categories[number]

const resources = [
  {
    category: '概念整理',
    title: '创伤与解离的常见概念',
    description: '从 CPTSD、DPDR、人格障碍与分离障碍了解相关概念和诊断边界。',
    action: '查看概念整理',
    href: '/resources/trauma-dissociation-basics/',
    icon: FileText,
  },
  {
    category: '专题文章',
    title: '创伤与解离：PTSD、CPTSD 与解离障碍',
    description: '按 PTSD、CPTSD、DID／解离障碍三大类梳理诊断、评估与治疗资料。',
    action: '阅读文章',
    href: '/resources/trauma-dissociation/',
    icon: BookOpen,
  },
] as const

function tiltCard(event: PointerEvent<HTMLAnchorElement>) {
  if (event.pointerType !== 'mouse') return
  const card = event.currentTarget
  const rect = card.getBoundingClientRect()
  const x = (event.clientX - rect.left) / rect.width * 2 - 1
  const y = (event.clientY - rect.top) / rect.height * 2 - 1
  card.style.setProperty('--tc-card-x', (y * 2.2).toFixed(2) + 'deg')
  card.style.setProperty('--tc-card-y', (-x * 2.2).toFixed(2) + 'deg')
}

function resetCardTilt(event: PointerEvent<HTMLAnchorElement>) {
  event.currentTarget.style.removeProperty('--tc-card-x')
  event.currentTarget.style.removeProperty('--tc-card-y')
}

function normalize(value: string) {
  return value.toLowerCase().replace(/\s+/g, '')
}

export function ResourceCatalogue() {
  const [activeCategory, setActiveCategory] = useState<Category>('全部资源')
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const term = normalize(query)
  const visibleResources = resources.filter(({ category, title, description, action }) => (
    (activeCategory === '全部资源' || category === activeCategory) &&
    [category, title, description, action].some((value) => normalize(value).includes(term))
  ))

  function clearSearch() {
    setQuery('')
    search.current?.focus()
  }

  return (
    <section className="tc-resources" aria-labelledby="resources-title">
      <header className="tc-page-heading tc-resources-heading">
        <h1 id="resources-title">资源</h1>
      </header>

      <div className="tc-resources-layout">
        <aside className="tc-resources-filters" aria-label="资源分类">
          <nav className="tc-resources-categories" aria-label="按分类筛选资源">
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                className="tc-resources-category"
                aria-pressed={activeCategory === category}
                onClick={() => setActiveCategory(category)}
              >
                {category}
                {activeCategory === category && <Check size={16} aria-hidden="true" />}
              </button>
            ))}
          </nav>
        </aside>

        <div className="tc-resources-content">
          <div className="tc-resources-search" role="search">
            <Search size={19} aria-hidden="true" />
            <input
              ref={search}
              type="search"
              aria-label="搜索资源"
              placeholder="搜索资源"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button type="button" className="tc-resources-clear" aria-label="清除搜索" onClick={clearSearch}>
                <X size={18} aria-hidden="true" />
              </button>
            )}
          </div>

          <p className="tc-resources-count" role="status">{visibleResources.length} 项资源</p>
          {visibleResources.length > 0 ? (
            <ul className="tc-resources-grid">
              {visibleResources.map(({ category, title, description, action, href, icon: Icon }) => {
                const body = (
                  <>
                    <span className="tc-resource-kind" data-kind={category}>
                      <span className="tc-resource-icon" aria-hidden="true"><Icon size={22} strokeWidth={1.8} /></span>
                      <span className="tc-resource-kind-label">{category}</span>
                    </span>
                    <strong className="tc-resource-title">{title}</strong>
                    <span className="tc-resource-description">{description}</span>
                    <span className="tc-resource-action">
                      {action}
                      <ArrowRight size={17} aria-hidden="true" />
                    </span>
                  </>
                )
                return (
                  <li key={href}>
                    <TransitionLink className="tc-resource-card" onPointerMove={tiltCard} onPointerLeave={resetCardTilt} onPointerCancel={resetCardTilt} data-kind={category} href={href}>{body}</TransitionLink>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="tc-resources-empty">
              <p>当前分类下没有匹配的资源。</p>
              <button type="button" className="tc-button tc-button--ghost" onClick={() => {
                setActiveCategory('全部资源')
                clearSearch()
              }}>清除筛选</button>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
