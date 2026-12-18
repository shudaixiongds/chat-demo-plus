import { useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { copyText } from '../../utils/clipboard.js'
import { shareText } from '../../utils/share.js'
import { useTextSelection } from './textSelectionState.js'
import styles from './TextSelectionDialog.module.css'

type CaretDocument = Document & {
  caretRangeFromPoint?: (x: number, y: number) => Range | null
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
}

/** 不把 emoji 等代理对从中间切开。 */
const snapOffset = (text: string, offset: number) => {
  const index = Math.max(0, Math.min(text.length, offset))
  if (index <= 0 || index >= text.length) {
    return index
  }
  const before = text.charCodeAt(index - 1)
  const current = text.charCodeAt(index)
  return before >= 0xd800 && before <= 0xdbff && current >= 0xdc00 && current <= 0xdfff
    ? index - 1
    : index
}

export const TextSelectionDialog = () => {
  const text = useTextSelection((state) => state.text)
  const close = useTextSelection((state) => state.close)
  return text === null ? null : <TextSelectionEditor text={text} onClose={close} />
}

const TextSelectionEditor = ({ text, onClose }: { text: string; onClose: () => void }) => {
  const t = useTranslate()
  const [start, setStart] = useState<number | null>(null)
  const [end, setEnd] = useState<number | null>(null)
  const textRef = useRef<HTMLDivElement>(null)

  const selected =
    start !== null && end !== null
      ? text.slice(Math.min(start, end), Math.max(start, end))
      : ''

  const getOffset = (clientX: number, clientY: number): number | null => {
    const root = textRef.current
    if (!root) {
      return null
    }
    const doc = document as CaretDocument
    let range: Range | null = null
    try {
      range = doc.caretRangeFromPoint?.(clientX, clientY) ?? null
      if (!range && doc.caretPositionFromPoint) {
        const position = doc.caretPositionFromPoint(clientX, clientY)
        if (position) {
          range = document.createRange()
          range.setStart(position.offsetNode, position.offset)
          range.collapse(true)
        }
      }
    } catch {
      return null
    }
    if (!range || !root.contains(range.startContainer)) {
      return null
    }
    try {
      const measure = document.createRange()
      measure.selectNodeContents(root)
      measure.setEnd(range.startContainer, range.startOffset)
      return snapOffset(text, measure.toString().length)
    } catch {
      return null
    }
  }

  const handleTextClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const offset = getOffset(event.clientX, event.clientY)
    if (offset === null) {
      return
    }
    if (start === null || end !== null) {
      setStart(offset)
      setEnd(null)
    } else {
      setEnd(offset)
    }
  }

  const handleSelectAll = () => {
    setStart(0)
    setEnd(text.length)
  }

  const handleCopy = async () => {
    if (!selected) {
      return
    }
    if (await copyText(selected)) {
      showToast(t('copied'))
    } else {
      showToast({ key: 'copyFailed' })
    }
  }

  const handleShare = async () => {
    if (!selected) {
      return
    }
    const result = await shareText(selected)
    if (result === 'copied') {
      showToast('当前环境不支持直接分享，已复制选中文本')
    } else if (result === 'failed') {
      showToast('分享失败，请复制后手动发送')
    }
  }

  const hint =
    start === null
      ? '点一下选起点，再点一下选终点；也可以直接全选。'
      : end === null
        ? '起点已选，再点一下选终点。'
        : selected
          ? `已选择 ${Array.from(selected).length} 字。`
          : '起点和终点相同，再点一下终点。'

  const renderText = () => {
    if (start === null) {
      return text
    }
    if (end === null) {
      return (
        <>
          {text.slice(0, start)}
          <span className={styles.anchor} aria-hidden="true" />
          {text.slice(start)}
        </>
      )
    }
    const from = Math.min(start, end)
    const to = Math.max(start, end)
    return (
      <>
        {text.slice(0, from)}
        <span className={styles.anchor} aria-hidden="true" />
        <mark className={styles.highlight}>{text.slice(from, to)}</mark>
        <span className={styles.anchor} aria-hidden="true" />
        {text.slice(to)}
      </>
    )
  }

  return (
    <Modal
      title="选择文本"
      className={styles.dialog}
      onClose={onClose}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button variant="outlined" size="m" disabled={!selected} onClick={() => void handleCopy()}>
            复制
          </Button>
          <Button size="m" disabled={!selected} onClick={() => void handleShare()}>
            分享
          </Button>
        </>
      }
    >
      <div className={styles.toolbar}>
        <span className={styles.hint}>{hint}</span>
        <Button variant="outlined" size="s" onClick={handleSelectAll}>
          全选
        </Button>
      </div>
      <div className={styles.textWrap}>
        <div
          ref={textRef}
          className={styles.text}
          onClick={handleTextClick}
          onContextMenu={(event) => event.preventDefault()}
        >
          {renderText()}
        </div>
      </div>
    </Modal>
  )
}
