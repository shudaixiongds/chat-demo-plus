import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconCheckOutline16, IconCopyOutline16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { showToast } from '../base/toastState.js'
import { useSettings } from '../../services/settings.js'
import { copyText } from '../../utils/clipboard.js'
import { useTextSelection } from './textSelectionState.js'

const LONG_PRESS_MS = 500
const MOVE_CANCEL_PX = 10

/** 点按复制整条；长按（设置开启时）打开选择文本层。复制成功后图标换成对勾 1 秒。 */
export const CopyButton = ({ text }: { text: string }) => {
  const t = useTranslate()
  const longPressSelect = useSettings((state) => state.longPressSelect)
  const openTextSelection = useTextSelection((state) => state.open)
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pressTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null)
  const longPressFiredRef = useRef(false)

  useEffect(
    () => () => {
      clearTimeout(timerRef.current)
      clearTimeout(pressTimerRef.current)
    },
    []
  )

  const clearPress = () => {
    if (pressTimerRef.current !== undefined) {
      clearTimeout(pressTimerRef.current)
      pressTimerRef.current = undefined
    }
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!longPressSelect || (event.pointerType === 'mouse' && event.button !== 0)) {
      return
    }
    pressOriginRef.current = { x: event.clientX, y: event.clientY }
    longPressFiredRef.current = false
    clearPress()
    pressTimerRef.current = setTimeout(() => {
      pressTimerRef.current = undefined
      longPressFiredRef.current = true
      openTextSelection(text)
    }, LONG_PRESS_MS)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const origin = pressOriginRef.current
    if (!origin) {
      return
    }
    if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > MOVE_CANCEL_PX) {
      clearPress()
      pressOriginRef.current = null
    }
  }

  const handlePointerEnd = () => {
    clearPress()
    pressOriginRef.current = null
  }

  return (
    <IconButton
      icon={copied ? <IconCheckOutline16 /> : <IconCopyOutline16 />}
      tooltip={longPressSelect ? '复制（长按选择文本）' : t('copy')}
      tooltipPlacement="bottom"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onPointerLeave={handlePointerEnd}
      onContextMenu={(event) => event.preventDefault()}
      onClick={async () => {
        if (longPressFiredRef.current) {
          longPressFiredRef.current = false
          return
        }
        if (copied) {
          return
        }
        if (!(await copyText(text))) {
          showToast({ key: 'copyFailed' })
          return
        }
        setCopied(true)
        timerRef.current = setTimeout(() => setCopied(false), 1000)
      }}
    />
  )
}
