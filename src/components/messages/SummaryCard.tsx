import { memo, useState } from 'react'
import { Button } from '../base/Button.js'
import { editAssistantContent } from '../../services/chat/store.js'
import type { AssistantMessage } from '../../services/chat/types.js'

/** 压缩上下文生成的「前情提要」卡：会附在系统提示词后面；可查看、可编辑。 */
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
  const [draft, setDraft] = useState('')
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
          gap: 8,
          marginBottom: 6,
          fontSize: 12,
          color: 'var(--dsw-alias-label-secondary, #5b6b8c)',
          fontWeight: 600,
        }}
      >
        📌 前情提要（上下文已压缩；更早的内容保留在分支树里）
        <span style={{ marginLeft: 'auto' }} />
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
    </div>
  )
})
