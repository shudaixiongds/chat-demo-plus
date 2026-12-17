import { useEffect } from 'react'
import { contextPercentOfSession } from '../../services/chat/autoCompress.js'
import { contextWarningPercentOf, useCompressSettings } from '../../services/chat/compression.js'
import { useContextWarning } from '../../services/chat/contextWarning.js'
import { useExtras } from '../../services/chat/extras.js'
import { useChatStore } from '../../services/chat/store.js'
import styles from './ContextNotice.module.css'

/** 当前分支上下文达到动态提示线时在顶部提示一次；叉掉后最后一条回答的百分比会变成橙色大字。 */
export const ContextNotice = () => {
  const percent = useChatStore((state) => {
    const id = state.activeId
    if (id === null) {
      return null
    }
    const session = state.sessionCache[id]
    return session ? contextPercentOfSession(session) : null
  })
  const dismissed = useContextWarning((state) => state.dismissed)
  const dismiss = useContextWarning((state) => state.dismiss)
  const reset = useContextWarning((state) => state.reset)
  const mode = useCompressSettings((state) => state.mode)
  const threshold = useCompressSettings((state) => state.threshold)
  const keep = useCompressSettings((state) => state.keep)
  const warningPercent = contextWarningPercentOf(mode, threshold, keep)
  const warningLabel = Number.isInteger(warningPercent)
    ? String(warningPercent)
    : warningPercent.toFixed(1)
  useEffect(() => {
    if (percent !== null && percent < warningPercent && dismissed) {
      reset()
    }
  }, [percent, warningPercent, dismissed, reset])
  if (percent === null || percent < warningPercent || dismissed) {
    return null
  }
  return (
    <div className={styles.notice} role="status">
      <span className={styles.text}>
        上下文已用 {percent.toFixed(1)}%（≥ {warningLabel}%）快满了，建议先把前面的对话压成摘要；旧内容仍会留在分支树里。
      </span>
      <button
        type="button"
        className={styles.action}
        onClick={() => useExtras.getState().openPanel('compress')}
      >
        压缩上下文
      </button>
      <button type="button" className={styles.close} aria-label="关闭提醒" onClick={dismiss}>
        ×
      </button>
    </div>
  )
}
