import { memo, useMemo, useState } from 'react'
import { Button } from '../base/Button.js'
import { editAssistantContent, useChatStore } from '../../services/chat/store.js'
import { messageTextOf, useExtras } from '../../services/chat/extras.js'
import { useInlineEditMarker } from '../../services/chat/inlineEdit.js'
import type { AssistantMessage } from '../../services/chat/types.js'

const ROUNDS_PAGE = 20

/** 压缩上下文生成的「前情提要」卡：会附在系统提示词后面；可查看、可编辑、可展开被压掉的轮次、可切回压缩前。 */
export const SummaryCard = memo(function SummaryCard({
  sessionId,
  message,
  busy,
}: {
  sessionId: string
  message: AssistantMessage
  busy: boolean
}) {
  const [editing, setEditing] = useState(false)
  useInlineEditMarker(editing)
  const [draft, setDraft] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [visibleRounds, setVisibleRounds] = useState(ROUNDS_PAGE)
  const session = useChatStore((state) => state.sessionCache[sessionId])
  const messageById = useMemo(
    () => new Map((session?.messages ?? []).map((item) => [item.id, item])),
    [session]
  )
  const rounds = message.compressedRounds ?? []
  // 旧版压缩（v4.0~v4.3）的摘要卡没有 compressedFrom：若是两个根分支，另一个根就是「压缩前」。
  const compressedFrom =
    message.compressedFrom ??
    (() => {
      if (!session) {
        return undefined
      }
      const roots = session.messages.filter((item) => (item.parentId ?? null) === null)
      if (roots.length !== 2) {
        return undefined
      }
      const other = roots.find((item) => item.id !== message.id)
      return other && !(other.role === 'assistant' && other.summary) ? other.id : undefined
    })()
  const text = message.blocks
    .map((block) => (block.type === 'text' ? block.text : ''))
    .filter(Boolean)
    .join('\n')
  return (
    <div
      data-message-id={message.id}
      data-message-role="summary"
      style={{
        margin: '10px 0 18px',
        border: '1px solid var(--dsw-alias-border-l2, #d7ddf0)',
        borderRadius: 12,
        padding: '10px 12px',
        background: 'var(--dsw-alias-bg-base, #f7f8ff)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
          marginBottom: 6,
          fontSize: 12,
          color: 'var(--dsw-alias-label-secondary, #5b6b8c)',
          fontWeight: 600,
        }}
      >
        <span>
          📌 前情提要
          {message.compressedAuto ? '（自动压缩）' : ''}
          {rounds.length > 0 ? ` · 压缩了 ${rounds.length} 轮` : '（上下文已压缩）'}
        </span>
        <span style={{ marginLeft: 'auto' }} />
        {compressedFrom ? (
          <Button
            size="s"
            variant="outlined"
            disabled={busy}
            onClick={() => useExtras.getState().requestFocus(sessionId, compressedFrom)}
          >
            切回压缩前
          </Button>
        ) : null}
        {editing ? null : (
          <Button
            size="s"
            variant="outlined"
            disabled={busy}
            onClick={() => {
              setDraft(text)
              setEditing(true)
            }}
          >
            编辑
          </Button>
        )}
      </div>
      {editing ? (
        <>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={8}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              border: '1px solid #cbd0dd',
              borderRadius: 10,
              padding: 10,
              fontSize: 13,
              lineHeight: 1.6,
              fontFamily: 'inherit',
              background: 'transparent',
              color: 'inherit',
              resize: 'vertical',
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
            <Button size="s" variant="outlined" onClick={() => setEditing(false)}>
              取消
            </Button>
            <Button
              size="s"
              disabled={busy}
              onClick={() => {
                if (editAssistantContent(sessionId, message.id, { text: draft })) {
                  setEditing(false)
                }
              }}
            >
              保存修改
            </Button>
          </div>
        </>
      ) : (
        <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.7 }}>
          {text || '（空）'}
        </div>
      )}
      {rounds.length > 0 ? (
        <div
          style={{
            marginTop: 8,
            borderTop: '1px dashed var(--dsw-alias-border-l2, #cbd0dd)',
            paddingTop: 8,
          }}
        >
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            style={{
              border: 'none',
              background: 'transparent',
              padding: 0,
              color: 'var(--dsw-alias-label-secondary, #5b6b8c)',
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            {expanded ? '收起' : '展开'}被压缩的 {rounds.length} 轮对话（旧内容都还在）
          </button>
          {expanded ? (
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {rounds.slice(0, visibleRounds).map((round, index) => {
                const user = messageById.get(round.userId)
                const reply = messageById.get(round.assistantId)
                return (
                  <div
                    key={round.userId}
                    style={{
                      fontSize: 12,
                      lineHeight: 1.6,
                      borderTop: index === 0 ? 'none' : '1px solid var(--dsw-alias-border-l2, #eee)',
                      paddingTop: index === 0 ? 0 : 8,
                    }}
                  >
                    <div
                      style={{
                        color: 'var(--dsw-alias-label-secondary, #666)',
                        marginBottom: 2,
                      }}
                    >
                      第 {index + 1} 轮
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>
                      <b>我：</b>
                      {user ? messageTextOf(user) : '（消息已不在）'}
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>
                      <b>AI：</b>
                      {reply ? messageTextOf(reply) : '（消息已不在）'}
                    </div>
                  </div>
                )
              })}
              {visibleRounds < rounds.length ? (
                <button
                  type="button"
                  onClick={() => setVisibleRounds((value) => value + ROUNDS_PAGE)}
                  style={{
                    alignSelf: 'flex-start',
                    border: '1px solid var(--dsw-alias-border-l2, #ccc)',
                    background: 'transparent',
                    borderRadius: 999,
                    padding: '4px 12px',
                    fontSize: 12,
                    color: 'var(--dsw-alias-label-secondary, #666)',
                    cursor: 'pointer',
                  }}
                >
                  再显示 {ROUNDS_PAGE} 轮（还有 {rounds.length - visibleRounds} 轮）
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
})
