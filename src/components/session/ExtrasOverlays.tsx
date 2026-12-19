import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type TouchEvent,
  type UIEvent,
  type WheelEvent,
} from 'react'
import clsx from 'clsx'
import {
  DEFAULT_MAIN_COLOR,
  DEFAULT_SIDE_COLOR,
  getBranchStructure,
  getMainPathIds,
  getVisibleMessages,
  resolveMainLeafId,
  type BranchInfo,
} from '../../services/chat/branches.js'
import * as db from '../../services/chat/db.js'
import {
  MODEL,
  applyCompression,
  removeTrashEntry,
  restoreTrashEntry,
  selectSession,
  setBranchLabel,
  setBranchStyle,
  useChatStore,
} from '../../services/chat/store.js'
import {
  collectCompressRounds,
  generateSummary,
  priorSummaryOf,
  useCompressSettings,
} from '../../services/chat/compression.js'
import { useDrafts } from '../../services/chat/drafts.js'
import { useSettings } from '../../services/settings.js'
import { retrieveMemories, useMcpSettings } from '../../services/chat/mcp.js'
import { createLatestReminder } from '../../services/chat/latestReminder.js'
import { toRequestMessages } from '../../services/chat/reply.js'
import { OFFICIAL_SYSTEM_PROMPT, readSystemPrompt } from '../../services/chat/systemPrompt.js'
import { costOf } from '../messages/UsageInfo.js'
import {
  messageTextOf,
  useExtras,
  useFavorites,
  type FavoriteItem,
} from '../../services/chat/extras.js'
import type { Message, Session, UserMessage } from '../../services/chat/types.js'
import { Modal } from '../base/Modal.js'
import styles from './SessionExtras.module.css'

const TREE_COLOR_PALETTE = [
  '#DDEFE3',
  '#DCEBFA',
  '#E9DFF5',
  '#FBE0E1',
  '#F5E6D3',
  '#D9F0EE',
  '#E6EFD8',
  '#E2E2EE',
  '#FFF1B8',
  '#FFE1C6',
  '#FFE0E8',
  '#DDEBFF',
  '#ECE0FA',
]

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

/** 弹层面板右侧可拖动的滚动条：长列表/长内容可以一下拖到底。 */
const DialogScrollRail = () => {
  const railRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const rail = railRef.current
    const thumb = thumbRef.current
    const dialog = rail?.parentElement
    if (!rail || !thumb || !dialog) {
      return
    }
    const body = dialog.querySelector<HTMLElement>('.' + CSS.escape(styles.dialogBody))
    if (!body) {
      return
    }
    const update = () => {
      const dialogRect = dialog.getBoundingClientRect()
      const bodyRect = body.getBoundingClientRect()
      const maxScroll = body.scrollHeight - body.clientHeight
      const trackHeight = Math.max(0, bodyRect.height - 12)
      if (maxScroll <= 2 || trackHeight <= 0) {
        rail.style.opacity = '0'
        rail.style.pointerEvents = 'none'
        return
      }
      rail.style.top = bodyRect.top - dialogRect.top + 6 + 'px'
      rail.style.height = trackHeight + 'px'
      rail.style.opacity = '1'
      rail.style.pointerEvents = 'auto'
      const ratio = body.clientHeight / body.scrollHeight
      const thumbHeight = Math.max(28, trackHeight * ratio)
      thumb.style.height = thumbHeight + 'px'
      thumb.style.top = (trackHeight - thumbHeight) * (body.scrollTop / maxScroll) + 'px'
    }
    update()
    body.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    const resizeObserver = new ResizeObserver(update)
    resizeObserver.observe(body)
    for (const child of Array.from(body.children)) {
      resizeObserver.observe(child)
    }
    const mutationObserver = new MutationObserver(update)
    mutationObserver.observe(body, { childList: true, subtree: true, characterData: true })
    return () => {
      body.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      resizeObserver.disconnect()
      mutationObserver.disconnect()
    }
  }, [])
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const rail = railRef.current
    const thumb = thumbRef.current
    const dialog = rail?.parentElement
    if (!rail || !thumb || !dialog) {
      return
    }
    const body = dialog.querySelector<HTMLElement>('.' + CSS.escape(styles.dialogBody))
    if (!body) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const railRect = rail.getBoundingClientRect()
    const trackHeight = railRect.height
    const thumbHeight = thumb.clientHeight || 28
    const usable = Math.max(trackHeight - thumbHeight, 1)
    const maxScroll = Math.max(body.scrollHeight - body.clientHeight, 0)
    const setFromClientY = (clientY: number) => {
      const top = Math.min(Math.max(clientY - railRect.top - thumbHeight / 2, 0), usable)
      body.scrollTop = (top / usable) * maxScroll
    }
    setFromClientY(event.clientY)
    try {
      rail.setPointerCapture(event.pointerId)
    } catch {
      /* ignore */
    }
    const onMove = (moveEvent: PointerEvent) => setFromClientY(moveEvent.clientY)
    const onUp = (upEvent: PointerEvent) => {
      try {
        rail.releasePointerCapture(upEvent.pointerId)
      } catch {
        /* ignore */
      }
      rail.removeEventListener('pointermove', onMove)
      rail.removeEventListener('pointerup', onUp)
      rail.removeEventListener('pointercancel', onUp)
    }
    rail.addEventListener('pointermove', onMove)
    rail.addEventListener('pointerup', onUp)
    rail.addEventListener('pointercancel', onUp)
  }
  return (
    <div
      ref={railRef}
      className={styles.dialogScrollRail}
      onPointerDown={onPointerDown}
      aria-hidden="true"
    >
      <div ref={thumbRef} className={styles.dialogScrollThumb} />
    </div>
  )
}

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
  if (panel === 'trash') {
    return <TrashOverlay />
  }
  if (panel === 'preview') {
    return <PreviewOverlay />
  }
  if (panel === 'compress') {
    return <CompressOverlay />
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
  summary?: boolean
  snippet: string
  at: number
  branchColor?: string
  /** 在当前路径上：用线框标出来。 */
  current?: boolean
}

const SEARCH_RESULT_LIMIT = 5000
const SEARCH_PAGE_SIZE = 40

const collectHits = (session: Session, keyword: string, hits: SearchHit[]) => {
  const structure = getBranchStructure(session)
  const currentPathIds = new Set(getVisibleMessages(session).map((message) => message.id))
  for (const message of session.messages) {
    const isSummary = message.role === 'assistant' && !!message.summary
    const text = messageTextOf(message) + (isSummary ? '\n前情提要 压缩' : '')
    const index = text.toLowerCase().indexOf(keyword)
    if (index >= 0) {
      const branchId = structure.nodeBranch.get(message.id)
      hits.push({
        sessionId: session.id,
        sessionTitle: session.title || '（无标题）',
        messageId: message.id,
        role: message.role,
        summary: isSummary,
        snippet: excerpt(text, index, keyword.length),
        at: message.createdAt,
        branchColor: branchId ? structure.byId.get(branchId)?.color : undefined,
        current: currentPathIds.has(message.id),
      })
    }
  }
}

const SearchOverlay = ({ scope }: { scope: 'session' | 'global' }) => {
  const activeSession = useActiveSession()
  const bodyRef = useRef<HTMLDivElement>(null)
  const resultScrollRef = useRef<'top' | 'bottom' | null>(null)
  const scrollLockRef = useRef(false)
  const scrollLockTimer = useRef<number | undefined>(undefined)
  const lastScrollTopRef = useRef(0)
  const touchYRef = useRef<number | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchHit[]>([])
  const [resultStart, setResultStart] = useState(0)
  const [searched, setSearched] = useState(false)
  const [busy, setBusy] = useState(false)
  const runSearch = async () => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) {
      setResults([])
      setResultStart(0)
      setSearched(false)
      return
    }
    setBusy(true)
    try {
      const hits: SearchHit[] = []
      if (scope === 'session') {
        if (activeSession) {
          collectHits(activeSession, keyword, hits)
        }
      } else {
        const summaries = await db.loadSessionSummaries()
        for (const summary of summaries) {
          const loaded = await db.loadSession(summary.id)
          if (loaded) {
            collectHits(loaded, keyword, hits)
          }
        }
      }
      hits.sort((a, b) => b.at - a.at)
      setResultStart(0)
      setResults(hits.slice(0, SEARCH_RESULT_LIMIT))
      setSearched(true)
      lastScrollTopRef.current = 0
      bodyRef.current?.scrollTo({ top: 0 })
    } finally {
      setBusy(false)
    }
  }
  const visibleResults = results.slice(resultStart, resultStart + SEARCH_PAGE_SIZE)
  const pageTo = (next: number, anchor: 'top' | 'bottom') => {
    if (next === resultStart) {
      return
    }
    scrollLockRef.current = true
    resultScrollRef.current = anchor
    setResultStart(next)
  }
  useEffect(() => {
    const body = bodyRef.current
    if (!body || !resultScrollRef.current) {
      return
    }
    body.scrollTop = resultScrollRef.current === 'top' ? 0 : body.scrollHeight
    lastScrollTopRef.current = body.scrollTop
    resultScrollRef.current = null
    if (scrollLockTimer.current !== undefined) {
      window.clearTimeout(scrollLockTimer.current)
    }
    scrollLockTimer.current = window.setTimeout(() => {
      scrollLockRef.current = false
    }, 120)
  }, [resultStart])
  useEffect(
    () => () => {
      if (scrollLockTimer.current !== undefined) {
        window.clearTimeout(scrollLockTimer.current)
      }
    },
    []
  )
  const onResultScroll = (event: UIEvent<HTMLDivElement>) => {
    const body = event.currentTarget
    const previousTop = lastScrollTopRef.current
    lastScrollTopRef.current = body.scrollTop
    if (scrollLockRef.current) {
      return
    }
    if (
      body.scrollTop > previousTop &&
      resultStart + SEARCH_PAGE_SIZE < results.length &&
      body.scrollHeight - body.scrollTop - body.clientHeight < 80
    ) {
      pageTo(Math.min(resultStart + SEARCH_PAGE_SIZE, results.length), 'top')
    }
  }
  const onResultWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (scrollLockRef.current || resultStart === 0) {
      return
    }
    const body = event.currentTarget
    if (body.scrollTop <= 0 && event.deltaY < 0) {
      pageTo(Math.max(0, resultStart - SEARCH_PAGE_SIZE), 'bottom')
    }
  }
  const onResultTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    touchYRef.current = event.touches[0]?.clientY ?? null
  }
  const onResultTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    if (scrollLockRef.current || resultStart === 0) {
      return
    }
    const startY = touchYRef.current
    const currentY = event.touches[0]?.clientY
    if (startY === null || currentY === undefined) {
      return
    }
    if (event.currentTarget.scrollTop <= 0 && currentY > startY + 8) {
      touchYRef.current = null
      pageTo(Math.max(0, resultStart - SEARCH_PAGE_SIZE), 'bottom')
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
        <div
          className={styles.dialogBody}
          ref={bodyRef}
          onScroll={onResultScroll}
          onWheel={onResultWheel}
          onTouchStart={onResultTouchStart}
          onTouchMove={onResultTouchMove}
          onTouchEnd={() => {
            touchYRef.current = null
          }}
        >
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
          {results.length > 0 ? (
            <div className={styles.muted} style={{ marginBottom: 6 }}>
              共 {results.length} 条
              {results.length >= SEARCH_RESULT_LIMIT ? '（最多保留 5000 条）' : ''} · 当前{' '}
              {resultStart + 1}–{Math.min(resultStart + SEARCH_PAGE_SIZE, results.length)}
              （每次 {SEARCH_PAGE_SIZE} 条；滑到底部换下一批，回顶/上滑回上一批）
            </div>
          ) : null}
          {visibleResults.map((hit) => (
            <button
              key={hit.sessionId + ':' + hit.messageId}
              type="button"
              className={styles.result}
              style={
                hit.branchColor || hit.current
                  ? {
                      ...(hit.branchColor ? { background: hit.branchColor } : {}),
                      ...(hit.current ? { outline: '2px solid #4d6bfe', outlineOffset: '-1px' } : {}),
                    }
                  : undefined
              }
              onClick={() => goTo(hit.sessionId, hit.messageId)}
            >
              <div className={styles.resultTitle}>
                {hit.sessionTitle} ·{' '}
                {hit.summary ? '前情提要' : hit.role === 'user' ? '我的提问' : 'AI 回答'}
                {hit.at > 0 ? ' · ' + formatTime(hit.at) : ''}
              </div>
              <div className={styles.resultSnippet}>{hit.snippet}</div>
            </button>
          ))}
        </div>
        <DialogScrollRail />
      </div>
    </div>
  )
}

const TreeOverlay = () => {
  const activeSession = useActiveSession()
  const dialogBodyRef = useRef<HTMLDivElement>(null)
  const [currentOnly, setCurrentOnly] = useState(false)
  const [mainConfirmOpen, setMainConfirmOpen] = useState(false)
  const [branchOpen, setBranchOpen] = useState(false)
  const [branchTargetId, setBranchTargetId] = useState<string | null>(null)
  const [draftBranchName, setDraftBranchName] = useState('')
  const [draftBranchColor, setDraftBranchColor] = useState('')
  const [branchListOpen, setBranchListOpen] = useState(true)
  useEffect(() => {
    setCurrentOnly(false)
    setMainConfirmOpen(false)
    setBranchOpen(false)
  }, [activeSession?.id])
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
  const mainPathSet = useMemo(
    () => (activeSession ? getMainPathIds(activeSession) : new Set<string>()),
    [activeSession]
  )
  const currentMessage = path.at(-1)
  const currentLeafId = currentMessage?.id
  const isOnMain = path.length > 0 && path.every((message) => mainPathSet.has(message.id))
  const branchStructure = useMemo(
    () => (activeSession ? getBranchStructure(activeSession) : null),
    [activeSession]
  )
  const currentBranchId = currentLeafId
    ? branchStructure?.nodeBranch.get(currentLeafId)
    : undefined
  const currentBranch = currentBranchId ? branchStructure?.byId.get(currentBranchId) : undefined
  const branchNameByRoot = useMemo(() => {
    const map = new Map<string, string>()
    for (const branch of branchStructure?.branches ?? []) {
      if (branch.name) {
        map.set(branch.id, branch.name)
      }
    }
    return map
  }, [branchStructure])
  const branchOrdinal = useMemo(() => {
    const map = new Map<string, number>()
    let index = 0
    for (const branch of branchStructure?.branches ?? []) {
      if (branch.isMain) {
        continue
      }
      index += 1
      map.set(branch.id, index)
    }
    return map
  }, [branchStructure])
  const nodeColors = useMemo(() => {
    const colors = new Map<string, string>()
    if (!activeSession || !branchStructure) {
      return colors
    }
    for (const message of activeSession.messages) {
      const branchId = branchStructure.nodeBranch.get(message.id)
      const color = branchId ? branchStructure.byId.get(branchId)?.color : undefined
      if (color) {
        colors.set(message.id, color)
      }
    }
    return colors
  }, [activeSession, branchStructure])
  const usageStats = useMemo(() => {
    let count = 0
    let input = 0
    let output = 0
    let cost = 0
    for (const message of activeSession?.messages ?? []) {
      if (message.role !== 'assistant' || !message.usage) {
        continue
      }
      count += 1
      input +=
        (message.usage.input_tokens ?? 0) +
        (message.usage.cache_creation_input_tokens ?? 0) +
        (message.usage.cache_read_input_tokens ?? 0)
      output += message.usage.output_tokens ?? 0
      cost += costOf(message.usage)
    }
    return { count, input, output, cost }
  }, [activeSession])
  const bigSession = (activeSession?.messages.length ?? 0) > 300
  const branchGroups = useMemo(() => {
    const groups: { parent: Message; children: Message[] }[] = []
    for (const message of activeSession?.messages ?? []) {
      const children = childrenMap.get(message.id) ?? []
      if (children.length > 1) {
        groups.push({ parent: message, children })
      }
    }
    return groups
  }, [activeSession, childrenMap])
  const displayedIds = useMemo(() => {
    const ids = new Set<string>()
    for (const root of roots) {
      ids.add(root.id)
    }
    for (const group of branchGroups) {
      ids.add(group.parent.id)
      for (const child of group.children) {
        ids.add(child.id)
      }
    }
    return ids
  }, [branchGroups, roots])
  const standaloneCurrent = bigSession && !!currentLeafId && !displayedIds.has(currentLeafId)
  const currentGroupIndex = useMemo(() => {
    if (!standaloneCurrent || !activeSession || !currentLeafId) {
      return -1
    }
    const byId = new Map(activeSession.messages.map((message) => [message.id, message]))
    let cursor = byId.get(currentLeafId)
    while (cursor) {
      const index = branchGroups.findIndex((group) => group.parent.id === cursor?.id)
      if (index >= 0) {
        return index
      }
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined
    }
    return -1
  }, [activeSession, branchGroups, currentLeafId, standaloneCurrent])
  const treeText = (message: Message) => {
    const text = messageTextOf(message).replace(/\s+/g, ' ').trim()
    return text.slice(0, bigSession ? 24 : 30) || '（图片/空）'
  }
  const roleLabel = (message: Message) =>
    message.role === 'user' ? '我' : message.role === 'assistant' && message.summary ? '摘要' : 'AI'
  const pin = (id: string) => (id === currentLeafId ? '📍 ' : '')
  const currentRow =
    standaloneCurrent && currentMessage ? (
      <button
        type="button"
        className={styles.tool}
        data-tree-message-id={currentMessage.id}
        style={{
          display: 'block',
          width: '100%',
          marginTop: 6,
          textAlign: 'left',
          background: nodeColors.get(currentMessage.id),
          outline: '2px solid #4d6bfe',
          outlineOffset: '-1px',
        }}
        onClick={() => {
          if (activeSession) {
            useExtras.getState().requestFocus(activeSession.id, currentMessage.id)
          }
        }}
      >
        📍 当前：{roleLabel(currentMessage)} · {treeText(currentMessage)}
      </button>
    ) : null
  const scrollToCurrent = () => {
    const body = dialogBodyRef.current
    if (!body || !currentLeafId) {
      return
    }
    const target = body.querySelector<HTMLElement>(
      `[data-tree-message-id="${CSS.escape(currentLeafId)}"]`
    )
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  const compressedFromIds = useMemo(() => {
    const ids = new Set<string>()
    for (const message of activeSession?.messages ?? []) {
      if (message.role === 'assistant' && message.compressedFrom) {
        ids.add(message.compressedFrom)
      }
    }
    return ids
  }, [activeSession])
  const hasSummaryRoot = roots.some((root) => root.role === 'assistant' && root.summary)
  const confirmSetMain = () => {
    if (!activeSession || !currentLeafId) {
      return
    }
    setBranchStyle(activeSession.id, {
      mainLeafId: currentLeafId,
      mainColor: activeSession.mainColor ?? DEFAULT_MAIN_COLOR,
      sideColor: activeSession.sideColor ?? DEFAULT_SIDE_COLOR,
    })
    setMainConfirmOpen(false)
  }
  const openBranchDialog = (branch: BranchInfo) => {
    setBranchTargetId(branch.id)
    setDraftBranchName(branch.ownName ?? '')
    setDraftBranchColor(branch.ownColor ?? '')
    setBranchOpen(true)
  }
  const saveBranchLabel = () => {
    if (!activeSession || !branchTargetId) {
      return
    }
    const name = draftBranchName.trim()
    const color = draftBranchColor.trim()
    if (
      setBranchLabel(activeSession.id, branchTargetId, {
        name: name || undefined,
        color: color || undefined,
      })
    ) {
      setBranchOpen(false)
    }
  }
  const jumpToBranch = (branch: BranchInfo) => {
    if (!activeSession) {
      return
    }
    const target = branch.isMain ? resolveMainLeafId(activeSession) : branch.id
    if (target) {
      useExtras.getState().requestFocus(activeSession.id, target)
    }
  }
  const branchTarget = branchTargetId ? branchStructure?.byId.get(branchTargetId) : undefined
  return (
    <>
    <div className={styles.overlay} onClick={closePanel}>
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHead}>
          <div className={styles.dialogTitle}>
            {bigSession
              ? `分支树（对话较大，只列分支点：${branchGroups.length} 个分支点 / ${activeSession?.messages.length ?? 0} 条消息）`
              : `分支树（${activeSession ? activeSession.messages.length : 0} 条消息；高亮为当前分支，点任意消息可切过去）`}
          </div>
          <button
            type="button"
            className={styles.tool}
            onClick={() => setCurrentOnly((value) => !value)}
          >
            {currentOnly ? '显示全部分支' : '仅看当前分支'}
          </button>
          <button type="button" className={styles.close} onClick={closePanel}>
            ✕
          </button>
        </div>
        <div className={styles.dialogBody} ref={dialogBodyRef}>
          {activeSession && usageStats.count > 0 ? (
            <div className={styles.muted} style={{ marginBottom: 8 }}>
              本会话合计（含所有分支）：{usageStats.count} 条回答 · 输入{' '}
              {usageStats.input.toLocaleString()} tokens · 输出 {usageStats.output.toLocaleString()} tokens
              · 估算 ¥{usageStats.cost.toFixed(2)}
            </div>
          ) : null}
          {activeSession && currentMessage ? (
            <button
              type="button"
              className={styles.currentLocation}
              onClick={scrollToCurrent}
            >
              📍 当前：{roleLabel(currentMessage)} · {treeText(currentMessage)}
            </button>
          ) : null}
          {activeSession && branchStructure && branchStructure.branches.length > 0 ? (
            <div className={styles.branchList}>
              <button
                type="button"
                className={styles.branchListHead}
                onClick={() => setBranchListOpen((value) => !value)}
              >
                {branchListOpen ? '▾' : '▸'} 分支清单（{branchStructure.branches.length} 条）·
                点名字跳过去，✎ 起名/选色
              </button>
              {branchListOpen ? (
                <div className={styles.branchRows}>
                  {branchStructure.branches.map((branch) => (
                    <div
                      key={branch.id}
                      className={styles.branchRow}
                      style={{ paddingLeft: Math.min(branch.depth, 6) * 12 }}
                    >
                      <span
                        className={clsx(styles.branchDot, !branch.color && styles.branchDotEmpty)}
                        style={branch.color ? { background: branch.color } : undefined}
                      />
                      <button
                        type="button"
                        className={styles.branchName}
                        onClick={() => jumpToBranch(branch)}
                      >
                        {branch.name ??
                          (branch.isMain
                            ? '主支'
                            : `未命名支 ${branchOrdinal.get(branch.id) ?? ''}`)}
                      </button>
                      {branch.isMain && branch.name ? (
                        <span className={styles.badge}>主支</span>
                      ) : null}
                      <button
                        type="button"
                        className={styles.tool}
                        onClick={() => openBranchDialog(branch)}
                      >
                        ✎
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {!activeSession ? (
            <div className={styles.muted}>先打开一个会话。</div>
          ) : currentOnly ? (
            path.length === 0 ? (
              <div className={styles.muted}>暂无消息</div>
            ) : (
              <>
                <div className={styles.muted} style={{ marginBottom: 8 }}>
                  仅看当前分支：{path.length} 条消息；点任意一条跳到它。
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {path.map((message, index) => (
                    <button
                      key={message.id}
                      type="button"
                      className={styles.tool}
                      data-tree-message-id={message.id}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        background: nodeColors.get(message.id),
                        ...(message.id === currentLeafId
                          ? { outline: '2px solid #4d6bfe', outlineOffset: '-1px' }
                          : {}),
                      }}
                      onClick={() => {
                        if (activeSession) {
                          useExtras.getState().requestFocus(activeSession.id, message.id)
                        }
                      }}
                    >
                      {index + 1}. {message.id === currentLeafId ? '📍 ' : ''}
                      {branchNameByRoot.get(message.id) ? (
                        <span className={styles.branchTag}>{branchNameByRoot.get(message.id)}</span>
                      ) : null}
                      {roleLabel(message)} · {treeText(message)}
                    </button>
                  ))}
                </div>
              </>
            )
          ) : roots.length === 0 ? (
            <div className={styles.muted}>暂无消息</div>
          ) : bigSession ? (
            <>
              <div className={styles.muted} style={{ marginBottom: 8 }}>
                对话较大，只列出有多个版本的分支点（完整消息请用搜索/收藏定位）。点父节点或下面任一版本可切过去。
              </div>
              {roots.length > 1 ? (
                <div style={{ borderTop: '1px solid #eee', padding: '6px 0' }}>
                  <div className={styles.muted} style={{ marginBottom: 4 }}>
                    会话开头（根分支）：压缩前 / 前情提要（当前）
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {roots.map((root) => (
                      <button
                        key={root.id}
                        type="button"
                        className={styles.tool}
                        data-tree-message-id={root.id}
                        style={{
                          ...(nodeColors.get(root.id)
                            ? { background: nodeColors.get(root.id) }
                            : {}),
                          ...(pathSet.has(root.id)
                            ? { outline: '2px solid #4d6bfe', outlineOffset: '-1px' }
                            : {}),
                        }}
                        onClick={() =>
                          useExtras.getState().requestFocus(activeSession.id, root.id)
                        }
                      >
                        {pin(root.id)}
                        {branchNameByRoot.get(root.id) ? (
                          <span className={styles.branchTag}>{branchNameByRoot.get(root.id)}</span>
                        ) : null}
                        {root.role === 'assistant' && root.summary
                          ? '前情提要'
                          : compressedFromIds.has(root.id) || hasSummaryRoot
                            ? '压缩前'
                            : roleLabel(root)}{' '}
                        · {treeText(root)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {currentRow && currentGroupIndex < 0 ? currentRow : null}
              {branchGroups.length === 0 ? (
                <div className={styles.muted}>这条对话只有一条线，没有分支点。</div>
              ) : (
                branchGroups.map((group, index) => (
                  <div
                    key={group.parent.id}
                    style={{ borderTop: '1px solid #eee', padding: '6px 0' }}
                  >
                    <button
                      type="button"
                      className={styles.tool}
                      data-tree-message-id={group.parent.id}
                      style={{
                        ...(nodeColors.get(group.parent.id)
                          ? { background: nodeColors.get(group.parent.id) }
                          : {}),
                        ...(pathSet.has(group.parent.id)
                          ? { outline: '2px solid #4d6bfe', outlineOffset: '-1px' }
                          : {}),
                      }}
                      onClick={() =>
                        useExtras.getState().requestFocus(activeSession.id, group.parent.id)
                      }
                    >
                      {pin(group.parent.id)}
                      {branchNameByRoot.get(group.parent.id) ? (
                        <span className={styles.branchTag}>
                          {branchNameByRoot.get(group.parent.id)}
                        </span>
                      ) : null}
                      分支点：{roleLabel(group.parent)} · {treeText(group.parent)}
                    </button>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                      {group.children.map((child) => (
                        <button
                          key={child.id}
                          type="button"
                          className={styles.tool}
                          data-tree-message-id={child.id}
                          style={{
                            ...(nodeColors.get(child.id)
                              ? { background: nodeColors.get(child.id) }
                              : {}),
                            ...(pathSet.has(child.id)
                              ? { outline: '2px solid #4d6bfe', outlineOffset: '-1px' }
                              : {}),
                          }}
                          onClick={() =>
                            useExtras.getState().requestFocus(activeSession.id, child.id)
                          }
                        >
                          {pin(child.id)}
                          {branchNameByRoot.get(child.id) ? (
                            <span className={styles.branchTag}>
                              {branchNameByRoot.get(child.id)}
                            </span>
                          ) : null}
                          {roleLabel(child)} · {treeText(child)}
                        </button>
                      ))}
                    </div>
                    {currentRow && currentGroupIndex === index ? currentRow : null}
                  </div>
                ))
              )}
            </>
          ) : (
            roots.map((root) => (
              <TreeNode
                key={root.id}
                sessionId={activeSession.id}
                message={root}
                depth={0}
                childrenMap={childrenMap}
                pathSet={pathSet}
                nodeColors={nodeColors}
                branchNames={branchNameByRoot}
                pinnedId={currentLeafId}
              />
            ))
          )}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            borderTop: '1px solid #eee',
          }}
        >
          <button
            type="button"
            className={styles.tool}
            onClick={() => useExtras.getState().openPanel('trash')}
          >
            回收站（{activeSession?.trash?.length ?? 0}）
          </button>
          <button
            type="button"
            className={styles.tool}
            onClick={() => useExtras.getState().openPanel('preview')}
          >
            这轮我看到了什么
          </button>
          <button
            type="button"
            className={styles.tool}
            onClick={() => useExtras.getState().openPanel('compress')}
          >
            压缩上下文
          </button>
          {activeSession && currentBranch ? (
            <button
              type="button"
              className={styles.tool}
              onClick={() => openBranchDialog(currentBranch)}
            >
              命名本支
            </button>
          ) : null}
          {activeSession && currentLeafId && !isOnMain ? (
            <button
              type="button"
              className={styles.tool}
              onClick={() => setMainConfirmOpen(true)}
            >
              设本支为主支
            </button>
          ) : null}
          <span className={styles.muted}>回收站可恢复；预览下次发送内容；压缩把旧轮次压成摘要（旧内容保留在分支树）</span>
        </div>
        <DialogScrollRail />
      </div>
    </div>
    {mainConfirmOpen ? (
      <Modal
        title="设本支为主支"
        onClose={() => setMainConfirmOpen(false)}
        footer={
          <>
            <button
              type="button"
              className={styles.tool}
              onClick={() => setMainConfirmOpen(false)}
            >
              取消
            </button>
            <button type="button" className={styles.tool} onClick={confirmSetMain}>
              确定
            </button>
          </>
        }
      >
        <div className={styles.colorDialog}>
          <div style={{ lineHeight: 1.7, fontSize: 13 }}>
            把当前这条支设为固定的主支参考线。分支的层级、颜色继承和“主支”标记会跟着重新算；
            旧分支不会删除，还能切回去。
          </div>
          <div className={styles.muted} style={{ marginTop: 10, lineHeight: 1.6 }}>
            切换主支后，分支会按新的主支重新分段，原来设过的名字/颜色可能要再对一下。
          </div>
        </div>
      </Modal>
    ) : null}
    {branchOpen ? (
      <Modal
        title="给这条支起名 / 选色"
        onClose={() => setBranchOpen(false)}
        footer={
          <>
            <button type="button" className={styles.tool} onClick={() => setBranchOpen(false)}>
              取消
            </button>
            <button type="button" className={styles.tool} onClick={saveBranchLabel}>
              保存
            </button>
          </>
        }
      >
        <div className={styles.colorDialog}>
          <div className={styles.colorLabel}>分支名字</div>
          <input
            className={styles.branchInput}
            value={draftBranchName}
            maxLength={24}
            placeholder={branchTarget?.isMain ? '例如：主线' : '例如：if 线 A / 替身线'}
            onChange={(event) => setDraftBranchName(event.target.value)}
          />
          <div className={styles.muted} style={{ marginTop: 6, lineHeight: 1.6 }}>
            名字留空 = 沿用父支名字（没有就显示“未命名支”）。
          </div>
          <div className={styles.colorLabel} style={{ marginTop: 14 }}>
            这条支的颜色
          </div>
          <button
            type="button"
            className={clsx(styles.tool, !draftBranchColor && styles.branchDefaultActive)}
            onClick={() => setDraftBranchColor('')}
          >
            {branchTarget?.isMain ? '默认（浅绿）' : '不设色（沿用父支）'}
          </button>
          <div className={styles.colorRow} style={{ marginTop: 8 }}>
            {TREE_COLOR_PALETTE.map((color) => (
              <button
                key={`branch-${color}`}
                type="button"
                className={clsx(
                  styles.swatch,
                  draftBranchColor === color && styles.swatchActive
                )}
                style={{ background: color }}
                aria-label={`分支颜色 ${color}`}
                onClick={() => setDraftBranchColor(color)}
              />
            ))}
          </div>
          <div className={styles.muted} style={{ marginTop: 10, lineHeight: 1.6 }}>
            颜色从这条支的岔口往下传；细支还可以再另设颜色。主支的颜色不传给旁支。
          </div>
        </div>
      </Modal>
    ) : null}
    </>
  )
}

const TreeNode = ({
  sessionId,
  message,
  depth,
  childrenMap,
  pathSet,
  nodeColors,
  branchNames,
  pinnedId,
}: {
  sessionId: string
  message: Message
  depth: number
  childrenMap: Map<string | null, Message[]>
  pathSet: Set<string>
  nodeColors: Map<string, string>
  branchNames: Map<string, string>
  pinnedId?: string
}) => {
  const children = childrenMap.get(message.id) ?? []
  const [open, setOpen] = useState(() => pathSet.has(message.id))
  const isPath = pathSet.has(message.id)
  const text = messageTextOf(message).replace(/\s+/g, ' ').trim().slice(0, 30)
  return (
    <div>
      <div
        className={clsx(styles.node, isPath && styles.nodeActive)}
        style={{
          paddingLeft: Math.min(depth, 6) * 12,
          background: nodeColors.get(message.id),
        }}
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
          data-tree-message-id={message.id}
          onClick={() => useExtras.getState().requestFocus(sessionId, message.id)}
        >
          <span className={clsx(styles.role, message.role === 'assistant' && styles.roleAi)}>
            {message.role === 'user' ? '我' : message.role === 'assistant' && message.summary ? '摘要' : 'AI'}
          </span>
          {branchNames.get(message.id) ? (
            <span className={styles.branchTag}>{branchNames.get(message.id)}</span>
          ) : null}
          <span className={styles.nodeText}>
            {message.id === pinnedId ? '📍 ' : ''}
            {text || '（图片/空）'}
          </span>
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
              nodeColors={nodeColors}
              branchNames={branchNames}
              pinnedId={pinnedId}
            />
          ))
        : null}
    </div>
  )
}

/** 回收站（当前会话）：删除的轮次内容保留在旁支里，可任选位置恢复，或从回收站移走。 */
const TrashOverlay = () => {
  const activeSession = useActiveSession()
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [anchorChoice, setAnchorChoice] = useState<string | null | undefined>(undefined)
  const path = useMemo(
    () => (activeSession ? getVisibleMessages(activeSession) : []),
    [activeSession]
  )
  const entries = useMemo(
    () => [...(activeSession?.trash ?? [])].reverse(),
    [activeSession]
  )
  const entry = restoringId ? entries.find((item) => item.id === restoringId) : undefined
  const entryUser =
    entry && activeSession
      ? activeSession.messages.find((message) => message.id === entry.userId)
      : undefined
  const anchorMissing =
    entry &&
    entry.anchorId !== null &&
    !path.some((message) => message.id === entry.anchorId)
  const originalAnchor =
    anchorMissing && entry && activeSession
      ? activeSession.messages.find((message) => message.id === entry.anchorId)
      : undefined
  const startRestore = (restoring: string) => {
    const target = entries.find((item) => item.id === restoring)
    if (!target) {
      return
    }
    setRestoringId(restoring)
    if (target.anchorId === null) {
      setAnchorChoice(null)
    } else {
      setAnchorChoice(
        path.some((message) => message.id === target.anchorId) ? target.anchorId : undefined
      )
    }
  }
  const closeRestore = () => {
    setRestoringId(null)
    setAnchorChoice(undefined)
  }
  const confirmRestore = () => {
    if (!entry || anchorChoice === undefined || !activeSession) {
      return
    }
    if (restoreTrashEntry(activeSession.id, entry.id, anchorChoice)) {
      closeRestore()
    }
  }
  const pickLabel = (message: Message) =>
    (message.role === 'user' ? '我：' : 'AI：') +
    (messageTextOf(message).replace(/\s+/g, ' ').trim().slice(0, 80) || '（图片/空）')
  const targetButton = (value: string | null, label: string, isOriginal: boolean) => (
    <button
      key={value ?? 'start'}
      type="button"
      className={styles.result}
      style={anchorChoice === value ? { background: '#eef2ff' } : undefined}
      onClick={() => setAnchorChoice(value)}
    >
      {isOriginal ? '📍 ' : ''}
      {label}
    </button>
  )
  return (
    <div className={styles.overlay} onClick={closePanel}>
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHead}>
          <div className={styles.dialogTitle}>
            {entry ? '恢复到哪？' : `回收站（${entries.length}）`}
          </div>
          <button type="button" className={styles.close} onClick={closePanel}>
            ✕
          </button>
        </div>
        <div className={styles.dialogBody}>
          {!activeSession ? (
            <div className={styles.muted}>先打开一个会话。</div>
          ) : entry ? (
            <>
              <div className={styles.muted} style={{ marginBottom: 8 }}>
                把「
                {entryUser
                  ? messageTextOf(entryUser).replace(/\s+/g, ' ').slice(0, 50) || '（图片/空）'
                  : '（图片/空）'}
                」这一轮插到哪条后面？原来在它后面的内容会往后排。
              </div>
              {anchorMissing ? (
                <div className={styles.muted} style={{ marginBottom: 8 }}>
                  原位在
                  {originalAnchor
                    ? '「' +
                      (messageTextOf(originalAnchor).replace(/\s+/g, ' ').slice(0, 40) ||
                        '（图片/空）') +
                      '」'
                    : '原来那条消息'}
                  后面，但那条不在当前分支；可以先从分支树切到那条分支再回来，或直接在下面选个位置。
                </div>
              ) : null}
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {targetButton(null, '开头（最前面）', entry.anchorId === null)}
                {path.map((message, index) =>
                  targetButton(
                    message.id,
                    `${index + 1}. ${pickLabel(message)}`,
                    entry.anchorId === message.id
                  )
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
                <button type="button" className={styles.tool} onClick={closeRestore}>
                  返回
                </button>
                <button
                  type="button"
                  className={styles.searchBtn}
                  disabled={anchorChoice === undefined}
                  onClick={confirmRestore}
                >
                  恢复到这里
                </button>
                {anchorChoice === undefined ? (
                  <span className={styles.muted}>先选一个位置</span>
                ) : null}
              </div>
            </>
          ) : entries.length === 0 ? (
            <div className={styles.muted}>回收站是空的。删除一轮后会出现在这里。</div>
          ) : (
            <>
              <div className={styles.muted} style={{ marginBottom: 8 }}>
                删除的轮次内容还在旁支里，没真删。点「恢复」可以选位置插回去；点「永久删除」只是从回收站移走、之后不能再恢复。
              </div>
              {entries.map((item) => {
                const userMessage = activeSession.messages.find(
                  (message) => message.id === item.userId
                )
                const aiMessage = item.assistantId
                  ? activeSession.messages.find((message) => message.id === item.assistantId)
                  : undefined
                return (
                  <div
                    key={item.id}
                    style={{
                      borderTop: '1px solid #eee',
                      padding: '8px 0',
                      fontSize: 12,
                      lineHeight: 1.6,
                    }}
                  >
                    <div className={styles.muted}>删除于 {formatTime(item.deletedAt)}</div>
                    <div>
                      <b>我：</b>
                      {userMessage
                        ? messageTextOf(userMessage).replace(/\s+/g, ' ').slice(0, 80) ||
                          '（图片/空）'
                        : '（内容已不在）'}
                    </div>
                    <div>
                      <b>AI：</b>
                      {aiMessage
                        ? messageTextOf(aiMessage).replace(/\s+/g, ' ').slice(0, 80) ||
                          '（无文字内容）'
                        : '（无回答）'}
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                      <button
                        type="button"
                        className={styles.tool}
                        onClick={() => startRestore(item.id)}
                      >
                        恢复
                      </button>
                      <button
                        type="button"
                        className={styles.tool}
                        onClick={() => {
                          if (
                            window.confirm(
                              '从回收站移走这一条？之后不能再从回收站恢复（内容仍保留在旁支里）。'
                            )
                          ) {
                            removeTrashEntry(activeSession.id, item.id)
                          }
                        }}
                      >
                        永久删除
                      </button>
                    </div>
                  </div>
                )
              })}
            </>
          )}
        </div>
        <DialogScrollRail />
      </div>
    </div>
  )
}

const previewContentText = (content: unknown): string => {
  if (typeof content === 'string') {
    return content
  }
  if (!Array.isArray(content)) {
    return ''
  }
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') {
        return ''
      }
      const b = block as Record<string, unknown>
      if (b.type === 'text') {
        return String(b.text ?? '')
      }
      if (b.type === 'thinking') {
        return '（思考，只有停止后继续时才会带当前轮）' + String(b.thinking ?? '')
      }
      if (b.type === 'image') {
        return '（图片附件）'
      }
      if (b.type === 'document') {
        return '（文档附件）'
      }
      if (b.type === 'server_tool_use') {
        return '（服务端工具调用：' + String(b.name ?? '') + '）'
      }
      return '（' + String(b.type) + '）'
    })
    .filter(Boolean)
    .join('\n')
}

/** 「这轮我看到了什么」：用和真正发送相同的转换规则，预览下一次提问会带上的上下文。 */
const PreviewOverlay = () => {
  const activeSession = useActiveSession()
  const draft = useDrafts((state) =>
    activeSession ? state.drafts.get(activeSession.id) : undefined
  )
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const thinking = useSettings((state) => state.thinking)
  const search = useSettings((state) => state.search)
  const systemPrompt = readSystemPrompt()
  const reminder = createLatestReminder({ locale, location })
  const draftText = draft?.text ?? ''
  const attachmentCount = draft?.attachments.length ?? 0
  const mcpEnabled = useMcpSettings((state) => state.enabled)
  const mcpUrl = useMcpSettings((state) => state.url)
  const mcpAutoRetrieve = useMcpSettings((state) => state.autoRetrieve)
  const [memoryText, setMemoryText] = useState('')
  const [memoryLoading, setMemoryLoading] = useState(false)
  useEffect(() => {
    let cancelled = false
    if (!mcpEnabled || !mcpUrl.trim() || !mcpAutoRetrieve) {
      setMemoryText('')
      setMemoryLoading(false)
      return
    }
    setMemoryLoading(true)
    setMemoryText('')
    void retrieveMemories(draftText).then((text) => {
      if (!cancelled) {
        setMemoryText(text)
        setMemoryLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [mcpEnabled, mcpUrl, mcpAutoRetrieve, draftText])
  const path = useMemo(
    () => (activeSession ? getVisibleMessages(activeSession) : []),
    [activeSession]
  )
  let summaryText = ''
  for (const message of path) {
    if (message.role === 'assistant' && message.summary) {
      summaryText = message.blocks
        .map((block) => (block.type === 'text' ? block.text : ''))
        .filter(Boolean)
        .join('\n')
    }
  }
  const systemParts = [systemPrompt]
  if (summaryText) {
    systemParts.push('【此前对话的摘要（上下文已压缩，供继续对话参考）】\n' + summaryText)
  }
  if (memoryText) {
    systemParts.push(
      '【记忆库检索结果（Ombre，可能不完整；若与本轮对话冲突，以本轮对话为准）】\n' +
        memoryText
    )
  }
  const fullSystem = systemParts.join('\n\n')
  const preview = useMemo(() => {
    if (!activeSession) {
      return []
    }
    const question: UserMessage = {
      id: '__preview__',
      role: 'user',
      content:
        (draftText || '（你下一条提问——发送时才会确定）') +
        (attachmentCount > 0 ? `\n（草稿里有 ${attachmentCount} 个附件，发送前才补传）` : ''),
      files: [],
      createdAt: 0,
    }
    return toRequestMessages(path, question, undefined, false, reminder)
  }, [activeSession, path, draftText, attachmentCount, reminder])
  return (
    <div className={styles.overlay} onClick={closePanel}>
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHead}>
          <div className={styles.dialogTitle}>这轮我看到了什么（下次发送的上下文预览）</div>
          <button type="button" className={styles.close} onClick={closePanel}>
            ✕
          </button>
        </div>
        <div className={styles.dialogBody}>
          {!activeSession ? (
            <div className={styles.muted}>先打开一个会话。</div>
          ) : (
            <>
              <div className={styles.muted} style={{ marginBottom: 8 }}>
                {MODEL} · 深度思考{thinking ? '开' : '关'} · 智能搜索{search ? '开' : '关'} · 共{' '}
                {preview.length} 条消息 · 只是预览，不会发送
              </div>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  fontSize: 12,
                  lineHeight: 1.7,
                }}
              >
                <div>
                  <b>
                    系统提示词（{systemPrompt === OFFICIAL_SYSTEM_PROMPT ? '官方原句' : '已自定义'}
                    {summaryText ? ' + 前情提要' : ''}
                    {memoryLoading ? ' + 正在检索记忆…' : memoryText ? ' + 记忆检索' : ''}）
                  </b>
                  <div
                    style={{
                      whiteSpace: 'pre-wrap',
                      background: '#f6f7fb',
                      borderRadius: 8,
                      padding: '6px 8px',
                      marginTop: 2,
                    }}
                  >
                    {fullSystem}
                  </div>
                </div>
                {preview.map((message, index) => {
                  const role = message.role
                  const label =
                    role === 'latest_reminder'
                      ? 'latest_reminder（时间/位置/平台快照，系统注入）'
                      : role === 'user'
                        ? index === preview.length - 1
                          ? '我（下一条提问）'
                          : '我'
                        : 'AI'
                  return (
                    <div key={index}>
                      <b>{label}</b>
                      <div
                        style={{
                          whiteSpace: 'pre-wrap',
                          background: role === 'assistant' ? '#f2f5ff' : '#f6f7fb',
                          borderRadius: 8,
                          padding: '6px 8px',
                          marginTop: 2,
                        }}
                      >
                        {previewContentText(message.content)}
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className={styles.muted} style={{ marginTop: 10 }}>
                说明：历史轮次的思考不回传（只有停止后「继续」时才带当前轮思考）；被拒绝/失败/空回答的轮次不进上下文；附件在发送前才补传；以上与真正发送用同一套转换规则。
              </div>
            </>
          )}
        </div>
        <DialogScrollRail />
      </div>
    </div>
  )
}

/** 手动压缩上下文：勾选要原样保留的轮次，其余交给模型压成「前情提要」。 */
const CompressOverlay = () => {
  const activeSession = useActiveSession()
  const path = useMemo(
    () => (activeSession ? getVisibleMessages(activeSession) : []),
    [activeSession]
  )
  const rounds = useMemo(() => collectCompressRounds(path), [path])
  const keepSetting = useCompressSettings((state) => state.keep)
  const [selected, setSelected] = useState<Set<string>>(() => {
    const initial = collectCompressRounds(activeSession ? getVisibleMessages(activeSession) : [])
    return new Set(
      keepSetting !== null
        ? initial.slice(-keepSetting).map((round) => round.userId)
        : initial.map((round) => round.userId)
    )
  })
  const [phase, setPhase] = useState<'pick' | 'summary'>('pick')
  const [summaryText, setSummaryText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toSummarize = rounds.filter((round) => !selected.has(round.userId))
  const priorText = priorSummaryOf(path)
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
  const generate = async () => {
    if (toSummarize.length === 0) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const text = await generateSummary(
        toSummarize.map((round) => ({ question: round.question, answer: round.answer })),
        priorText
      )
      setSummaryText(text)
      setPhase('summary')
    } catch (err) {
      setError(err instanceof Error ? err.message : '摘要生成失败')
    } finally {
      setBusy(false)
    }
  }
  const confirm = () => {
    if (!activeSession || !summaryText.trim()) {
      return
    }
    if (applyCompression(activeSession.id, summaryText.trim(), [...selected])) {
      closePanel()
    } else {
      setError('压缩失败（可能正在生成回复或正在导入）')
    }
  }
  return (
    <div className={styles.overlay} onClick={closePanel}>
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHead}>
          <div className={styles.dialogTitle}>压缩上下文（旧内容全部保留在分支树里）</div>
          <button type="button" className={styles.close} onClick={closePanel}>
            ✕
          </button>
        </div>
        <div className={styles.dialogBody}>
          {!activeSession ? (
            <div className={styles.muted}>先打开一个会话。</div>
          ) : phase === 'pick' ? (
            <>
              <div className={styles.muted} style={{ marginBottom: 8, lineHeight: 1.7 }}>
                勾选要<strong>原样保留</strong>的轮次；没勾的会交给模型压成摘要。旧消息一条都不会删，会在分支树里多出一条「压缩前」的分支可随时切回。
                {priorText ? ' 已有前情提要，会把旧提要一起带入新摘要。' : ''}
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 8,
                  fontSize: 12,
                }}
              >
                <button
                  type="button"
                  className={styles.tool}
                  onClick={() => setSelected(new Set(rounds.map((round) => round.userId)))}
                >
                  全选
                </button>
                <button
                  type="button"
                  className={styles.tool}
                  onClick={() => setSelected(new Set())}
                >
                  全不选
                </button>
                <span className={styles.muted}>
                  共 {rounds.length} 轮 · 保留 {selected.size} · 待摘要 {toSummarize.length}
                </span>
              </div>
              {rounds.length === 0 ? (
                <div className={styles.muted}>当前分支没有可压缩的完整问答轮次。</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {rounds.map((round, index) => (
                    <label
                      key={round.userId}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 8,
                        fontSize: 12,
                        lineHeight: 1.6,
                        padding: '5px 4px',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(round.userId)}
                        onChange={() => toggle(round.userId)}
                        style={{ marginTop: 3 }}
                      />
                      <span>
                        <b>{index + 1}.</b> 我：{round.question.replace(/\s+/g, ' ').slice(0, 60) || '（图片/空）'}
                        <br />
                        AI：{round.answer.replace(/\s+/g, ' ').slice(0, 60) || '（无文字内容）'}
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {error ? (
                <div style={{ color: '#c0392b', fontSize: 12, marginTop: 8 }}>{error}</div>
              ) : null}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
                <button type="button" className={styles.tool} onClick={closePanel}>
                  取消
                </button>
                <button
                  type="button"
                  className={styles.searchBtn}
                  disabled={toSummarize.length === 0 || busy}
                  onClick={() => void generate()}
                >
                  {busy ? '生成摘要中…' : `生成摘要（${toSummarize.length} 轮）`}
                </button>
                {toSummarize.length === 0 ? (
                  <span className={styles.muted}>至少留 1 轮不勾选，否则没东西可压</span>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <div className={styles.muted} style={{ marginBottom: 8 }}>
                摘要已生成，可以修改。确认后会建立新的「压缩分支」；原来那条分支还在分支树里。
              </div>
              <textarea
                value={summaryText}
                onChange={(event) => setSummaryText(event.target.value)}
                rows={12}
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
              {error ? (
                <div style={{ color: '#c0392b', fontSize: 12, marginTop: 8 }}>{error}</div>
              ) : null}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
                <button
                  type="button"
                  className={styles.tool}
                  onClick={() => setPhase('pick')}
                  disabled={busy}
                >
                  返回重选
                </button>
                <button
                  type="button"
                  className={styles.tool}
                  onClick={() => void generate()}
                  disabled={busy || toSummarize.length === 0}
                >
                  {busy ? '重新生成中…' : '重新生成'}
                </button>
                <button
                  type="button"
                  className={styles.searchBtn}
                  disabled={busy || !summaryText.trim()}
                  onClick={confirm}
                >
                  确认压缩
                </button>
              </div>
            </>
          )}
        </div>
        <DialogScrollRail />
      </div>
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
        <DialogScrollRail />
      </div>
    </div>
  )
}
