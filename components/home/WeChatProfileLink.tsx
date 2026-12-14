'use client'

import { useRef, useState, type MouseEvent } from 'react'
import { X } from 'lucide-react'

const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/+$/, '')

// WeChat rejects profile links opened outside its client, so the QR code is the
// only working public entry until a reliable profile URL exists.
export function WeChatProfileLink() {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [imageOpen, setImageOpen] = useState(false)

  const closeOnBackdrop = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) dialogRef.current?.close()
  }

  return (
    <>
      <button type="button" className="tc-home-wechat-trigger" onClick={() => {
        setImageOpen(true)
        dialogRef.current?.showModal()
      }}>
        群岛 Psychipelago
      </button>
      <dialog
        ref={dialogRef}
        className="tc-home-wechat-dialog"
        aria-labelledby="home-wechat-dialog-title"
        onClick={closeOnBackdrop}
      >
        <div className="tc-home-wechat-head">
          <h2 id="home-wechat-dialog-title">微信公众号</h2>
          <button
            type="button"
            className="tc-home-wechat-close"
            aria-label="关闭"
            onClick={() => dialogRef.current?.close()}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {imageOpen && (
          <img
            src={`${basePath}/brand/psychipelago-wechat.jpg`}
            alt="群岛 Psychipelago 微信公众号二维码"
            width={430}
            height={430}
            loading="lazy"
            decoding="async"
          />
        )}
        <p>微信扫一扫，关注 群岛 Psychipelago</p>
      </dialog>
    </>
  )
}
