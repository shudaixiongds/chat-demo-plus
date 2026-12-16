import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { IconEditOutline16, IconTrashOutline16 } from '../base/icons.js'
import { getFileViewType, isImage } from '../../services/attachments.js'
import { deleteTurn, editMessage, editUserContent, retryUpload, undoDeleteTurn, useChatStore } from '../../services/chat/store.js'
import { isFavorite, useFavorites } from '../../services/chat/extras.js'
import { usePersona } from '../../services/chat/persona.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import type { UserMessage as UserMessageType } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { showToast } from '../base/toastState.js'
import {
  BranchSwitcher,
  type MessageVersions,
  type SelectMessageVersion,
} from './BranchSwitcher.js'
import { MessageFile } from './MessageFile.js'
import { CopyButton } from './CopyButton.js'
import styles from './UserMessage.module.css'

export const UserMessage = memo(function UserMessage({
  sessionId,
  message,
  retryUploadId,
  isFirst,
  isLast,
  busy,
  versions,
  onSelectVersion,
}: {
  sessionId: string
  message: UserMessageType
  /** 回答因补传附件失败可重试时为该回答 id */
  retryUploadId: string | null
  isFirst: boolean
  isLast: boolean
  busy: boolean
  versions: MessageVersions
  onSelectVersion: SelectMessageVersion
}) {
  const t = useTranslate()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.content)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const isMobile = useIsMobile()
  const favorites = useFavorites((state) => state.items)
  const toggleFavorite = useFavorites((state) => state.toggle)
  const favorite = isFavorite(favorites, sessionId, message.id)
  const canSend = !busy && (draft.trim() !== '' || message.files.length > 0)
  const persona = usePersona()

  useLayoutEffect(() => {
    const textarea = textareaRef.current
    if (editing && textarea) {
      textarea.style.height = 'auto'
      textarea.style.height = `${Math.min(textarea.scrollHeight, 202)}px`
    }
  }, [editing, draft])

  const sendEdit = () => {
    if (canSend && ensureApiKey() && editMessage(sessionId, message.id, draft.trim())) {
      stopReadAloud()
      setEditing(false)
    }
  }

  return (
    <div
      className={clsx(styles.container, isFirst && styles.isFirst)}
      data-message-id={message.id}
      data-message-role="user"
    >
      {persona.meName || persona.meAvatar ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          {persona.meName ? (
            <span style={{ fontSize: 12, color: '#8a8f9c' }}>{persona.meName}</span>
          ) : null}
          {persona.meAvatar ? (
            <img
              src={persona.meAvatar}
              alt=""
              style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover' }}
            />
          ) : null}
        </div>
      ) : null}
      {message.files.length > 0 ? (
        <div
          className={clsx(
            styles.files,
            message.files.some((file) => !isImage(getFileViewType(file.name))) &&
              styles.filesWithDocuments
          )}
        >
          {message.files.map((file) => (
            <MessageFile
              key={file.id}
              file={file}
              onRetry={retryUploadId ? () => retryUpload(sessionId, retryUploadId) : null}
            />
          ))}
        </div>
      ) : null}
      {editing ? (
        <div className={styles.editor}>
          <textarea
            ref={textareaRef}
            className={styles.textarea}
            aria-label={t('editMessage')}
            autoFocus
            rows={1}
            value={draft}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) {
                return
              }
              if (event.key === 'Escape') {
                setEditing(false)
              } else if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !isMobile) {
                event.preventDefault()
                sendEdit()
              }
            }}
          />
          <div className={styles.editorActions}>
            <Button size="s" variant="outlined" onClick={() => setEditing(false)}>
              {t('cancel')}
            </Button>
            <Button
              size="s"
              variant="outlined"
              disabled={busy || (!draft.trim() && message.files.length === 0)}
              onClick={() => {
                if (editUserContent(sessionId, message.id, draft.trim())) {
                  stopReadAloud()
                  setEditing(false)
                }
              }}
            >
              确定
            </Button>
            <Button size="s" disabled={!canSend} onClick={sendEdit}>
              {t('send')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {message.content ? <div className={styles.bubble}>{message.content}</div> : null}
          <div className={styles.bottom}>
            <div className={clsx(styles.actions, isLast && styles.alwaysShow)}>
              {message.content ? <CopyButton text={message.content} /> : null}
              <IconButton
                icon={<IconEditOutline16 />}
                tooltip={t('editMessage')}
                tooltipPlacement="bottom"
                disabled={busy}
                onClick={() => {
                  setDraft(message.content)
                  setEditing(true)
                }}
              />
              <IconButton
                icon={<span style={{ fontSize: 14, lineHeight: 1 }}>{favorite ? '★' : '☆'}</span>}
                tooltip={favorite ? '取消收藏' : '收藏（任意分支都能定位）'}
                tooltipPlacement="bottom"
                onClick={() =>
                  toggleFavorite({
                    sessionId,
                    messageId: message.id,
                    role: 'user',
                    text: message.content.slice(0, 200),
                    at: Date.now(),
                    sessionTitle:
                      useChatStore
                        .getState()
                        .sessions.find((entry) => entry.id === sessionId)?.title ?? '',
                  })
                }
              />
              <IconButton
                icon={<IconTrashOutline16 />}
                tooltip="删除本轮（保留为旁支）"
                tooltipPlacement="bottom"
                disabled={busy}
                onClick={() => {
                  if (
                    !window.confirm(
                      '把这一轮从当前分支上删掉？\n内容会保留在旁支里，删掉后几秒内可以点提示条上的「撤销」恢复。'
                    )
                  ) {
                    return
                  }
                  stopReadAloud()
                  if (deleteTurn(sessionId, message.id)) {
                    showToast('已删除这一轮（内容保留在旁支）', {
                      label: '撤销',
                      run: () => {
                        undoDeleteTurn(sessionId)
                      },
                    })
                  }
                }}
              />
            </div>
            <BranchSwitcher versions={versions} disabled={busy} onSelect={onSelectVersion} />
          </div>
        </>
      )}
    </div>
  )
})
