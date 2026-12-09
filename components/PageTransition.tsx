'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react'
import Link, { type LinkProps } from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'

gsap.registerPlugin(useGSAP)

type TransitionPhase = 'idle' | 'entering' | 'holding' | 'settling' | 'exiting'
type TransitionKind = 'map' | 'fade' | null

type TransitionContextValue = {
  navigateWithTransition: (href: string) => void
  signalMapSettled: (ready: boolean) => void
  mapRevealPending: boolean
}

const TransitionContext = createContext<TransitionContextValue | null>(null)

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
const MARK_PIECE_MOTION = [
  { x: -12, y: 7, rotation: -8, scale: 0.82, floatY: -1.4, floatRotation: -0.5 },
  { x: -8, y: -7, rotation: 7, scale: 0.82, floatY: 1.2, floatRotation: 0.5 },
  { x: 9, y: -5, rotation: 8, scale: 0.84, floatY: -1, floatRotation: -0.4 },
  { x: -8, y: 9, rotation: -7, scale: 0.86, floatY: 1.3, floatRotation: 0.5 },
  { x: 11, y: 6, rotation: 6, scale: 0.82, floatY: -1.2, floatRotation: 0.4 },
  { x: 0, y: -12, rotation: -48, scale: 0.34, floatY: -2, floatRotation: 4 },
] as const

function normalizePath(href: string): string {
  const clean = href.split('#')[0]?.split('?')[0] ?? '/'
  if (!clean || clean === '/') return '/'
  return clean.endsWith('/') ? clean : `${clean}/`
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function usePageTransition() {
  return useContext(TransitionContext)
}

export function TransitionProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [mapRevealPending, setMapRevealPending] = useState(false)

  const overlayRef = useRef<HTMLDivElement>(null)
  const fadeRef = useRef<HTMLDivElement>(null)
  const waterRef = useRef<HTMLDivElement>(null)
  const markRef = useRef<HTMLDivElement>(null)
  const ringRef = useRef<SVGSVGElement>(null)
  const arcRef = useRef<SVGCircleElement>(null)
  const { contextSafe } = useGSAP({ scope: overlayRef })

  const phaseRef = useRef<TransitionPhase>('idle')
  const targetPathRef = useRef<string | null>(null)
  const transitionKindRef = useRef<TransitionKind>(null)
  const needsMapReadyRef = useRef(false)
  const enterDoneRef = useRef(false)
  const mapResultRef = useRef<boolean | null>(null)
  const pathnameRef = useRef(normalizePath(pathname ?? '/'))
  pathnameRef.current = normalizePath(pathname ?? '/')

  const curtainTweenRef = useRef<gsap.core.Animation | null>(null)
  const mgTimelineRef = useRef<gsap.core.Timeline | null>(null)
  const mgMediaRef = useRef<ReturnType<typeof gsap.matchMedia> | null>(null)
  const safetyTimerRef = useRef<number | null>(null)
  const exitFrameRef = useRef<number | null>(null)
  const afterRevealRef = useRef<(() => void) | null>(null)

  const clearTimers = useCallback(() => {
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current)
      safetyTimerRef.current = null
    }
    if (exitFrameRef.current !== null) {
      window.cancelAnimationFrame(exitFrameRef.current)
      exitFrameRef.current = null
    }
  }, [])

  const stopMgLoop = useCallback(() => {
    mgTimelineRef.current?.kill()
    mgTimelineRef.current = null
  }, [])

  const startMgLoop = useMemo(
    () => contextSafe(() => {
      const mark = markRef.current
      if (!mark) return
      stopMgLoop()

      const pieces = Array.from(mark.querySelectorAll<HTMLElement>('[data-mark-piece]'))
      const media = gsap.matchMedia()
      mgMediaRef.current = media
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const timeline = gsap.timeline()
          .fromTo(mark,
            { scale: 0.9, rotation: -3, y: 5, opacity: 0.45, transformOrigin: '50% 50%' },
            { scale: 1, rotation: 0, y: 0, opacity: 1, duration: 0.42, ease: 'back.out(1.5)' },
          )
          .fromTo(pieces,
            {
              x: (index) => MARK_PIECE_MOTION[index]!.x,
              y: (index) => MARK_PIECE_MOTION[index]!.y,
              rotation: (index) => MARK_PIECE_MOTION[index]!.rotation,
              scale: (index) => MARK_PIECE_MOTION[index]!.scale,
              opacity: (index) => index === 5 ? 0.25 : 0.68,
              transformOrigin: '50% 50%',
            },
            { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1, duration: 0.48, stagger: 0.055, ease: 'back.out(1.65)' },
            0.02,
          )
          .to(pieces, {
            y: (index) => MARK_PIECE_MOTION[index]!.floatY,
            rotation: (index) => MARK_PIECE_MOTION[index]!.floatRotation,
            duration: 0.9,
            stagger: { each: 0.07, from: 'center' },
            ease: 'sine.inOut',
            repeat: -1,
            yoyo: true,
          }, 0.58)
          .to(mark, { scale: 1.014, duration: 1.2, ease: 'sine.inOut', repeat: -1, yoyo: true }, 0.58)
        mgTimelineRef.current = timeline
        return () => {
          timeline.kill()
          if (mgTimelineRef.current === timeline) mgTimelineRef.current = null
        }
      })
    }),
    [contextSafe, stopMgLoop],
  )

  const resetToIdle = useCallback(() => {
    clearTimers()
    curtainTweenRef.current?.kill()
    curtainTweenRef.current = null
    stopMgLoop()
    phaseRef.current = 'idle'
    setMapRevealPending(false)
    mgMediaRef.current?.revert()
    mgMediaRef.current = null
    targetPathRef.current = null
    transitionKindRef.current = null
    needsMapReadyRef.current = false
    enterDoneRef.current = false
    mapResultRef.current = null
    arcRef.current?.setAttribute('stroke-dasharray', '34 100')
    if (ringRef.current) gsap.set(ringRef.current, { clearProps: 'transform' })
    if (waterRef.current) gsap.set(waterRef.current, { clearProps: 'opacity' })
    if (fadeRef.current) gsap.set(fadeRef.current, { opacity: 0, visibility: 'hidden', pointerEvents: 'none' })
    if (markRef.current) {
      gsap.set(markRef.current, { clearProps: 'transform,opacity' })
      gsap.set(markRef.current.querySelectorAll('[data-mark-piece]'), { clearProps: 'transform,opacity' })
    }
    if (overlayRef.current) {
      overlayRef.current.dataset.phase = 'idle'
      gsap.set(overlayRef.current, { '--tc-wipe': '0%', visibility: 'hidden', pointerEvents: 'none' })
    }
  }, [clearTimers, stopMgLoop])

  const exitCurtain = useCallback((completed = false) => {
    if (phaseRef.current === 'idle' || phaseRef.current === 'exiting') return
    if (phaseRef.current === 'settling' && completed) return
    clearTimers()
    const overlay = overlayRef.current
    if (!overlay) {
      resetToIdle()
      return
    }
    phaseRef.current = 'exiting'
    curtainTweenRef.current?.kill()
    // Keep the current pose so the mark can settle without a jump.
    stopMgLoop()
    const exit = gsap.timeline({
      paused: true,
      onComplete: () => {
        curtainTweenRef.current = null
        resetToIdle()
        if (afterRevealRef.current) {
          queueMicrotask(() => {
            const afterReveal = afterRevealRef.current
            afterRevealRef.current = null
            afterReveal?.()
          })
        }
      },
    })
    curtainTweenRef.current = exit
    const mark = markRef.current
    if (mark) {
      const pieces = mark.querySelectorAll('[data-mark-piece]')
      exit.to(mark, { scale: 1, rotation: 0, y: 0, opacity: 1, duration: completed ? 0.34 : 0.22, ease: 'power3.out' }, 0)
        .to(pieces, { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1, duration: completed ? 0.34 : 0.22, ease: 'power3.out' }, 0)
    }
    if (completed && ringRef.current && arcRef.current) {
      phaseRef.current = 'settling'
      overlay.dataset.phase = 'settling'
      exit.to(arcRef.current, { attr: { 'stroke-dasharray': '100 100' }, duration: .2, ease: 'power2.out' }, 0)
        .to(ringRef.current, { scale: 1.045, duration: .14, ease: 'sine.out' }, 0)
        .to(ringRef.current, { scale: 1, duration: .22, ease: 'power2.out' }, .14)
    }
    if (waterRef.current) exit.to(waterRef.current, { opacity: 0, duration: completed ? .43 : .22 }, 0)
    exit.fromTo(overlay, { '--tc-wipe': '0%' }, {
      '--tc-wipe': '122%',
      immediateRender: false,
      duration: 0.56,
      ease: 'power3.inOut',
      onStart: () => {
        phaseRef.current = 'exiting'
        overlay.dataset.phase = 'exiting'
      },
    }, completed ? .48 : 0)
    exit.play()
  }, [clearTimers, resetToIdle, stopMgLoop])

  const finishFade = useCallback(() => {
    const fade = fadeRef.current
    if (transitionKindRef.current !== 'fade' || phaseRef.current === 'exiting') return
    if (!fade) {
      resetToIdle()
      return
    }

    phaseRef.current = 'exiting'
    curtainTweenRef.current?.kill()
    curtainTweenRef.current = gsap.to(fade, {
      opacity: 0,
      duration: 0.2,
      ease: 'power1.out',
      onComplete: () => {
        resetToIdle()
        const afterReveal = afterRevealRef.current
        afterRevealRef.current = null
        afterReveal?.()
      },
    })
  }, [resetToIdle])

  const tryExit = useCallback(() => {
    if (phaseRef.current !== 'holding' || exitFrameRef.current !== null) return
    if (!enterDoneRef.current) return
    if (targetPathRef.current && pathnameRef.current !== targetPathRef.current) return
    if (needsMapReadyRef.current && mapResultRef.current === null) return

    clearTimers()
    if (needsMapReadyRef.current) {
      exitFrameRef.current = window.requestAnimationFrame(() => {
        exitCurtain(mapResultRef.current === true)
      })
    } else {
      // Let the target route commit and give the center mark one crisp beat before wiping out.
      exitFrameRef.current = window.requestAnimationFrame(() => {
        safetyTimerRef.current = window.setTimeout(() => exitCurtain(true), 220)
      })
    }
  }, [clearTimers, exitCurtain])

  const signalMapSettled = useCallback((ready: boolean) => {
    mapResultRef.current = ready
    tryExit()
  }, [tryExit])

  useEffect(() => {
    if (phaseRef.current !== 'holding' || pathnameRef.current !== targetPathRef.current) return
    if (transitionKindRef.current === 'map') tryExit()
    else if (transitionKindRef.current === 'fade') finishFade()
  }, [pathname, finishFade, tryExit])

  useEffect(() => {
    if (overlayRef.current) {
      overlayRef.current.dataset.phase = 'idle'
      gsap.set(overlayRef.current, { '--tc-wipe': '0%' })
    }
  }, [])

  useEffect(() => {
    const onPopState = () => {
      afterRevealRef.current = null
      if (transitionKindRef.current === 'fade') finishFade()
      else if (phaseRef.current !== 'idle') exitCurtain()
    }
    window.addEventListener('popstate', onPopState)
    return () => {
      window.removeEventListener('popstate', onPopState)
      clearTimers()
      afterRevealRef.current = null
      curtainTweenRef.current?.kill()
      stopMgLoop()
    }
  }, [clearTimers, exitCurtain, finishFade, stopMgLoop])

  const navigateWithTransition = useCallback(
    function navigate(href: string) {
      const nextPath = normalizePath(href)
      if (nextPath === pathnameRef.current) return
      if (phaseRef.current === 'exiting') {
        afterRevealRef.current = () => navigate(href)
        return
      }
      if (phaseRef.current !== 'idle') return
      if (prefersReducedMotion() || !overlayRef.current) {
        router.push(href)
        return
      }

      clearTimers()
      curtainTweenRef.current?.kill()

      const needsMap = nextPath === '/map/'
      const needsMapCurtain = needsMap || pathnameRef.current === '/map/'
      setMapRevealPending(needsMap)
      transitionKindRef.current = needsMapCurtain ? 'map' : 'fade'
      if (!needsMapCurtain) {
        const fade = fadeRef.current
        if (!fade) { router.push(href); transitionKindRef.current = null; return }
        phaseRef.current = 'entering'
        targetPathRef.current = nextPath
        gsap.set(fade, { opacity: 0, visibility: 'visible', pointerEvents: 'auto' })
        curtainTweenRef.current = gsap.to(fade, {
          opacity: 0.76, duration: 0.14, ease: 'power1.in',
          onComplete: () => {
            phaseRef.current = 'holding'
            router.push(href)
          },
        })
        return
      }

      phaseRef.current = 'entering'
      targetPathRef.current = nextPath
      needsMapReadyRef.current = needsMap
      enterDoneRef.current = false
      mapResultRef.current = null

      const overlay = overlayRef.current
      overlay.dataset.phase = 'entering'
      gsap.set(overlay, { '--tc-wipe': '0%', visibility: 'visible', pointerEvents: 'auto' })
      curtainTweenRef.current = gsap.to(overlay, {
        '--tc-wipe': '122%',
        duration: 0.52,
        ease: 'power3.inOut',
        onComplete: () => {
          enterDoneRef.current = true
          phaseRef.current = 'holding'
          overlay.dataset.phase = 'holding'
          startMgLoop()
          router.push(href)
          safetyTimerRef.current = window.setTimeout(() => {
            // Once the map mounts, it owns the deadline for its initial view.
            if (!needsMap || pathnameRef.current !== nextPath) exitCurtain()
          }, needsMap ? 12000 : 2800)
          tryExit()
        },
      })
    },
    [clearTimers, exitCurtain, router, startMgLoop, tryExit],
  )

  useEffect(() => {
    const handleInternalNavigation = (event: globalThis.MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      if (!(event.target instanceof Element)) return
      const anchor = event.target.closest<HTMLAnchorElement>('a[href]')
      if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return
      const href = anchor.getAttribute('href')
      if (!href || href.startsWith('#')) return
      const destination = new URL(anchor.href, window.location.href)
      if (destination.origin !== window.location.origin) return
      if (destination.pathname === window.location.pathname && destination.search === window.location.search) return
      event.preventDefault()
      navigateWithTransition(href)
    }
    document.addEventListener('click', handleInternalNavigation, true)
    return () => document.removeEventListener('click', handleInternalNavigation, true)
  }, [navigateWithTransition])

  const value = useMemo(
    () => ({ navigateWithTransition, signalMapSettled, mapRevealPending }),
    [navigateWithTransition, signalMapSettled, mapRevealPending],
  )

  return (
    <TransitionContext.Provider value={value}>
      {children}
      <div ref={fadeRef} className="tc-page-fade" aria-hidden="true" />
      <div ref={overlayRef} className="tc-page-transition" aria-hidden="true">
        <div className="tc-page-transition-stage">
          <div ref={waterRef} className="tc-transition-water" />
          <svg ref={ringRef} className="tc-transition-ring" viewBox="0 0 160 160" focusable="false">
            <mask id="tc-transition-progress">
              <circle ref={arcRef} cx="80" cy="80" r="75" pathLength="100" fill="none" stroke="white"
                strokeWidth="8" strokeDasharray="34 100" transform="rotate(-90 80 80)" />
            </mask>
            <circle className="tc-transition-ring-track" cx="80" cy="80" r="75" />
            <g className="tc-transition-ring-sweep">
              <circle cx="80" cy="80" r="75" mask="url(#tc-transition-progress)" />
            </g>
          </svg>
          <div
            ref={markRef}
            className="tc-transition-mark"
            aria-hidden="true"
            style={{ '--tc-mark-atlas': `url(${basePath}/brand/psychipelago-mark-atlas.webp)` } as CSSProperties}
          >
            {MARK_PIECE_MOTION.map((_, index) => (
              <span
                key={index}
                className="tc-transition-piece"
                data-mark-piece
                style={{ backgroundPosition: `0 ${index * 20}%` }}
              />
            ))}
          </div>
        </div>
      </div>
    </TransitionContext.Provider>
  )
}

type TransitionLinkProps = LinkProps &
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps> & {
    children: ReactNode
    onNavigateStart?: () => void
  }

export function TransitionLink({ href, onClick, onNavigateStart, children, ...rest }: TransitionLinkProps) {
  const ctx = usePageTransition()

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (event.defaultPrevented) return
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (typeof href !== 'string') return
    if (ctx) {
      event.preventDefault()
      onNavigateStart?.()
      ctx.navigateWithTransition(href)
    }
  }

  return (
    <Link href={href} onClick={handleClick} {...rest}>
      {children}
    </Link>
  )
}
