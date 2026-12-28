import clsx from 'clsx'
import { useEffect, useMemo, useRef } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { messageReadTextOf, useAutoRead } from '../../services/chat/extras.js'
import { useInlineEdit } from '../../services/chat/inlineEdit.js'
import { describeReadAloudError, toggleReadAloud } from '../../services/speech/readAloud.js'
import { useSettings } from '../../services/settings.js'
import type { Session } from '../../services/chat/types.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { showToast } from '../base/toastState.js'
import { MessageList } from '../messages/MessageList.js'
import { ExtrasIcons } from './ExtrasIcons.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './SessionView.module.css'

/** 会话页：标题栏（移动端为顶栏）+ 消息列表，输入框吸底 */
export const SessionView = ({
  session,
  streaming,
  siderCollapsed,
}: {
  session: Session
  streaming: boolean
  siderCollapsed: boolean
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const title = session.title || t('untitledChat')
  const autoRead = useAutoRead((state) => state.mode === 'session')
  const readThinking = useSettings((state) => state.readThinking)
  const inlineEditing = useInlineEdit((state) => state.count > 0)
  const lastAssistant = useMemo(() => {
    const path = getVisibleMessages(session)
    for (let i = path.length - 1; i >= 0; i--) {
      const message = path[i]
      if (message.role === 'assistant') {
        return message
      }
    }
    return null
  }, [session])
  // 自动朗读新回复：只在这条最后回答从「生成中」变为「完成」时读一次
  const previousLast = useRef<{ id: string; status: string } | null>(null)
  useEffect(() => {
    const message = lastAssistant
    if (!message) {
      previousLast.current = null
      return
    }
    const previous = previousLast.current
    previousLast.current = { id: message.id, status: message.status }
    if (!autoRead) {
      return
    }
    if (!previous || previous.id !== message.id || previous.status === 'done') {
      return
    }
    if (message.status !== 'done') {
      return
    }
    if (message.stopReason === 'refusal') {
      return
    }
    const text = messageReadTextOf(message, readThinking)
    if (!text.trim()) {
      return
    }
    toggleReadAloud(message.id, text, (error) => showToast(describeReadAloudError(error)))
  }, [autoRead, lastAssistant, readThinking])
  return (
    <div className={styles.view}>
      {isMobile ? (
        <MobileHeader title={title} />
      ) : (
        <div className={styles.header}>
          <div className={clsx(styles.title, siderCollapsed && styles.withCollapsedSider)}>
            {title}
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 2 }}>
            <ExtrasIcons size="m" />
          </div>
        </div>
      )}
      <MessageList
        session={session}
        streaming={streaming}
        footer={
          <div
            className={styles.inputContainer}
            style={inlineEditing ? { display: 'none' } : undefined}
          >
            <ChatInput sessionId={session.id} />
            <div className={styles.caveat}>{t('contentCaveat')}</div>
          </div>
        }
      />
    </div>
  )
}
