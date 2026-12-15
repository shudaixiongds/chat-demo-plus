import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { getVisibleMessages } from '../../services/chat/branches.js'
import * as db from '../../services/chat/db.js'
import { selectSession, useChatStore } from '../../services/chat/store.js'
import {
  messageTextOf,
  useExtras,
  useFavorites,
  type FavoriteItem,
} from '../../services/chat/extras.js'
import type { Message, Session } from '../../services/chat/types.js'
import styles from './SessionExtras.module.css'

const excerpt = (text: string, index: number, length: number) => {
  const start = Math.max(0, index - 30)
  const end = Math.min(text.length, index + length + 60)
  return (
    (start > 0 ? '…' : '') +
    text.slice(start, end).replace(/\s+/g, ' ') +
    (end < text.length ? '…' : '')
  )
}

const formatTime = (time: number) => {
  if (!Number.isFinite(time) || time <= 0) {
    return ''
  }
  const date = new Date(time)
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    date.getFullYear() +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    ' ' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  )
}

const useActiveSession = () =>
  useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )

/** 扩展面板（全局/本会话搜索、分支树、收藏），挂在 App 顶层，任何页面都能弹。 */
export const ExtrasOverlays = () => {
  const panel = useExtras((state) => state.panel)
  if (panel === null) {
    return null
  }
  if (panel === 'search') {
    return <SearchOverlay scope="global" />
  }
  if (panel === 'search-session') {
    return <SearchOverlay scope="session" />
  }
  if (panel === 'tree') {
    return <TreeOverlay />
  }
  return <FavoritesOverlay />
}

const closePanel = () => useExtras.getState().openPanel(null)

const goTo = (sessionId: string, messageId: string) => {
  const activeId = useChatStore.getState().activeId
  if (sessionId !== activeId) {
    selectSession(sessionId)
  }
  useExtras.getState().requestFocus(sessionId, messageId)
}

type SearchHit = {
  sessionId: string
  sessionTitle: string
  messageId: string
  role: 'user' | 'assistant'
  snippet: string
  at: number
}

const collectHits = (
  session: Session,
  keyword: string,
  hits: SearchHit[],
  max: number
) => {
  for (const message of session.messages) {
    if (hits.length >= max) {
      return
    }
    const text = messageTextOf(message)
    const index = text.toLowerCase().indexOf(keyword)
    if (index >= 0) {
      hits.push({
        sessionId: session.id,
        sessionTitle: session.title || '（无标题）',
        messageId: message.id,
        role: message.role,
        snippet: excerpt(text, index, keyword.length),
        at: message.createdAt,
      })
    }
  }
}

const SearchOverlay = ({ scope }: { scope: 'session' | 'global' }) => {
  const activeSession = useActiveSession()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchHit[]>([])
  const [searched, setSearched] = useState(false)
  const [busy, setBusy] = useState(false)
  const runSearch = async () => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) {
      setResults([])
      setSearched(false)
      return
    }
    setBusy(true)
    try {
      const hits: SearchHit[] = []
      if (scope === 'session') {
        if (activeSession) {
          collectHits(activeSession, keyword, hits, 5000)
        }
      } else {
        const summaries = await db.loadSessionSummaries()
        for (const summary of summaries) {
          const loaded = await db.loadSession(summary.id)
          if (loaded) {
            collectHits(loaded, keyword, hits, 5000)
          }
        }
      }
      hits.sort((a, b) => b.at - a.at)
      setResults(hits.slice(0, 100))
      setSearched(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={styles.overlay} onClick={closePanel}>
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHead}>
          <div className={styles.dialogTitle}>
            {scope === 'session'
              ? '搜索本对话（这个会话的所有分支）'
              : '全局搜索（所有会话、所有分支）'}
          </div>
          <button type="button" className={styles.close} onClick={closePanel}>
            ✕
          </button>
        </div>
        <div className={styles.dialogBody}>
          <div className={styles.searchRow}>
            <input
              className={styles.searchInput}
              autoFocus
              value={query}
              placeholder="输入关键词，回车搜索"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  void runSearch()
                }
              }}
            />
            <button
              type="button"
              className={styles.searchBtn}
              disabled={busy}
              onClick={() => void runSearch()}
            >
              {busy ? '搜索中…' : '搜索'}
            </button>
          </div>
          {scope === 'session' && !activeSession ? (
            <div className={styles.muted}>先打开一个会话再搜索。</div>
          ) : null}
          {searched && results.length === 0 ? (
            <div className={styles.muted}>没有找到。</div>
          ) : null}
          {results.map((hit) => (
            <button
              key={hit.sessionId + ':' + hit.messageId}
              type="button"
              className={styles.result}
              onClick={() => goTo(hit.sessionId, hit.messageId)}
            >
              <div className={styles.resultTitle}>
                {hit.sessionTitle} · {hit.role === 'user' ? '我的提问' : 'AI 回答'}
                {hit.at > 0 ? ' · ' + formatTime(hit.at) : ''}
              </div>
              <div className={styles.resultSnippet}>{hit.snippet}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

const TreeOverlay = () => {
  const activeSession = useActiveSession()
  const path = useMemo(
    () => (activeSession ? getVisibleMessages(activeSession) : []),
    [activeSession]
  )
  const pathSet = useMemo(() => new Set(path.map((message) => message.id)), [path])
  const childrenMap = useMemo(() => {
    const map = new Map<string | null, Message[]>()
    for (const message of activeSession?.messages ?? []) {
      const key = message.parentId ?? null
      const list = map.get(key)
      if (list) {
        list.push(message)
      } else {
        map.set(key, [message])
      }
    }
    return map
  }, [activeSession])
  const roots = childrenMap.get(null) ?? []
  return (
    <div className={styles.overlay} onClick={closePanel}>
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHead}>
          <div className={styles.dialogTitle}>
            分支树（{activeSession ? activeSession.messages.length : 0} 条消息；高亮为当前分支，点任意消息可切过去）
          </div>
          <button type="button" className={styles.close} onClick={closePanel}>
            ✕
          </button>
        </div>
        <div className={styles.dialogBody}>
          {!activeSession ? (
            <div className={styles.muted}>先打开一个会话。</div>
          ) : roots.length === 0 ? (
            <div className={styles.muted}>暂无消息</div>
          ) : (
            roots.map((root) => (
              <TreeNode
                key={root.id}
                sessionId={activeSession.id}
                message={root}
                depth={0}
                childrenMap={childrenMap}
                pathSet={pathSet}
              />
            ))
          )}
        </div>
      </div>
    </div>
  )
}

const TreeNode = ({
  sessionId,
  message,
  depth,
  childrenMap,
  pathSet,
}: {
  sessionId: string
  message: Message
  depth: number
  childrenMap: Map<string | null, Message[]>
  pathSet: Set<string>
}) => {
  const children = childrenMap.get(message.id) ?? []
  const [open, setOpen] = useState(() => pathSet.has(message.id))
  const isPath = pathSet.has(message.id)
  const text = messageTextOf(message).replace(/\s+/g, ' ').trim().slice(0, 80)
  return (
    <div>
      <div
        className={clsx(styles.node, isPath && styles.nodeActive)}
        style={{ paddingLeft: Math.min(depth, 6) * 12 }}
      >
        {children.length > 0 ? (
          <button
            type="button"
            className={styles.toggle}
            onClick={() => setOpen((value) => !value)}
            aria-label="展开/收起"
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className={styles.toggle}>·</span>
        )}
        <button
          type="button"
          className={styles.nodeBtn}
          onClick={() => useExtras.getState().requestFocus(sessionId, message.id)}
        >
          <span className={clsx(styles.role, message.role === 'assistant' && styles.roleAi)}>
            {message.role === 'user' ? '我' : 'AI'}
          </span>
          <span className={styles.nodeText}>{text || '（图片/空）'}</span>
          {children.length > 1 ? <span className={styles.badge}>{children.length} 支</span> : null}
        </button>
      </div>
      {open
        ? children.map((child) => (
            <TreeNode
              key={child.id}
              sessionId={sessionId}
              message={child}
              depth={depth + 1}
              childrenMap={childrenMap}
              pathSet={pathSet}
            />
          ))
        : null}
    </div>
  )
}

const FavoritesOverlay = () => {
  const items = useFavorites((state) => state.items)
  const remove = useFavorites((state) => state.remove)
  return (
    <div className={styles.overlay} onClick={closePanel}>
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHead}>
          <div className={styles.dialogTitle}>收藏（全局 · {items.length} 条）</div>
          <button type="button" className={styles.close} onClick={closePanel}>
            ✕
          </button>
        </div>
        <div className={styles.dialogBody}>
          {items.length === 0 ? (
            <div className={styles.muted}>
              还没有收藏。在消息操作栏点 ☆ 可收藏；任意会话、任意分支的消息都能定位。
            </div>
          ) : (
            items.map((item: FavoriteItem) => (
              <div key={item.sessionId + ':' + item.messageId} className={styles.favItem}>
                <button
                  type="button"
                  className={styles.favText}
                  onClick={() => goTo(item.sessionId, item.messageId)}
                >
                  <div className={styles.resultTitle}>
                    {(item.sessionTitle || '（会话）') +
                      ' · ' +
                      (item.role === 'user' ? '我的提问' : 'AI 回答') +
                      (item.at > 0 ? ' · ' + formatTime(item.at) : '')}
                  </div>
                  <div className={styles.resultSnippet}>{item.text}</div>
                </button>
                <button
                  type="button"
                  className={styles.close}
                  title="取消收藏"
                  onClick={() => remove(item.sessionId, item.messageId)}
                >
                  ☆
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
