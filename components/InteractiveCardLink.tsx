'use client'

import Link from 'next/link'
import type { PointerEvent, ReactNode } from 'react'
import { TransitionLink } from '@/components/PageTransition'

function tilt(event: PointerEvent<HTMLAnchorElement>) {
  if (event.pointerType !== 'mouse') return
  const link = event.currentTarget
  const { left, top, width, height } = link.getBoundingClientRect()
  const x = Math.max(-1, Math.min(1, (event.clientX - left) / width * 2 - 1))
  const y = Math.max(-1, Math.min(1, (event.clientY - top) / height * 2 - 1))
  link.style.setProperty('--tc-card-x', (y * 2.2).toFixed(2) + 'deg')
  link.style.setProperty('--tc-card-y', (-x * 2.2).toFixed(2) + 'deg')
}

function resetTilt(event: PointerEvent<HTMLAnchorElement>) {
  event.currentTarget.style.removeProperty('--tc-card-x')
  event.currentTarget.style.removeProperty('--tc-card-y')
}

export function InteractiveCardLink({ href, className, transition = false, children }: {
  href: string
  className: string
  transition?: boolean
  children: ReactNode
}) {
  const CardLink = transition ? TransitionLink : Link
  return (
    <CardLink
      href={href}
      className="tc-interactive-card"
      onPointerMove={tilt}
      onPointerLeave={resetTilt}
      onPointerCancel={resetTilt}
    >
      <div className={'tc-interactive-card-surface ' + className}>{children}</div>
    </CardLink>
  )
}
