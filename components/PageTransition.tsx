'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import Link, { type LinkProps } from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { gsap } from 'gsap'

type TransitionPhase = 'idle' | 'entering' | 'holding' | 'settling' | 'exiting'

type TransitionContextValue = {
  navigateWithTransition: (href: string) => void
  signalMapSettled: (ready: boolean) => void
  mapRevealPending: boolean
}

const TransitionContext = createContext<TransitionContextValue | null>(null)

const ISLAND_VECTORS = [
  { dx: -18, dy: 14, rot: -6 },
  { dx: -16, dy: -14, rot: 5 },
  { dx: 0, dy: -13, rot: -4 },
  { dx: 18, dy: 14, rot: 5 },
  { dx: 20, dy: -12, rot: -7 },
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
  const waterRef = useRef<HTMLDivElement>(null)
  const markRef = useRef<SVGSVGElement>(null)
  const ringRef = useRef<SVGSVGElement>(null)
  const arcRef = useRef<SVGCircleElement>(null)

  const phaseRef = useRef<TransitionPhase>('idle')
  const targetPathRef = useRef<string | null>(null)
  const needsMapReadyRef = useRef(false)
  const enterDoneRef = useRef(false)
  const mapResultRef = useRef<boolean | null>(null)
  const pathnameRef = useRef(normalizePath(pathname ?? '/'))
  pathnameRef.current = normalizePath(pathname ?? '/')

  const curtainTweenRef = useRef<gsap.core.Animation | null>(null)
  const mgTimelineRef = useRef<gsap.core.Timeline | null>(null)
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

  const startMgLoop = useCallback(() => {
    const svg = markRef.current
    if (!svg) return
    stopMgLoop()

    const islands = Array.from(svg.querySelectorAll<SVGPathElement>('[data-mg-island]'))
    const sparkle = svg.querySelector<SVGPathElement>('[data-mg-sparkle]')

    const tl = gsap.timeline()
    tl.fromTo(
      svg,
      { scale: 0.84, opacity: 0.78, transformOrigin: '50% 50%' },
      { scale: 1, opacity: 1, duration: 0.36, ease: 'back.out(1.6)' },
      0,
    )

    islands.forEach((island, index) => {
      const vec = ISLAND_VECTORS[index % ISLAND_VECTORS.length]
      const delay = index * 0.045
      tl.fromTo(
        island,
        {
          x: vec.dx * 1.4,
          y: vec.dy * 1.4,
          scale: 0.74,
          rotation: vec.rot * 1.35,
          transformOrigin: '50% 50%',
        },
        {
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          duration: 0.42,
          ease: 'back.out(1.75)',
        },
        delay,
      )
      tl.to(
        island,
        {
          x: vec.dx * 0.65,
          y: vec.dy * 0.65 - 7,
          rotation: vec.rot,
          scaleX: 1.07,
          scaleY: 0.93,
          transformOrigin: '50% 50%',
          duration: 0.46,
          ease: 'sine.inOut',
          repeat: -1,
          yoyo: true,
        },
        0.42 + delay,
      )
    })

    if (sparkle) {
      tl.fromTo(
        sparkle,
        {
          scale: 0.38,
          rotation: -90,
          opacity: 0.65,
          transformOrigin: '50% 50%',
        },
        {
          scale: 1.3,
          rotation: 90,
          opacity: 1,
          duration: 0.44,
          ease: 'back.out(2)',
        },
        0.04,
      )
      tl.to(
        sparkle,
        {
          scale: 0.82,
          rotation: '+=180',
          opacity: 0.82,
          transformOrigin: '50% 50%',
          duration: 0.62,
          ease: 'sine.inOut',
          repeat: -1,
          yoyo: true,
        },
        0.48,
      )
    }

    mgTimelineRef.current = tl
  }, [stopMgLoop])

  const resetToIdle = useCallback(() => {
    clearTimers()
    curtainTweenRef.current?.kill()
    curtainTweenRef.current = null
    stopMgLoop()
    phaseRef.current = 'idle'
    setMapRevealPending(false)
    targetPathRef.current = null
    needsMapReadyRef.current = false
    enterDoneRef.current = false
    mapResultRef.current = null
    arcRef.current?.setAttribute('stroke-dasharray', '34 100')
    if (ringRef.current) gsap.set(ringRef.current, { clearProps: 'transform' })
    if (waterRef.current) gsap.set(waterRef.current, { clearProps: 'opacity' })
    if (markRef.current) {
      const nodes = markRef.current.querySelectorAll('[data-mg-island], [data-mg-sparkle], .tc-transition-glint')
      gsap.set(nodes, { clearProps: 'transform,opacity,fill' })
      gsap.set(markRef.current, { clearProps: 'transform,opacity' })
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
    // Keep the current pose so the islands can settle without a jump.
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
    const sparkle = mark?.querySelector('[data-mg-sparkle]')
    const glint = mark?.querySelector('.tc-transition-glint')
    if (completed && mark && sparkle && glint && ringRef.current && arcRef.current) {
      phaseRef.current = 'settling'
      overlay.dataset.phase = 'settling'
      const islands = mark.querySelectorAll('[data-mg-island]')
      const rotation = Number(gsap.getProperty(sparkle, 'rotation'))
      const restingRotation = Math.ceil((rotation + 225) / 360) * 360

      exit.to(arcRef.current, { attr: { 'stroke-dasharray': '100 100' }, duration: .2, ease: 'power2.out' }, 0)
        .to(ringRef.current, { scale: 1.045, duration: .14, ease: 'sine.out' }, 0)
        .to(ringRef.current, { scale: 1, duration: .22, ease: 'power2.out' }, .14)
        .to(islands, { x: 0, y: 0, rotation: 0, scale: 1, duration: .34, ease: 'power3.out' }, 0)
        .to(sparkle, { rotation: restingRotation, duration: .43, ease: 'power2.out' }, 0)
        .to(sparkle, { scale: 1.42, opacity: 1, duration: .19, ease: 'power2.out' }, 0)
        .to(sparkle, { fill: '#ffdc79', duration: .12, ease: 'sine.out' }, .04)
        .to(sparkle, { scale: 1, duration: .26, ease: 'power2.out' }, .19)
        .fromTo(glint, { scale: .5, transformOrigin: '50% 50%' }, { scale: 1.16, duration: .34, ease: 'power2.out' }, .065)
        .to(glint, { opacity: 1, duration: .1, ease: 'sine.out' }, .065)
        .to(glint, { opacity: 0, duration: .23, ease: 'sine.in' }, .165)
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
    if (phaseRef.current === 'holding') tryExit()
  }, [pathname, tryExit])

  useEffect(() => {
    if (overlayRef.current) {
      overlayRef.current.dataset.phase = 'idle'
      gsap.set(overlayRef.current, { '--tc-wipe': '0%' })
    }
  }, [])

  useEffect(() => {
    const onPopState = () => {
      afterRevealRef.current = null
      if (phaseRef.current !== 'idle') exitCurtain()
    }
    window.addEventListener('popstate', onPopState)
    return () => {
      window.removeEventListener('popstate', onPopState)
      clearTimers()
      afterRevealRef.current = null
      curtainTweenRef.current?.kill()
      stopMgLoop()
    }
  }, [clearTimers, exitCurtain, stopMgLoop])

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
      setMapRevealPending(needsMap)
      phaseRef.current = 'entering'
      targetPathRef.current = nextPath
      needsMapReadyRef.current = needsMap
      enterDoneRef.current = false
      mapResultRef.current = null

      const overlay = overlayRef.current
      overlay.dataset.phase = 'entering'
      gsap.set(overlay, { '--tc-wipe': '0%', visibility: 'visible', pointerEvents: 'auto' })
      startMgLoop()

      curtainTweenRef.current = gsap.to(overlay, {
        '--tc-wipe': '122%',
        duration: 0.52,
        ease: 'power3.inOut',
        onComplete: () => {
          enterDoneRef.current = true
          phaseRef.current = 'holding'
          overlay.dataset.phase = 'holding'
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

  const value = useMemo(
    () => ({ navigateWithTransition, signalMapSettled, mapRevealPending }),
    [navigateWithTransition, signalMapSettled, mapRevealPending],
  )

  return (
    <TransitionContext.Provider value={value}>
      {children}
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
          <svg
            ref={markRef}
            className="tc-transition-mark"
            viewBox="-16 -16 453.4 323.74"
            role="presentation"
            focusable="false"
          >
            <defs>
              <radialGradient id="tc-transition-glint">
                <stop stopColor="#fff6c6" />
                <stop offset=".48" stopColor="#ffd776" stopOpacity=".86" />
                <stop offset="1" stopColor="#ffd776" stopOpacity="0" />
              </radialGradient>
            </defs>
            <path
              data-mg-island
              fill="#9fd5b5"
              d="M73.34,180.05c-4,.32-7.81,1.23-11.46,2.56-3.65,1.34-7.13,3.1-10.46,5.28-3.32,2.18-6.48,4.79-9.44,7.67s-5.72,6.03-8.07,9.28c-2.35,3.25-4.3,6.6-5.86,10.17-1.56,3.57-2.74,7.36-3.18,11.37-.43,4.01-.13,8.22.83,12.08.95,3.86,2.55,7.35,4.86,10.61,2.31,3.26,5.33,6.28,8.6,8.63,3.26,2.35,6.76,4.02,10.46,5.24,3.7,1.22,7.59,1.98,11.68,2.33,4.09.35,8.37.29,12.41-.19,4.04-.48,7.85-1.37,11.6-2.47,3.75-1.09,7.44-2.38,11.15-3.61,3.71-1.23,7.42-2.41,11.2-3.44,3.78-1.03,7.62-1.92,11.56-2.59,3.94-.67,7.97-1.12,12.05-1.43,4.08-.3,8.21-.46,12.29-.8,4.08-.34,8.11-.86,11.99-1.62,3.87-.76,7.59-1.77,11.1-3.64,3.5-1.87,6.8-4.59,8.79-8.03,1.99-3.44,2.69-7.6,2.02-11.49-.67-3.89-2.71-7.5-5.4-10.5-2.69-3-6.04-5.4-9.49-7.33-3.45-1.93-7-3.4-10.72-4.56-3.72-1.16-7.6-2.01-11.45-2.89-3.85-.88-7.67-1.78-11.41-2.93-3.73-1.15-7.38-2.54-10.97-4.04-3.59-1.5-7.12-3.1-10.65-4.77-3.52-1.66-7.04-3.39-10.64-4.84-3.6-1.45-7.29-2.63-11.23-3.36s-8.14-1.01-12.15-.69Z"
            />
            <path
              data-mg-island
              fill="#539e68"
              d="M170.01,20.52c-5.09.25-10.03,1.23-14.74,2.74s-9.17,3.56-13.44,6.08c-4.28,2.51-8.37,5.49-12.27,8.92-3.9,3.43-7.62,7.3-11.4,11-3.79,3.7-7.64,7.24-11.72,10.24-4.08,3.01-8.37,5.48-12.87,7.47-4.49,1.99-9.19,3.5-13.95,4.85-4.76,1.36-9.59,2.57-14.33,3.95-4.74,1.38-9.41,2.94-13.97,4.77-4.57,1.84-9.04,3.96-13.37,6.31-4.33,2.36-8.52,4.95-12.63,7.96-4.11,3.01-8.13,6.44-11.71,10.18-3.58,3.74-6.7,7.79-9.02,12.21-2.32,4.42-3.84,9.21-4.37,14.21-.53,5-.07,10.2,1.85,14.91,1.93,4.71,5.32,8.91,9.26,11.88,3.94,2.97,8.43,4.72,13.51,5.68,5.09.96,10.78,1.14,15.72.36,4.95-.78,9.15-2.51,14.45-3.09s11.7,0,15.06-2.29c3.36-2.3,3.69-7.48,5.47-12.17,1.78-4.69,5-8.9,8.71-12.51,3.71-3.61,7.9-6.63,12.11-9.39,4.21-2.76,8.43-5.27,12.79-7.55,4.36-2.28,8.87-4.34,13.38-6.3,4.51-1.96,9.04-3.84,13.64-5.57,4.6-1.73,9.29-3.3,13.98-4.83,4.69-1.52,9.38-2.99,14.16-4.31,4.78-1.32,9.64-2.49,14.48-3.64,4.83-1.15,9.64-2.28,14.57-3.27,4.93-.99,9.99-1.84,14.9-2.72,4.91-.88,9.67-1.8,14.95-2.23,5.28-.43,11.09-.39,14.12-3.47,3.03-3.08,3.29-9.29,2.64-14.56s-2.2-9.58-4.74-13.82c-2.54-4.23-6.07-8.39-9.93-11.83-3.87-3.44-8.07-6.18-12.36-8.68-4.29-2.51-8.68-4.78-13.26-6.55s-9.34-3.03-14.34-3.89c-5-.86-10.23-1.33-15.32-1.07Z"
            />
            <path
              data-mg-island
              fill="#549f69"
              d="M228.85,93.34c-1.24-.9-6.45.23-10.39.96-3.94.73-6.61,1.06-9.84,1.63-3.23.56-7.04,1.36-10.53,2.07-3.5.71-6.69,1.33-10.01,2.06-3.32.74-6.78,1.59-10.14,2.44-3.36.86-6.62,1.72-9.9,2.64s-6.59,1.92-9.87,2.93c-3.27,1.01-6.52,2.04-9.73,3.15-3.21,1.12-6.4,2.32-9.59,3.53-3.19,1.21-6.39,2.42-9.51,3.75-3.12,1.33-6.16,2.79-9.25,4.28-3.08,1.5-6.2,3.04-9.18,4.67-2.97,1.63-5.8,3.35-8.72,5.36-2.92,2.01-5.92,4.31-8.54,6.56-2.61,2.25-4.83,4.45-6.89,7.65-2.06,3.2-3.96,7.41-2.86,9.73,1.1,2.32,5.19,2.75,8.83,3.31,3.64.56,6.82,1.26,10.04,2.25,3.21.99,6.45,2.29,9.65,3.54s6.34,2.47,9.57,3.52c3.23,1.05,6.53,1.92,10.02,2.5,3.48.58,7.15.85,10.69.6,3.55-.25,6.98-1.03,10.18-2.22,3.21-1.19,6.19-2.78,8.99-4.93,2.8-2.14,5.43-4.83,7.57-7.66,2.14-2.82,3.79-5.78,5.15-8.89,1.36-3.12,2.42-6.39,3.64-9.57,1.22-3.18,2.6-6.25,4.42-9.2,1.82-2.95,4.08-5.76,6.61-8.3,2.54-2.54,5.35-4.79,8.29-6.66,2.94-1.87,6.01-3.36,9.04-4.89,3.03-1.53,6.01-3.09,9.01-4.77,3-1.68,6.01-3.49,8.88-5.86s5.61-5.3,4.37-6.2Z"
            />
            <path
              data-mg-island
              fill="#7aba9a"
              d="M254.15,111.64c-2.21.15-4.34.49-6.43.94-2.1.45-4.16,1-6.17,1.68-2.01.68-3.96,1.48-5.84,2.45-1.88.98-3.69,2.13-5.46,3.37-1.77,1.24-3.49,2.58-5.18,4.04-1.68,1.45-3.33,3.01-4.87,4.65-1.54,1.64-2.97,3.35-4.35,5.06-1.39,1.71-2.73,3.42-4.22,5.1-1.48,1.68-3.11,3.33-4.77,4.81-1.67,1.48-3.39,2.79-5.12,4.17-1.72,1.38-3.45,2.83-5.06,4.39-1.61,1.57-3.1,3.26-4.4,5.02-1.3,1.76-2.4,3.59-3.25,5.51-.85,1.92-1.45,3.93-1.73,6.13-.28,2.2-.23,4.57.16,6.7.38,2.13,1.1,4.02,2.18,5.89,1.08,1.86,2.52,3.7,4.13,5.24s3.41,2.78,5.02,4.43,3.05,3.7,4.84,4.88c1.79,1.18,3.93,1.49,6.18,1.55,2.25.06,4.61-.12,6.87-.28,2.26-.16,4.41-.28,6.6-.47,2.19-.18,4.42-.43,6.61-.67,2.2-.24,4.36-.48,6.52-.77,2.16-.29,4.31-.64,6.47-.96,2.16-.31,4.32-.59,6.47-.91,2.15-.32,4.29-.69,6.42-1.07,2.13-.38,4.25-.78,6.36-1.19,2.12-.41,4.23-.84,6.33-1.27,2.1-.44,4.2-.88,6.3-1.32,2.11-.44,4.23-.86,6.3-1.38,2.07-.52,4.08-1.12,6.16-1.63,2.08-.51,4.24-.92,6.28-1.47,2.04-.55,4.01-1.01,6.12-1.52,2.11-.51,4.35-1.08,6.27-1.83,1.92-.76,4.7-.62,4.71-2.51.16-1.95.2-5.56,1.05-7.57.85-2.01,2.6-3.55,4.32-4.92,1.72-1.37,3.41-2.57,5.4-3.31,1.99-.74,4.28-1.02,6.46-.92,2.18.1,4.26.58,6.21,1.48,1.95.9,3.76,2.21,5.26,3.79,1.49,1.58,2.67,3.42,3.42,5.43.75,2.02,1.09,4.22,1,6.39-.09,2.17-.6,4.31-1.52,6.24-.92,1.94-2.26,3.68-3.83,5.19-1.57,1.52-3.39,2.81-5.36,3.6-1.97.79-4.1,1.07-6.29,1.12-2.18.05-4.42-.15-6.35-1.09s-3.56-2.65-5.3-3.82c-1.74-1.17-1.6-2.06-3.6-1.82-1.99.25-6.12,1.62-8.19,2.34-2.07.72-4.07,1.02-6.09,1.55-2.03.53-4.09,1.28-6.15,1.87-2.07.58-4.14.99-6.2,1.49-2.07.5-4.13,1.09-6.21,1.61s-4.17.95-6.27,1.39c-2.1.44-4.21.89-6.32,1.32-2.11.43-4.21.85-6.33,1.25-2.12.41-4.25.81-6.38,1.18-2.12.38-4.24.73-6.41,1.04-2.17.31-4.39.57-6.52.88-2.14.32-4.19.69-6.42.91-2.23.22-4.62.29-6.73.58-2.1.29-3.91.81-6.32.83-2.41.02-5.41-.46-7.07.16-1.66.62-1.98,2.34-1.95,4.43.03,2.08.4,4.54.13,6.71s-1.18,4.08-2.08,5.99c-.89,1.91-1.76,3.84-2.89,5.66-1.13,1.82-2.54,3.52-3.85,5.26-1.32,1.74-2.55,3.51-3.82,5.27-1.27,1.76-2.58,3.5-3.69,5.33-1.11,1.82-2.03,3.73-2.79,5.7-.76,1.97-1.37,4.01-1.78,6.13-.41,2.12-.62,4.33-.48,6.51.14,2.18.63,4.33,1.28,6.36.65,2.03,1.47,3.92,2.58,5.75,1.11,1.83,2.53,3.59,4.1,5.16,1.57,1.57,3.31,2.95,5.11,4.13,1.8,1.18,3.68,2.16,5.61,3.01,1.93.85,3.93,1.57,5.98,2.12,2.06.55,4.18.93,6.36,1.2,2.18.27,4.42.42,6.66.43,2.24.01,4.47-.11,6.68-.29,2.21-.19,4.39-.44,6.51-.84,2.12-.4,4.17-.96,6.21-1.55,2.04-.59,4.06-1.23,6.04-1.97,1.98-.74,3.91-1.6,5.81-2.52,1.9-.92,3.79-1.9,5.65-2.91,1.86-1.02,3.71-2.08,5.54-3.18,1.83-1.11,3.63-2.28,5.42-3.47,1.79-1.19,3.57-2.42,5.35-3.65,1.78-1.23,3.56-2.45,5.33-3.68,1.78-1.23,3.55-2.47,5.35-3.65,1.8-1.18,3.62-2.31,5.44-3.43,1.82-1.12,3.64-2.25,5.5-3.29,1.86-1.04,3.74-1.99,5.63-2.95,1.89-.96,3.77-1.92,5.69-2.81s3.87-1.69,5.84-2.46,3.96-1.47,5.96-2.17c2-.69,4.01-1.36,6.06-1.92,2.05-.56,4.15-1.01,6.24-1.49,2.09-.48,4.16-.99,6.27-1.41,2.11-.42,4.25-.77,6.38-1.14,2.13-.38,4.25-.79,6.36-1.21,2.11-.42,4.22-.86,6.32-1.3,2.1-.44,4.21-.88,6.3-1.35,2.09-.47,4.17-.96,6.22-1.53,2.05-.57,4.07-1.21,6.07-1.89s3.99-1.42,5.94-2.22c1.95-.8,3.88-1.67,5.76-2.65,1.88-.98,3.72-2.08,5.53-3.23,1.81-1.14,3.59-2.33,5.31-3.71,1.72-1.39,3.38-2.98,4.94-4.62,1.56-1.64,3.03-3.33,4.28-5.09,1.25-1.77,2.29-3.62,3.22-5.52s1.76-3.86,2.39-5.87c.63-2.02,1.08-4.1,1.31-6.3.23-2.2.26-4.51.09-6.73-.17-2.22-.55-4.34-1.14-6.39-.58-2.04-1.37-4-2.31-5.9-.94-1.9-2.03-3.73-3.31-5.49-1.27-1.76-2.73-3.44-4.28-5.06-1.55-1.62-3.2-3.19-4.91-4.59-1.71-1.4-3.48-2.62-5.27-3.83-1.79-1.2-3.59-2.37-5.43-3.43-1.84-1.07-3.73-2.02-5.65-2.92-1.92-.89-3.86-1.71-5.82-2.52-1.95-.8-3.92-1.58-5.92-2.26-2.01-.67-4.05-1.24-6.11-1.81-2.05-.56-4.11-1.12-6.19-1.62-2.08-.5-4.18-.95-6.29-1.37s-4.24-.8-6.37-1.16c-2.14-.36-4.29-.69-6.44-1.02-2.15-.33-4.3-.65-6.47-.94-2.16-.29-4.34-.56-6.49-.87-2.15-.32-4.29-.68-6.4-1.1-2.11-.41-4.21-.87-6.27-1.4-2.06-.54-4.09-1.16-6.1-1.82-2.01-.66-4.01-1.36-5.97-2.15-1.96-.79-3.88-1.67-5.79-2.57-1.91-.9-3.81-1.83-5.7-2.8-1.88-.97-3.74-1.99-5.62-2.97-1.88-.98-3.78-1.92-5.7-2.8-1.92-.88-3.87-1.7-5.83-2.47-1.97-.77-3.95-1.48-5.98-2.11-2.02-.63-4.09-1.18-6.18-1.63-2.1-.45-4.23-.8-6.44-1s-4.51-.26-6.72-.11Z"
            />
            <path
              data-mg-island
              fill="#c0de9f"
              d="M342.32,57.94c-3.25.25-6.36,1.03-9.33,2.06-2.97,1.03-5.81,2.32-8.43,4.16-2.63,1.84-5.05,4.23-7.45,6.6-2.41,2.37-4.81,4.73-7.44,6.56-2.64,1.83-5.52,3.12-8.42,4.27-2.91,1.14-5.85,2.13-8.5,3.97-2.65,1.84-5,4.52-5.83,7.57-.82,3.05-.12,6.46,1.71,9.04,1.83,2.58,4.77,4.34,7.8,5.41,3.03,1.07,6.14,1.45,9.17,2.25,3.03.8,5.98,2.03,8.8,3.45,2.82,1.42,5.49,3.02,8.45,4.07,2.96,1.04,6.2,1.52,9.52,1.68,3.32.16,6.72,0,9.97-.38,3.25-.37,6.35-.95,9.6-1.33,3.25-.38,6.64-.55,9.97-.46,3.33.09,6.59.44,9.84.81,3.26.37,6.5.76,9.83.89,3.33.14,6.73.04,9.93-.52,3.2-.55,6.2-1.56,8.8-3.38,2.6-1.82,4.8-4.45,5.77-7.48s.7-6.45-.39-9.48c-1.1-3.04-3.03-5.69-5.44-7.81-2.41-2.12-5.29-3.69-8.14-5.1-2.84-1.41-5.64-2.66-8.33-4.33-2.68-1.67-5.25-3.77-7.7-6.05-2.46-2.28-4.8-4.73-7.3-6.89-2.5-2.16-5.15-4.02-7.91-5.53-2.76-1.5-5.64-2.64-8.77-3.34-3.13-.7-6.51-.97-9.76-.72Z"
            />
            <path className="tc-transition-glint" fill="url(#tc-transition-glint)"
              d="M159 31Q251 29 273 27Q276 10 278 -64Q280 10 283 27Q305 29 397 31Q305 33 283 35Q280 52 278 126Q276 52 273 35Q251 33 159 31Z" />
            <path
              data-mg-sparkle
              fill="#79b77e"
              d="M277.66,0c2.91,2.98,2.35,7.68,3.79,11.4,1.11,3.87,2.15,8.57,3.88,11.81,3.24,1.73,7.94,2.77,11.81,3.88,3.72,1.44,8.42.88,11.4,3.79-2.98,2.91-7.68,2.35-11.4,3.79-3.87,1.11-8.57,2.15-11.81,3.88-1.73,3.24-2.77,7.94-3.88,11.81-1.44,3.72-.88,8.42-3.79,11.4-2.91-2.98-2.35-7.68-3.79-11.4-1.11-3.87-2.15-8.57-3.88-11.81-3.24-1.73-7.94-2.77-11.81-3.88-3.72-1.44-8.42-.88-11.4-3.79,2.98-2.91,7.68-2.35,11.4-3.79,3.87-1.11,8.57-2.15,11.81-3.88,1.73-3.24,2.77-7.94,3.88-11.81,1.44-3.72.88-8.42,3.79-11.4Z"
            />
          </svg>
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
