import { useMemo, useState } from 'react'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { duplicateRoundsAsSession } from '../../services/chat/store.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { messageTextOf } from '../../services/chat/extras.js'
import { saveFile } from '../../services/download.js'
import { shareText } from '../../utils/share.js'
import { showToast } from '../base/toastState.js'
import { createId } from '../../utils/id.js'
import { estimateSelectedContentTokens } from '../../services/chat/nextContext.js'
import type { AssistantMessage, Message, Session, UserMessage } from '../../services/chat/types.js'
import styles from './SessionExportDialog.module.css'

type Round = {
  userId: string
  userText: string
  replyText: string
  user: UserMessage
  reply: AssistantMessage
}

const buildRounds = (session: Session): Round[] => {
  const path = getVisibleMessages(session)
  const rounds: Round[] = []
  for (let i = 0; i + 1 < path.length; i += 1) {
    const user = path[i]
    const reply = path[i + 1]
    if (user.role === 'user' && reply?.role === 'assistant') {
      rounds.push({
        userId: user.id,
        userText: messageTextOf(user) || '（图片/附件）',
        replyText: messageTextOf(reply) || '（无文字内容）',
        user,
        reply,
      })
      i += 1
    }
  }
  return rounds
}

const sanitizeName = (name: string) => (name || 'chat').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)

const buildSelectedMarkdown = (session: Session, selected: Set<string>): string => {
  const path = getVisibleMessages(session)
  const lines: string[] = ['# ' + (session.title || '未命名对话'), '']
  let index = 0
  for (let i = 0; i + 1 < path.length; i += 1) {
    const user = path[i]
    const reply = path[i + 1]
    if (user.role !== 'user' || reply?.role !== 'assistant' || !selected.has(user.id)) {
      continue
    }
    index += 1
    lines.push(
      '## 第 ' + index + ' 轮',
      '',
      '**我：**',
      '',
      messageTextOf(user) || '（图片/附件）',
      '',
      '**AI：**',
      '',
      messageTextOf(reply) || '（无文字内容）',
      ''
    )
    i += 1
  }
  return lines.join('\n')
}

/** 把选中的轮次拼成可直接交给系统分享的纯文本，不生成链接。 */
const buildSelectedPlainText = (session: Session, selected: Set<string>): string => {
  const path = getVisibleMessages(session)
  const lines: string[] = [session.title || '未命名对话', '']
  let index = 0
  for (let i = 0; i + 1 < path.length; i += 1) {
    const user = path[i]
    const reply = path[i + 1]
    if (user.role !== 'user' || reply?.role !== 'assistant' || !selected.has(user.id)) {
      continue
    }
    index += 1
    lines.push(
      '第 ' + index + ' 轮',
      '',
      '我：',
      '',
      messageTextOf(user) || '（图片/附件）',
      '',
      'AI：',
      '',
      messageTextOf(reply) || '（无文字内容）',
      ''
    )
    i += 1
  }
  return lines.join('\n')
}

/** 把选中的轮次拼成一条独立会话（新 id），用于导出 DeepSeek 官方格式 ZIP。 */
const buildSelectedSession = (session: Session, selected: Set<string>): Session | null => {
  const path = getVisibleMessages(session)
  const flat: Message[] = []
  for (let i = 0; i + 1 < path.length; i += 1) {
    const user = path[i]
    const reply = path[i + 1]
    if (user.role !== 'user' || reply?.role !== 'assistant' || !selected.has(user.id)) {
      continue
    }
    flat.push({ ...user, id: createId(), parentId: null, selectedChildId: undefined })
    flat.push({ ...reply, id: createId(), parentId: null, selectedChildId: undefined })
    i += 1
  }
  if (flat.length === 0) {
    return null
  }
  for (let i = 0; i < flat.length; i += 1) {
    flat[i].parentId = i === 0 ? null : flat[i - 1].id
    flat[i].selectedChildId = i + 1 < flat.length ? flat[i + 1].id : undefined
  }
  const now = Date.now()
  return {
    id: createId(),
    title: (session.title || '对话') + '（节选）',
    createdAt: now,
    updatedAt: now,
    messages: flat,
    rootMessageId: flat[0].id,
  }
}

const buildAllMarkdown = (session: Session): string => {
  const childrenByParent = new Map<string | null, Message[]>()
  for (const message of session.messages) {
    const key = message.parentId ?? null
    const list = childrenByParent.get(key)
    if (list) {
      list.push(message)
    } else {
      childrenByParent.set(key, [message])
    }
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.createdAt - b.createdAt)
  }
  const lines: string[] = [
    '# ' + (session.title || '未命名对话'),
    '',
    '> 含全部分支（按分支树遍历；分支编号如 1.2.1）',
    '',
  ]
  let total = 0
  const walk = (parent: string | null, prefix: string) => {
    const children = childrenByParent.get(parent) ?? []
    children.forEach((message, index) => {
      const label = prefix ? prefix + '.' + (index + 1) : String(index + 1)
      total += 1
      lines.push(
        '## ' + (message.role === 'user' ? '我' : 'AI') + ' · 分支 ' + label,
        '',
        messageTextOf(message) || '（无文字内容）',
        ''
      )
      walk(message.id, label)
    })
  }
  walk(null, '')
  if (total === 0) {
    lines.push('（没有消息）')
  }
  return lines.join('\n')
}

/** 导出 / 迁移当前对话：勾选轮次导出 Markdown、复制成新对话，或整条对话含全部分支导出。 */
export const SessionExportDialog = ({
  session,
  onClose,
}: {
  session: Session
  onClose: () => void
}) => {
  const rounds = useMemo(() => buildRounds(session), [session])
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(rounds.map((round) => round.userId))
  )
  const [busy, setBusy] = useState(false)
  const allSelected = rounds.length > 0 && selected.size === rounds.length
  const selectedContentTokens = useMemo(
    () => estimateSelectedContentTokens(rounds.filter((round) => selected.has(round.userId))),
    [rounds, selected]
  )
  const toggle = (id: string) =>
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  const exportSelected = async () => {
    if (selected.size === 0) {
      return
    }
    setBusy(true)
    try {
      await saveFile(
        buildSelectedMarkdown(session, selected),
        sanitizeName(session.title) + '_节选.md',
        'text/markdown;charset=utf-8'
      )
    } finally {
      setBusy(false)
    }
  }
  const exportSelectedZip = async () => {
    if (selected.size === 0) {
      return
    }
    setBusy(true)
    try {
      const part = buildSelectedSession(session, selected)
      if (!part) {
        return
      }
      const { exportArchive } = await import('../../services/chat/history/exportArchive.js')
      const blob = await exportArchive([part])
      await saveFile(blob, sanitizeName(session.title) + '_节选.zip', 'application/zip')
    } finally {
      setBusy(false)
    }
  }
  const shareSelected = async () => {
    if (selected.size === 0) {
      return
    }
    setBusy(true)
    try {
      const result = await shareText(buildSelectedPlainText(session, selected))
      if (result === 'copied') {
        showToast('当前环境不支持直接分享，已复制选中文本')
      } else if (result === 'failed') {
        showToast('分享失败，请复制后手动发送')
      }
    } finally {
      setBusy(false)
    }
  }
  const exportAllMarkdown = async () => {
    setBusy(true)
    try {
      await saveFile(
        buildAllMarkdown(session),
        sanitizeName(session.title) + '_全部分支.md',
        'text/markdown;charset=utf-8'
      )
    } finally {
      setBusy(false)
    }
  }
  const exportAllJson = async () => {
    setBusy(true)
    try {
      await saveFile(
        JSON.stringify(session),
        sanitizeName(session.title) + '_全部.json',
        'application/json'
      )
    } finally {
      setBusy(false)
    }
  }
  const duplicate = () => {
    if (selected.size === 0) {
      return
    }
    const id = duplicateRoundsAsSession(session.id, [...selected])
    if (id) {
      onClose()
    }
  }
  return (
    <Modal
      title="导出 / 迁移当前对话"
      className={styles.dialog}
      onClose={onClose}
      footer={
        <div className={styles.actions}>
          <Button
            size="m"
            variant="outlined"
            disabled={selected.size === 0 || busy}
            onClick={duplicate}
          >
            新建对话（含所选）
          </Button>
          <Button
            size="m"
            variant="outlined"
            disabled={selected.size === 0 || busy}
            onClick={() => void exportSelected()}
          >
            导出所选 Markdown
          </Button>
          <Button
            size="m"
            variant="outlined"
            disabled={selected.size === 0 || busy}
            onClick={() => void exportSelectedZip()}
          >
            导出所选 ZIP（DeepSeek 格式）
          </Button>
          <Button
            size="m"
            variant="outlined"
            disabled={selected.size === 0 || busy}
            onClick={() => void shareSelected()}
          >
            分享所选（纯文本）
          </Button>
          <Button
            size="m"
            variant="outlined"
            disabled={busy}
            onClick={() => void exportAllMarkdown()}
          >
            全部 Markdown（含分支）
          </Button>
          <Button size="m" variant="outlined" disabled={busy} onClick={() => void exportAllJson()}>
            全部 JSON（含分支）
          </Button>
        </div>
      }
    >
      <div className={styles.hint}>
        当前分支共 {rounds.length}{' '}
        轮问答；勾选要带走的轮次。「新建对话」会把这些轮次复制成一个新会话，原对话不动。
      </div>
      <div className={styles.toolbar}>
        <Button
          size="s"
          variant="outlined"
          onClick={() => setSelected(new Set(rounds.map((round) => round.userId)))}
        >
          全选
        </Button>
        <Button size="s" variant="outlined" onClick={() => setSelected(new Set())}>
          全不选
        </Button>
        <span className={styles.count}>
          {allSelected ? '已全选' : '已选 ' + selected.size + ' 轮'}
        </span>
      </div>
      <div
        className={styles.estimate}
        title="按 1M 窗口粗估：只看选中的问答正文和附件，不含系统提示词、下一条提问和普通搜索临时结果。"
      >
        已选内容约 {((selectedContentTokens / 1_000_000) * 100).toFixed(1)}%（
        {selectedContentTokens.toLocaleString()} / 1,000,000 tokens；含附件，不含系统提示词）
      </div>
      <div className={styles.list}>
        {rounds.length === 0 ? (
          <div className={styles.empty}>当前分支没有可导出的问答轮次。</div>
        ) : (
          rounds.map((round, index) => (
            <label key={round.userId} className={styles.row}>
              <input
                type="checkbox"
                checked={selected.has(round.userId)}
                onChange={() => toggle(round.userId)}
              />
              <span className={styles.index}>{index + 1}</span>
              <span className={styles.text}>
                <b>我：</b>
                {round.userText.replace(/\s+/g, ' ').slice(0, 60)}
                <br />
                <b>AI：</b>
                {round.replyText.replace(/\s+/g, ' ').slice(0, 60)}
              </span>
            </label>
          ))
        )}
      </div>
      <div className={styles.note}>
        <b>格式怎么选：</b>
        <br />· <b>ZIP（DeepSeek 官方格式）</b>：能导入本
        App（导入历史选「仅添加」）、RikkaHub、官方 chat-demo；全部对话的 ZIP 在 设置 → 数据管理 →
        导出所有历史对话。
        <br />· <b>Markdown</b>：给人读、贴笔记、发给别人，不能导回任何 App。
        <br />· <b>JSON</b>：本 App 的完整原始结构（含分支/思考），用于备份或程序处理，不是 DeepSeek
        导入格式。
        <br />· <b>分享所选（纯文本）</b>：只交给系统分享，不生成链接。
      </div>
    </Modal>
  )
}
