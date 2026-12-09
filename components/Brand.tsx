import Link from 'next/link'

/**
 * The original-color mark stays separate from monochrome wordmarks so the
 * text can follow the active theme through --tc-accent.
 */

const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/+$/, '')
const asset = (name: string) => `url("${BASE_PATH}/brand/${name}")`

/** 各自的固有比例，用来算宽高，避免加载前后位移 */
const MARK_ASPECT = 369 / 288
const EN_ASPECT = 770.03 / 127.22
const ZH_ASPECT = 218.52 / 104.41

type TextMaskProps = { height: number; name: string; aspect: number; className: string }

/** 单色 SVG 当遮罩用：颜色由 CSS 的 background-color 决定 */
function TextMask({ height, name, aspect, className }: TextMaskProps) {
  const width = Math.round(height * aspect)
  const mask = asset(name)
  return (
    <span
      className={className}
      aria-hidden="true"
      style={{
        ['--tc-brand-w' as string]: `${width}px`,
        ['--tc-brand-h' as string]: `${height}px`,
        WebkitMaskImage: mask,
        maskImage: mask,
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        WebkitMaskPosition: 'left center',
        maskPosition: 'left center',
      }}
    />
  )
}

export type BrandProps = {
  /** 图形标高度（px），词标与中文名按比例跟随；默认 34 */
  height?: number
  /** 追加到 .tc-brand 之后的类名，用于按场景微调间距/字号 */
  className?: string
}

export function Brand({ height = 34, className }: BrandProps) {
  const enHeight = Math.max(11, Math.round(height * 0.42))
  const zhHeight = Math.max(10, Math.round(height * 0.34))
  const markWidth = Math.round(height * MARK_ASPECT)

  return (
    <Link href="/" className={className ? `tc-brand ${className}` : 'tc-brand'} aria-label="群岛 Psychipelago">
      <img
        className="tc-brand-mark"
        src={`${BASE_PATH}/brand/psychipelago-mark.webp`}
        alt=""
        aria-hidden="true"
        width={markWidth}
        height={height}
        style={{
          ['--tc-brand-w' as string]: `${markWidth}px`,
          ['--tc-brand-h' as string]: `${height}px`,
        }}
        decoding="async"
      />
      <span className="tc-brand-lockup" aria-hidden="true">
        <TextMask className="tc-brand-en" name="psychipelago-wordmark-en.svg" aspect={EN_ASPECT} height={enHeight} />
        <TextMask className="tc-brand-zh" name="psychipelago-name-zh.svg" aspect={ZH_ASPECT} height={zhHeight} />
      </span>
    </Link>
  )
}

export default Brand

/**
 * 单独的图形标（关于页标题区等不需要重复站名的场景）。
 * 站点用文字写站名，图形只负责「是哪一家」。
 */
export function BrandMark({ height = 72, className }: { height?: number; className?: string }) {
  const width = Math.round(height * MARK_ASPECT)
  return (
    <img
      className={className ? `tc-brand-mark ${className}` : 'tc-brand-mark'}
      src={`${BASE_PATH}/brand/psychipelago-mark.webp`}
      alt="群岛 Psychipelago 标识"
      width={width}
      height={height}
      decoding="async"
    />
  )
}
