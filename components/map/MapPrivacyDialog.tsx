'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { MapPin } from 'lucide-react'

const sessionKey = 'tc.mapPrivacyNotice.session'
const dayKey = 'tc.mapPrivacyNotice.day'
const EXIT_MS = 180

function hasDismissedNotice() {
  try {
    if (sessionStorage.getItem(sessionKey) === '1') return true
  } catch {
    // Session storage can be blocked independently of local storage.
  }
  try {
    return localStorage.getItem(dayKey) === new Date().toDateString()
  } catch {
    return false
  }
}

export function MapPrivacyDialog({ children }: { children: ReactNode }) {
  const [dismissed, setDismissed] = useState(false)
  const [closing, setClosing] = useState(false)
  const closingRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (hasDismissedNotice()) {
      setDismissed(true)
      return
    }
    dialog.showModal()
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      if (dialog.open) dialog.close()
    }
  }, [])

  const dismiss = useCallback((duration: 'session' | 'day') => {
    if (closingRef.current) return
    closingRef.current = true
    try {
      if (duration === 'session') sessionStorage.setItem(sessionKey, '1')
      else localStorage.setItem(dayKey, new Date().toDateString())
    } catch {
      // Dismissing must still work when the browser disallows storage.
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dialogRef.current?.close()
      setDismissed(true)
      return
    }
    setClosing(true)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      dialogRef.current?.close()
      setDismissed(true)
    }, EXIT_MS)
  }, [])

  if (dismissed) return null

  return (
    <dialog
      ref={dialogRef}
      className={closing ? 'tc-map-notice is-closing' : 'tc-map-notice'}
      aria-labelledby="tc-map-notice-title"
      onCancel={(event) => event.preventDefault()}
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation() }}
    >
      <header className="tc-map-notice-head">
        <svg
          className="tc-map-notice-pattern tc-map-notice-pattern--head"
          viewBox="0 0 620 72"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <path
            className="tc-map-notice-band tc-map-notice-band--outer"
            d="M0 0H620V26C450 66 210 4 0 42V0Z"
          />
          <path
            className="tc-map-notice-band tc-map-notice-band--inner"
            d="M0 0H620V14C465 44 225 -2 0 24V0Z"
          />
        </svg>
        <span className="tc-map-notice-mark"><MapPin size={22} aria-hidden="true" /></span>
        <h1 id="tc-map-notice-title" tabIndex={-1} autoFocus>关于就诊地图的隐私调整与使用须知</h1>
      </header>
      <div className="tc-map-notice-body" role="region" aria-label="公告正文" tabIndex={0}>
        {children}
      </div>
      <footer className="tc-map-notice-actions">
        <svg
          className="tc-map-notice-pattern tc-map-notice-pattern--foot"
          viewBox="0 0 620 72"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <g transform="rotate(180 310 36)">
            <path
              className="tc-map-notice-band tc-map-notice-band--outer"
              d="M0 0H620V26C450 66 210 4 0 42V0Z"
            />
            <path
              className="tc-map-notice-band tc-map-notice-band--inner"
              d="M0 0H620V14C465 44 225 -2 0 24V0Z"
            />
          </g>
        </svg>
        <button type="button" className="tc-button" disabled={closing} onClick={() => dismiss('session')}>本次关闭</button>
        <button type="button" className="tc-button tc-button--active" disabled={closing} onClick={() => dismiss('day')}>今日关闭</button>
      </footer>
    </dialog>
  )
}
