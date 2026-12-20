import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type TouchEvent,
  type UIEvent,
  type WheelEvent,
} from 'react'
import clsx from 'clsx'
import {
  getBranchStructure,
  getVisibleMessages,
  resolveMainLeafId,
  type BranchInfo,
  type BranchStructure,
} from '../../services/chat/branches.js'
import * as db from '../../services/chat/db.js'
import { foldBranchName, foldBranchNameToWidth } from '../../utils/branchName.js'
import {
  MODEL,
  applyCompression,
  removeTrashEntry,
  restoreTrashEntry,
  selectSession,
  setBranchLabel,
  setNameFollow,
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
import {
  retrieveMemories,
  useMcpSettings,
  type McpRetrieveResult,
} from '../../services/chat/mcp.js'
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

/** 大对话分支树一次渲染多少个分支点；避免 2000+ 分支点一次性挂进 DOM。 */
const TREE_BRANCH_WINDOW = 40

/** 分支底色用 CSS 变量注入，让夜间主题能统一把浅色底压暗，文字保持可读。 */
const branchTint = (color?: string): CSSProperties | undefined =>
  color ? ({ '--branch-bg': color } as CSSProperties) : undefined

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
  const terms = keyword.split(/\s+/).filter(Boolean)
  if (terms.length === 0) {
    return
  }
  const structure = getBranchStructure(session)
  const currentPath = getVisibleMessages(session)
  const currentPathIds = new Set(currentPath.map((message) => message.id))
  const currentLeafBranchId = structure.nodeBranch.get(currentPath.at(-1)?.id ?? '')
  const currentLeafBranch = currentLeafBranchId
    ? structure.byId.get(currentLeafBranchId)
    : undefined
  const currentColor =
    currentLeafBranch && !currentLeafBranch.isMain ? currentLeafBranch.color : undefined
  for (const message of session.messages) {
    const isSummary = message.role === 'assistant' && !!message.summary
    const text = messageTextOf(message) + (isSummary ? '\n前情提要 压缩' : '')
    const lower = text.toLowerCase()
    let matchIndex = -1
    let matchTerm = ''
    let matched = true
    for (const term of terms) {
      const index = lower.indexOf(term)
      if (index < 0) {
        matched = false
        break
      }
      if (matchIndex < 0 || index < matchIndex) {
        matchIndex = index
        matchTerm = term
      }
    }
    if (matched) {
      const branchId = structure.nodeBranch.get(message.id)
      const baseColor = branchId ? structure.byId.get(branchId)?.color : undefined
      const isCurrent = currentPathIds.has(message.id)
      hits.push({
        sessionId: session.id,
        sessionTitle: session.title || '（无标题）',
        messageId: message.id,
        role: message.role,
        summary: isSummary,
        snippet: excerpt(text, matchIndex, matchTerm.length),
        at: message.createdAt,
        branchColor: baseColor ?? (isCurrent ? currentColor : undefined),
        current: isCurrent,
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
              placeholder="输入关键词；空格分隔多个词会一起匹配"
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
              className={clsx(styles.result, hit.branchColor && styles.branchColored)}
              style={
                hit.branchColor || hit.current
                  ? {
                      ...(branchTint(hit.branchColor) ?? {}),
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

const BranchChip = ({
  branch,
  onName,
}: {
  branch: BranchInfo
  onName: (branch: BranchInfo) => void
}) => {
  const following = branch.followsName || branch.followsColor
  return (
    <button
      type="button"
      className={clsx(styles.branchChip, !branch.name && styles.branchChipEmpty)}
      title={
        branch.name
          ? `完整路径：${branch.name}${following ? '（跟随父支）' : ''}；点击修改`
          : '命名这条支'
      }
      aria-label="命名这条支"
      data-branch-chip-id={branch.id}
      onClick={() => onName(branch)}
    >
      <span className={styles.branchChipName}>
        {branch.name ? foldBranchName(branch.name, 14) : '✎'}
      </span>
      {following ? <span className={styles.branchFollowTag}>跟随</span> : null}
    </button>
  )
}

const TreeOverlay = () => {
  const activeSession = useActiveSession()
  const dialogBodyRef = useRef<HTMLDivElement>(null)
  const [currentOnly, setCurrentOnly] = useState(false)
  const [branchOpen, setBranchOpen] = useState(false)
  const [branchTargetId, setBranchTargetId] = useState<string | null>(null)
  const [draftBranchName, setDraftBranchName] = useState('')
  const [draftBranchColor, setDraftBranchColor] = useState('')
  const [usageOpen, setUsageOpen] = useState(false)
  const [branchMenuOpen, setBranchMenuOpen] = useState(false)
  const [branchWindow, setBranchWindow] = useState<{ start: number; end: number } | null>(null)
  const [locateRequest, setLocateRequest] = useState<{ id: string; nonce: number } | null>(null)
  const [locateOpenIds, setLocateOpenIds] = useState<Set<string> | null>(null)
  const [locateKey, setLocateKey] = useState(0)
  const locateHighlightTimer = useRef<number | undefined>(undefined)
  useEffect(() => {
    setCurrentOnly(false)
    setBranchOpen(false)
    setUsageOpen(false)
    setBranchMenuOpen(false)
    setBranchWindow(null)
    setLocateRequest(null)
    setLocateOpenIds(null)
    setLocateKey(0)
  }, [activeSession?.id])
  useEffect(
    () => () => {
      if (locateHighlightTimer.current !== undefined) {
        window.clearTimeout(locateHighlightTimer.current)
      }
    },
    []
  )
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
  const messagesById = useMemo(
    () => new Map((activeSession?.messages ?? []).map((message) => [message.id, message])),
    [activeSession]
  )
  const currentMessage = path.at(-1)
  const currentLeafId = currentMessage?.id
  const branchStructure = useMemo(
    () => (activeSession ? getBranchStructure(activeSession) : null),
    [activeSession]
  )
  const currentBranchId = currentLeafId
    ? branchStructure?.nodeBranch.get(currentLeafId)
    : undefined
  const currentBranch = currentBranchId ? branchStructure?.byId.get(currentBranchId) : undefined
  const currentBranchLabel = currentBranch
    ? currentBranch.name ?? (currentBranch.isMain ? '主支' : undefined)
    : undefined
  const currentNameRef = useRef<HTMLSpanElement>(null)
  const [currentNameFolded, setCurrentNameFolded] = useState<{
    name: string
    text: string
  } | null>(null)
  const shownCurrentName =
    currentNameFolded && currentNameFolded.name === currentBranchLabel
      ? currentNameFolded.text
      : currentBranchLabel
  useLayoutEffect(() => {
    const element = currentNameRef.current
    if (!currentBranchLabel || !element) {
      setCurrentNameFolded(null)
      return
    }
    const fit = () => {
      const width = element.clientWidth
      if (!width) {
        return
      }
      const style = getComputedStyle(element)
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      if (context) {
        context.font = style.font || `${style.fontSize} ${style.fontFamily}`
        const measure = (text: string) => context.measureText(text).width
        setCurrentNameFolded({
          name: currentBranchLabel,
          text: foldBranchNameToWidth(currentBranchLabel, width, measure),
        })
      } else {
        setCurrentNameFolded({
          name: currentBranchLabel,
          text: foldBranchName(currentBranchLabel, 18),
        })
      }
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    return () => observer.disconnect()
  }, [currentBranchLabel, activeSession?.id])
  const ownNamedBranches = useMemo(
    () => (branchStructure?.branches ?? []).filter((branch) => branch.ownName),
    [branchStructure]
  )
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
  const branchGroupIndexByParent = useMemo(
    () => new Map(branchGroups.map((group, index) => [group.parent.id, index] as const)),
    [branchGroups]
  )
  const currentGroupIndex = useMemo(() => {
    if (!currentLeafId) {
      return -1
    }
    let cursor = messagesById.get(currentLeafId)
    while (cursor) {
      const index = branchGroupIndexByParent.get(cursor.id)
      if (index !== undefined) {
        return index
      }
      cursor = cursor.parentId ? messagesById.get(cursor.parentId) : undefined
    }
    return -1
  }, [branchGroupIndexByParent, currentLeafId, messagesById])
  const branchChipGroupIndex = useMemo(() => {
    const map = new Map<string, number>()
    if (!branchStructure) {
      return map
    }
    branchGroups.forEach((group, index) => {
      // 非主支的支根一定是某个分支点的子节点；它的命名 chip 就渲染在那组里。
      // 主支/根分支的 chip 在“会话开头”那一行，不放进这里的映射。
      for (const child of group.children) {
        if (branchStructure.byId.has(child.id)) {
          map.set(child.id, index)
        }
      }
    })
    return map
  }, [branchGroups, branchStructure])
  const defaultBranchWindowStart = (() => {
    if (branchGroups.length === 0) {
      return 0
    }
    const maxStart = Math.max(0, branchGroups.length - TREE_BRANCH_WINDOW)
    const aroundCurrent = currentGroupIndex >= 0 ? Math.max(0, currentGroupIndex - 2) : 0
    return Math.min(aroundCurrent, maxStart)
  })()
  const branchWindowStart = branchWindow?.start ?? defaultBranchWindowStart
  const branchWindowEnd = Math.min(
    branchGroups.length,
    branchWindow?.end ?? branchWindowStart + TREE_BRANCH_WINDOW
  )
  const visibleBranchGroups = branchGroups.slice(branchWindowStart, branchWindowEnd)
  const loadMoreBranchGroups = () => {
    if (branchWindowEnd >= branchGroups.length) {
      return
    }
    setBranchWindow({
      start: branchWindowStart,
      end: Math.min(branchGroups.length, branchWindowEnd + TREE_BRANCH_WINDOW),
    })
  }
  const loadEarlierBranchGroups = () => {
    if (branchWindowStart <= 0) {
      return
    }
    setBranchWindow({
      start: Math.max(0, branchWindowStart - TREE_BRANCH_WINDOW),
      end: branchWindowEnd,
    })
  }
  const handleDialogBodyScroll = (event: UIEvent<HTMLDivElement>) => {
    if (!activeSession || currentOnly || !bigSession) {
      return
    }
    const element = event.currentTarget
    if (
      branchWindowEnd < branchGroups.length &&
      element.scrollTop + element.clientHeight >= element.scrollHeight - 160
    ) {
      loadMoreBranchGroups()
    }
  }
  const treeOpenIds = useMemo(() => {
    if (!locateOpenIds) {
      return pathSet
    }
    return new Set([...pathSet, ...locateOpenIds])
  }, [locateOpenIds, pathSet])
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
        className={clsx(styles.tool, nodeColors.get(currentMessage.id) && styles.branchColored)}
        data-tree-message-id={currentMessage.id}
        style={{
          display: 'block',
          width: '100%',
          marginTop: 6,
          textAlign: 'left',
          ...(branchTint(nodeColors.get(currentMessage.id)) ?? {}),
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
    if (!currentLeafId) {
      return
    }
    if (
      bigSession &&
      currentGroupIndex >= 0 &&
      (currentGroupIndex < branchWindowStart || currentGroupIndex >= branchWindowEnd)
    ) {
      const maxStart = Math.max(0, branchGroups.length - TREE_BRANCH_WINDOW)
      const start = Math.min(Math.max(0, currentGroupIndex - 2), maxStart)
      setBranchWindow({
        start,
        end: Math.min(branchGroups.length, start + TREE_BRANCH_WINDOW),
      })
    }
    let attempts = 12
    const scroll = () => {
      const body = dialogBodyRef.current
      const target = body?.querySelector<HTMLElement>(
        `[data-tree-message-id="${CSS.escape(currentLeafId)}"]`
      )
      if (target) {
        target.scrollIntoView({ block: 'center', behavior: 'smooth' })
        return
      }
      if (attempts > 0) {
        attempts -= 1
        window.setTimeout(scroll, 80)
      }
    }
    scroll()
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
  const openBranchDialog = (branch: BranchInfo) => {
    chooseBranchTarget(branch)
    setBranchOpen(true)
  }
  const chooseBranchTarget = (branch: BranchInfo) => {
    setBranchTargetId(branch.id)
    setDraftBranchName(branch.ownName ?? '')
    setDraftBranchColor(branch.ownColor ?? '')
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
  const clearBranchLabel = () => {
    if (!activeSession || !branchTargetId) {
      return
    }
    if (setBranchLabel(activeSession.id, branchTargetId, {})) {
      setBranchOpen(false)
    }
  }
  const jumpToBranch = (branch: BranchInfo) => {
    if (!activeSession) {
      return
    }
    const target =
      branch.leafId ?? (branch.isMain ? resolveMainLeafId(activeSession) : branch.id)
    if (target) {
      useExtras.getState().requestFocus(activeSession.id, target)
    }
  }
  const locateBranchChip = (branch: BranchInfo) => {
    if (!activeSession) {
      return
    }
    setBranchMenuOpen(false)
    setCurrentOnly(false)
    setLocateRequest({ id: branch.id, nonce: Date.now() })
    if (bigSession) {
      const groupIndex = branchChipGroupIndex.get(branch.id)
      if (groupIndex !== undefined) {
        const maxStart = Math.max(0, branchGroups.length - TREE_BRANCH_WINDOW)
        const start = Math.min(Math.max(0, groupIndex - 2), maxStart)
        setBranchWindow({
          start,
          end: Math.min(branchGroups.length, start + TREE_BRANCH_WINDOW),
        })
      }
      setLocateOpenIds(null)
    } else {
      // 小对话：把目标支的祖先打开后重挂整棵树，目标支的命名 chip 就会出现。
      const ancestors = new Set<string>()
      const target = messagesById.get(branch.id)
      let cursor = target?.parentId ? messagesById.get(target.parentId) : undefined
      while (cursor) {
        ancestors.add(cursor.id)
        cursor = cursor.parentId ? messagesById.get(cursor.parentId) : undefined
      }
      setLocateOpenIds(ancestors)
      setLocateKey((value) => value + 1)
    }
  }
  useEffect(() => {
    if (!locateRequest) {
      return
    }
    const targetId = locateRequest.id
    let cancelled = false
    let timer: number | undefined
    let attempts = 18
    const scrollToChip = () => {
      if (cancelled) {
        return
      }
      const body = dialogBodyRef.current
      body?.querySelectorAll<HTMLElement>('[data-located="true"]').forEach((element) => {
        delete element.dataset.located
      })
      const chip = body?.querySelector<HTMLElement>(
        `[data-branch-chip-id="${CSS.escape(targetId)}"]`
      )
      if (chip) {
        chip.scrollIntoView({ block: 'center', behavior: 'smooth' })
        chip.dataset.located = 'true'
        if (locateHighlightTimer.current !== undefined) {
          window.clearTimeout(locateHighlightTimer.current)
        }
        locateHighlightTimer.current = window.setTimeout(() => {
          delete chip.dataset.located
        }, 10000)
        return
      }
      if (attempts > 0) {
        attempts -= 1
        timer = window.setTimeout(scrollToChip, 80)
      }
    }
    // 等目标窗口/展开祖先的那次渲染先落地。
    timer = window.setTimeout(scrollToChip, 80)
    return () => {
      cancelled = true
      if (timer !== undefined) {
        window.clearTimeout(timer)
      }
    }
  }, [locateRequest])
  const branchTarget = branchTargetId ? branchStructure?.byId.get(branchTargetId) : undefined
  return (
    <>
    <div className={styles.overlay} onClick={closePanel}>
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHead}>
          <div className={styles.dialogTitle}>
            {bigSession
              ? `分支树（${branchGroups.length} 个分支点 / ${activeSession?.messages.length ?? 0} 条）`
              : `分支树（${activeSession ? activeSession.messages.length : 0} 条消息）`}
          </div>
          <button type="button" className={styles.close} onClick={closePanel}>
            ✕
          </button>
          <div className={styles.branchTreeActions}>
            <button
              type="button"
              className={styles.tool}
              onClick={() => setCurrentOnly((value) => !value)}
            >
              {currentOnly ? '显示全部分支' : '仅看当前分支'}
            </button>
            {activeSession && currentBranch ? (
              <button
                type="button"
                className={styles.tool}
                onClick={() => openBranchDialog(currentBranch)}
              >
                命名当前支
              </button>
            ) : null}
            {activeSession ? (
              <button
                type="button"
                className={clsx(styles.tool, activeSession.nameFollow && styles.branchFollowOn)}
                aria-pressed={!!activeSession.nameFollow}
                title="打开后，所有没有自己名字/颜色的子支（已有的和以后新建的）都会跟随父支显示名和父支自己的颜色；关闭后都不跟；子支自己的名字/颜色优先"
                onClick={() => setNameFollow(activeSession.id, !activeSession.nameFollow)}
              >
                名字跟随：{activeSession.nameFollow ? '开' : '关'}
              </button>
            ) : null}
          </div>
        </div>
        <div className={styles.dialogBody} ref={dialogBodyRef} onScroll={handleDialogBodyScroll}>
          {activeSession && usageOpen && usageStats.count > 0 ? (
            <div className={styles.muted} style={{ marginBottom: 8 }}>
              本会话合计（含所有分支）：{usageStats.count} 条回答 · 输入{' '}
              {usageStats.input.toLocaleString()} tokens · 输出 {usageStats.output.toLocaleString()} tokens
              · 估算 ¥{usageStats.cost.toFixed(2)}
            </div>
          ) : null}
          {activeSession && currentBranch ? (
            <div className={styles.branchCurrentRow}>
              <button
                type="button"
                className={styles.branchCurrentBtn}
                title={currentBranchLabel ? `当前支：${currentBranchLabel}` : '当前支'}
                onClick={() => setBranchMenuOpen((value) => !value)}
              >
                <span
                  className={clsx(styles.branchDot, !currentBranch.color && styles.branchDotEmpty)}
                  style={currentBranch.color ? { background: currentBranch.color } : undefined}
                />
                <span className={styles.branchCurrentText}>
                  <span className={styles.branchCurrentPrefix}>
                    当前支{currentBranchLabel ? '：' : ''}
                  </span>
                  {currentBranchLabel ? (
                    <span ref={currentNameRef} className={styles.branchCurrentName}>
                      {shownCurrentName}
                    </span>
                  ) : null}
                </span>
                <span className={styles.branchCaret}>▼</span>
              </button>
              {activeSession && usageStats.count > 0 ? (
                <button
                  type="button"
                  className={styles.tool}
                  title="本会话用量合计"
                  aria-label="本会话用量合计"
                  onClick={() => setUsageOpen((value) => !value)}
                >
                  🪙
                </button>
              ) : null}
              {branchMenuOpen ? (
                <>
                  <div
                    className={styles.branchMenuBackdrop}
                    onClick={() => setBranchMenuOpen(false)}
                  />
                  <div className={styles.branchMenu}>
                    {ownNamedBranches.length === 0 ? (
                      <div className={styles.branchMenuEmpty}>还没有命名的支</div>
                    ) : (
                      ownNamedBranches.map((branch) => (
                        <div key={branch.id} className={styles.branchMenuRow}>
                          <button
                            type="button"
                            className={styles.branchMenuItem}
                            onClick={() => {
                              setBranchMenuOpen(false)
                              jumpToBranch(branch)
                            }}
                          >
                            <span
                              className={clsx(
                                styles.branchDot,
                                !branch.color && styles.branchDotEmpty
                              )}
                              style={branch.color ? { background: branch.color } : undefined}
                            />
                            <span className={styles.branchMenuName} title={branch.name}>
                              {foldBranchName(branch.name ?? '')}
                            </span>
                            {branch.followsName || branch.followsColor ? (
                              <span className={styles.branchFollowTag}>跟随</span>
                            ) : null}
                            {branch.isMain ? (
                              <span className={styles.branchMenuTag}>主支</span>
                            ) : null}
                          </button>
                          <button
                            type="button"
                            className={styles.branchLocateBtn}
                            title="定位到这条支的命名点"
                            aria-label={`定位到《${branch.ownName ?? branch.name ?? ''}》的命名点`}
                            onClick={() => locateBranchChip(branch)}
                          >
                            定位
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : null}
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
                      className={clsx(styles.tool, nodeColors.get(message.id) && styles.branchColored)}
                      data-tree-message-id={message.id}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        ...(branchTint(nodeColors.get(message.id)) ?? {}),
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
                对话较大，只列出有多个版本的分支点（完整消息请用搜索/收藏定位）。点父节点或下面任一版本可切过去；分支点多时按段渲染，滚到底会自动加载下一段。
              </div>
              {branchGroups.length > TREE_BRANCH_WINDOW ? (
                <div className={styles.branchWindowBar}>
                  <span>
                    现在显示第 {branchWindowStart + 1}–{branchWindowEnd} 个分支点 / 共{' '}
                    {branchGroups.length} 个
                  </span>
                  {branchWindowStart > 0 ? (
                    <button type="button" className={styles.tool} onClick={loadEarlierBranchGroups}>
                      加载更早
                    </button>
                  ) : null}
                  {branchWindowEnd < branchGroups.length ? (
                    <button type="button" className={styles.tool} onClick={loadMoreBranchGroups}>
                      加载下一段
                    </button>
                  ) : null}
                </div>
              ) : null}
              {roots.length > 0 ? (
                <div style={{ borderTop: '1px solid var(--dsw-alias-border-l2)', padding: '6px 0' }}>
                  <div className={styles.muted} style={{ marginBottom: 4 }}>
                    {roots.length > 1
                      ? '会话开头（根分支）：压缩前 / 前情提要（当前）'
                      : '会话开头'}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {roots.map((root) => {
                      const branch = branchStructure?.byId.get(root.id)
                      return (
                        <span
                          key={root.id}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <button
                            type="button"
                            className={clsx(styles.tool, nodeColors.get(root.id) && styles.branchColored)}
                            data-tree-message-id={root.id}
                            style={{
                              ...(branchTint(nodeColors.get(root.id)) ?? {}),
                              ...(pathSet.has(root.id)
                                ? { outline: '2px solid #4d6bfe', outlineOffset: '-1px' }
                                : {}),
                            }}
                            onClick={() =>
                              useExtras.getState().requestFocus(activeSession.id, root.id)
                            }
                          >
                            {pin(root.id)}
                            {root.role === 'assistant' && root.summary
                              ? '前情提要'
                              : compressedFromIds.has(root.id) || hasSummaryRoot
                                ? '压缩前'
                                : roleLabel(root)}{' '}
                            · {treeText(root)}
                          </button>
                          {branch ? (
                            <BranchChip branch={branch} onName={openBranchDialog} />
                          ) : null}
                        </span>
                      )
                    })}
                  </div>
                </div>
              ) : null}
              {currentRow && currentGroupIndex < 0 ? currentRow : null}
              {branchGroups.length === 0 ? (
                <div className={styles.muted}>这条对话只有一条线，没有分支点。</div>
              ) : (
                visibleBranchGroups.map((group, visibleIndex) => {
                  const index = branchWindowStart + visibleIndex
                  return (
                  <div
                    key={group.parent.id}
                    data-branch-group={group.parent.id}
                    style={{ borderTop: '1px solid var(--dsw-alias-border-l2)', padding: '6px 0' }}
                  >
                    <button
                      type="button"
                      className={clsx(
                        styles.tool,
                        nodeColors.get(group.parent.id) && styles.branchColored
                      )}
                      data-tree-message-id={group.parent.id}
                      style={{
                        ...(branchTint(nodeColors.get(group.parent.id)) ?? {}),
                        ...(pathSet.has(group.parent.id)
                          ? { outline: '2px solid #4d6bfe', outlineOffset: '-1px' }
                          : {}),
                      }}
                      onClick={() =>
                        useExtras.getState().requestFocus(activeSession.id, group.parent.id)
                      }
                    >
                      {pin(group.parent.id)}
                      分支点：{roleLabel(group.parent)} · {treeText(group.parent)}
                    </button>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                      {group.children.map((child) => {
                        const branch = branchStructure?.byId.get(child.id)
                        return (
                          <span
                            key={child.id}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <button
                              type="button"
                              className={clsx(
                                styles.tool,
                                nodeColors.get(child.id) && styles.branchColored
                              )}
                              data-tree-message-id={child.id}
                              style={{
                                ...(branchTint(nodeColors.get(child.id)) ?? {}),
                                ...(pathSet.has(child.id)
                                  ? { outline: '2px solid #4d6bfe', outlineOffset: '-1px' }
                                  : {}),
                              }}
                              onClick={() =>
                                useExtras.getState().requestFocus(activeSession.id, child.id)
                              }
                            >
                              {pin(child.id)}
                              {roleLabel(child)} · {treeText(child)}
                            </button>
                            {branch ? (
                              <BranchChip branch={branch} onName={openBranchDialog} />
                            ) : null}
                          </span>
                        )
                      })}
                    </div>
                    {currentRow && currentGroupIndex === index ? currentRow : null}
                  </div>
                  )
                })
              )}
              {branchWindowEnd < branchGroups.length ? (
                <div className={styles.muted} style={{ marginTop: 8 }}>
                  还有 {branchGroups.length - branchWindowEnd} 个分支点，继续向下滚动会自动加载。
                </div>
              ) : null}
            </>
          ) : (
            roots.map((root) => (
              <TreeNode
                key={`${root.id}:${locateKey}`}
                sessionId={activeSession.id}
                message={root}
                depth={0}
                childrenMap={childrenMap}
                pathSet={pathSet}
                openIds={treeOpenIds}
                nodeColors={nodeColors}
                pinnedId={currentLeafId}
                branchStructure={branchStructure ?? undefined}
                onNameBranch={openBranchDialog}
              />
            ))
          )}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            padding: '8px 14px',
            borderTop: '1px solid var(--dsw-alias-border-l2)',
          }}
        >
          <button
            type="button"
            className={clsx(styles.tool, styles.footerBtn)}
            onClick={() => useExtras.getState().openPanel('trash')}
          >
            回收站（{activeSession?.trash?.length ?? 0}）
          </button>
          <button
            type="button"
            className={clsx(styles.tool, styles.footerBtn)}
            onClick={() => useExtras.getState().openPanel('preview')}
          >
            这轮我看到了什么
          </button>
          <button
            type="button"
            className={clsx(styles.tool, styles.footerBtn)}
            onClick={() => useExtras.getState().openPanel('compress')}
          >
            压缩上下文
          </button>
          <span className={styles.muted}>回收站可恢复；预览下次发送内容；压缩把旧轮次压成摘要（旧内容保留在分支树）</span>
        </div>
        <DialogScrollRail />
      </div>
    </div>
    {branchOpen ? (
      <Modal
        title="给这条支起名 / 选色"
        onClose={() => setBranchOpen(false)}
        footer={
          <>
            {branchTarget && (branchTarget.ownName || branchTarget.ownColor) ? (
              <button type="button" className={styles.tool} onClick={clearBranchLabel}>
                清空名字/颜色
              </button>
            ) : null}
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
          {branchTarget?.name ? (
            <div className={styles.muted} style={{ marginBottom: 8, lineHeight: 1.6 }}>
              完整名字路径：{branchTarget.name}
            </div>
          ) : null}
          <div className={styles.colorLabel}>分支名字（自己的）</div>
          <input
            className={styles.branchInput}
            value={draftBranchName}
            maxLength={24}
            placeholder={branchTarget?.isMain ? '例如：主线' : '例如：if 线 A / 替身线'}
            onChange={(event) => setDraftBranchName(event.target.value)}
          />
          <div className={styles.muted} style={{ marginTop: 6, lineHeight: 1.6 }}>
            自己起名后显示完整路径（祖先名-本名）。留空时，名字跟随打开则显示父支路径；关闭则空白。
          </div>
          <div className={styles.colorLabel} style={{ marginTop: 14 }}>
            这条支的颜色
          </div>
          <button
            type="button"
            className={clsx(styles.tool, !draftBranchColor && styles.branchDefaultActive)}
            onClick={() => setDraftBranchColor('')}
          >
            {branchTarget?.isMain ? '默认（浅绿）' : '不自己设色（由下面的支往上流）'}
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
            颜色不往下传：本支的显示色来自下方离它最近的自设色支（同一距离先设色者优先）；主支固定浅绿。
            名字跟随打开时，没有自己颜色的子支（已有和以后新建）会跟父支自己的颜色。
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
  openIds,
  nodeColors,
  pinnedId,
  branchStructure,
  onNameBranch,
}: {
  sessionId: string
  message: Message
  depth: number
  childrenMap: Map<string | null, Message[]>
  pathSet: Set<string>
  openIds?: Set<string>
  nodeColors: Map<string, string>
  pinnedId?: string
  branchStructure?: BranchStructure
  onNameBranch: (branch: BranchInfo) => void
}) => {
  const children = childrenMap.get(message.id) ?? []
  const [open, setOpen] = useState(() => (openIds ?? pathSet).has(message.id))
  const isPath = pathSet.has(message.id)
  const orphanBranch = branchStructure?.byId.get(message.id)
  const text = messageTextOf(message).replace(/\s+/g, ' ').trim().slice(0, 30)
  return (
    <div>
      <div
        className={clsx(
          styles.node,
          isPath && styles.nodeActive,
          nodeColors.get(message.id) && styles.branchColored
        )}
        style={{
          paddingLeft: Math.min(depth, 6) * 12,
          ...(branchTint(nodeColors.get(message.id)) ?? {}),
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
          <span className={styles.nodeText}>
            {message.id === pinnedId ? '📍 ' : ''}
            {text || '（图片/空）'}
          </span>
          {children.length > 1 ? <span className={styles.badge}>{children.length} 支</span> : null}
        </button>
        {orphanBranch ? <BranchChip branch={orphanBranch} onName={onNameBranch} /> : null}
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
              openIds={openIds}
              nodeColors={nodeColors}
              pinnedId={pinnedId}
              branchStructure={branchStructure}
              onNameBranch={onNameBranch}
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
      style={anchorChoice === value ? { background: 'var(--dsw-alias-button-ghost-active-fill)' } : undefined}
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
                      borderTop: '1px solid var(--dsw-alias-border-l2)',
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
        return '（思考，只有接着「继续生成」时才会带当前轮）' + String(b.thinking ?? '')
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
  const previewAnswer = useExtras((state) => state.previewAnswer)
  const previewTarget =
    previewAnswer && activeSession && previewAnswer.sessionId === activeSession.id
      ? activeSession.messages.find((message) => message.id === previewAnswer.messageId)
      : undefined
  const targetInjection =
    previewTarget && previewTarget.role === 'assistant' ? previewTarget.mcpInjection : undefined
  const [memoryResult, setMemoryResult] = useState<McpRetrieveResult | null>(null)
  const [memoryLoading, setMemoryLoading] = useState(false)
  useEffect(() => {
    let cancelled = false
    if (!mcpEnabled || !mcpUrl.trim() || !mcpAutoRetrieve) {
      setMemoryResult(null)
      setMemoryLoading(false)
      return
    }
    setMemoryLoading(true)
    setMemoryResult(null)
    void retrieveMemories(draftText).then((result) => {
      if (!cancelled) {
        setMemoryResult(result)
        setMemoryLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [mcpEnabled, mcpUrl, mcpAutoRetrieve, draftText])
  const memoryText = memoryResult?.text ?? ''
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
          <div className={styles.dialogTitle}>
            {previewTarget
              ? '这轮我看到了什么（这条回答的 MCP 记录 + 下次发送预览）'
              : '这轮我看到了什么（下次发送的上下文预览）'}
          </div>
          <button type="button" className={styles.close} onClick={closePanel}>
            ✕
          </button>
        </div>
        <div className={styles.dialogBody}>
          {!activeSession ? (
            <div className={styles.muted}>先打开一个会话。</div>
          ) : (
            <>
              {previewTarget ? (
                <div
                  style={{
                    marginBottom: 12,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--dsw-alias-interactive-bg-hover)',
                    fontSize: 12,
                    lineHeight: 1.7,
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>
                    这条回答实际看到的 MCP
                  </div>
                  {targetInjection ? (
                    <>
                      <div>
                        <b>{targetInjection.shortName}</b>
                        {targetInjection.serverName &&
                        targetInjection.serverName !== targetInjection.shortName
                          ? `（${targetInjection.serverName}）`
                          : ''}
                        {' · '}
                        {targetInjection.status === 'injected'
                          ? `已注入${
                              targetInjection.count !== undefined
                                ? ` · 约 ${targetInjection.count} 段`
                                : ''
                            }`
                          : targetInjection.status === 'failed'
                            ? `未注入（失败：${targetInjection.error ?? '未知原因'}）`
                            : '未注入（已触发，但没有检索到记忆）'}
                      </div>
                      {targetInjection.status === 'injected' && targetInjection.text ? (
                        <div
                          style={{
                            whiteSpace: 'pre-wrap',
                            background: 'var(--dsw-alias-bg-base)',
                            borderRadius: 8,
                            padding: '6px 8px',
                            marginTop: 6,
                          }}
                        >
                          {targetInjection.text}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className={styles.muted}>这条回答没有 MCP 注入记录。</div>
                  )}
                  <div className={styles.muted} style={{ marginTop: 6 }}>
                    来自这条回答请求时的记录，不是下面下次发送预览的结果。
                  </div>
                </div>
              ) : null}
              {previewTarget ? (
                <div style={{ fontWeight: 600, marginBottom: 6 }}>下次发送预览</div>
              ) : null}
              <div className={styles.muted} style={{ marginBottom: 8 }}>
                {MODEL} · 深度思考{thinking ? '开' : '关'} · 智能搜索{search ? '开' : '关'} · 共{' '}
                {preview.length} 条消息 · 只是预览，不会发送
              </div>
              {memoryResult?.triggered &&
              memoryResult.injection &&
              memoryResult.injection.status !== 'injected' ? (
                <div className={styles.muted} style={{ marginBottom: 8 }}>
                  MCP 已触发，但这轮预览的检索未注入
                  {memoryResult.injection.status === 'failed'
                    ? `：${memoryResult.injection.error ?? '未知原因'}`
                    : '（没有检索到记忆）'}
                  。
                </div>
              ) : null}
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
                      background: 'var(--dsw-alias-interactive-bg-hover)',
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
                          background:
                            role === 'assistant'
                              ? 'var(--dsw-alias-button-ghost-active-fill)'
                              : 'var(--dsw-alias-interactive-bg-hover)',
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
                说明：历史轮次的思考不回传（只有「继续生成」时才带当前轮思考）；被拒绝/失败/空回答的轮次不进上下文；附件在发送前才补传；以上与真正发送用同一套转换规则。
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
