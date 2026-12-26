import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { useIsMobile } from '../../app/viewport.js'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import { focusMessage, selectMessageVersion } from '../../services/chat/store.js'
import { nextContextPercentOfSession } from '../../services/chat/nextContext.js'
import { useExtras } from '../../services/chat/extras.js'
import { useSettings } from '../../services/settings.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { AssistantMessage } from './AssistantMessage.js'
import { SummaryCard } from './SummaryCard.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { UserMessage } from './UserMessage.js'
import type { Message } from '../../services/chat/types.js'

/**
 * 会话共用可重试的附件上传失败入口，覆盖当前提问与历史消息中的附件。
 * 点击后按失败的回答重新补传附件并请求。
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}
import styles from './MessageList.module.css'

/** 距底部小于该值时视为在底部，流式内容增长时跟随 */
const STICKY_THRESHOLD = 40
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }
/** 大对话首屏只渲染最近这么多条，往上加载更多（避免几千条消息一次塞满 DOM 卡死）。 */
const RENDER_INITIAL_MESSAGES = 40
const RENDER_MORE_MESSAGES = 80
/** 搜索/收藏/分支定位到旧消息时，只围绕目标加载这么多条，不把目标之后的整段都塞进 DOM。 */
const FOCUS_CONTEXT = 20

/** 跳转箭头：单/双箭头（up 时朝上）；细线条、小尺寸，尽量不挡字。 */
const JumpChevron = ({ double = false, up = false }: { double?: boolean; up?: boolean }) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ transform: up ? 'rotate(180deg)' : undefined }}
  >
    <path d={double ? 'M6 5l6 6 6-6 M6 13l6 6 6-6' : 'M6 9l6 6 6-6'} />
  </svg>
)

export const MessageList = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer: React.ReactNode
}) => {
  const isMobile = useIsMobile()
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const jumpRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)
  const hideScrollUiTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stickyRef = useRef(true)
  const scrollTopRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  const messages = getVisibleMessages(session)
  const nextContextPercent = useMemo(
    () => (streaming ? null : nextContextPercentOfSession(session)),
    [session, streaming]
  )
  const chatBackground = useSettings((state) => state.chatBackground)
  const chatBackgroundDim = useSettings((state) => state.chatBackgroundDim)
  const [windowSize, setWindowSize] = useState(RENDER_INITIAL_MESSAGES)
  /** 顶部模式：只渲染从第 0 条开始的 windowSize 条，回顶不用把整条分支塞进 DOM。 */
  const [topMode, setTopMode] = useState(false)
  /** 定位模式：只渲染目标前后一小段；目标可能深在长对话中间，不能把后半段全挂进 DOM。 */
  const [focusRange, setFocusRange] = useState<{ start: number; end: number } | null>(null)
  useEffect(() => {
    setWindowSize(RENDER_INITIAL_MESSAGES)
    setTopMode(false)
    setFocusRange(null)
  }, [session.id])
  const normalStart = topMode ? 0 : Math.max(0, messages.length - windowSize)
  const normalEnd = topMode ? Math.min(windowSize, messages.length) : messages.length
  const windowStart = focusRange ? Math.min(focusRange.start, messages.length) : normalStart
  const windowEnd = focusRange
    ? Math.min(focusRange.end, messages.length)
    : normalEnd
  const renderedMessages = messages.slice(windowStart, windowEnd)
  const focusWindowFor = (index: number) => ({
    start: Math.max(0, index - FOCUS_CONTEXT),
    end: Math.min(messages.length, index + FOCUS_CONTEXT + 1),
  })
  const loadEarlier = () => {
    if (focusRange) {
      setFocusRange((range) =>
        range ? { ...range, start: Math.max(0, range.start - RENDER_MORE_MESSAGES) } : range
      )
    } else {
      setWindowSize((value) => value + RENDER_MORE_MESSAGES)
    }
  }
  const loadLater = () => {
    if (focusRange) {
      setFocusRange((range) =>
        range
          ? { ...range, end: Math.min(messages.length, range.end + RENDER_MORE_MESSAGES) }
          : range
      )
    } else {
      setWindowSize((value) => value + RENDER_MORE_MESSAGES)
    }
  }
  const [previousVersions, setPreviousVersions] = useState(() =>
    buildMessageVersions(session, new Map())
  )
  const versions = useMemo(
    () => buildMessageVersions(session, previousVersions),
    [session, previousVersions]
  )
  if (versions !== previousVersions) {
    setPreviousVersions(versions)
  }
  const lastMessageId = messages.at(-1)?.id
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el && stickyRef.current) {
      el.scrollTop = el.scrollHeight
      scrollTopRef.current = el.scrollTop
    }
  }, [])

  // 内容、键盘和输入框高度变化时，继续遵循当前跟随状态。
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    if (!content || !scroll) {
      return
    }
    const observer = new ResizeObserver(scrollToBottom)
    observer.observe(content)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [isMobile, scrollToBottom])

  // 切换版本后将选择器留在原位置，避免回答长短变化导致操作区跳出视口。
  // 注意：新分支如果在分叉点后挂了很长一段，分叉点可能不在“最近 40 条”窗口里；
  // 此时要先把它所在的窗口扩到包含目标，再按锚点还原 scrollTop，否则会掉到新分支最底。
  useLayoutEffect(() => {
    if (restoreScrollRef.current) {
      return
    }
    if (pendingFocusScroll.current) {
      return
    }
    if (topMode || focusRange) {
      return
    }
    stickyRef.current = true
    scrollToBottom()
  }, [session.id, lastMessageId, scrollToBottom, topMode, focusRange])

  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    if (!anchor || !scroll) {
      return
    }
    const findSwitcher = () =>
      scroll.querySelector<HTMLElement>(`[data-message-version="${CSS.escape(anchor.messageId)}"]`)
    const switcher = findSwitcher()
    if (switcher) {
      scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
      restoreScrollRef.current = null
      return
    }
    const index = messages.findIndex((message) => message.id === anchor.messageId)
    if (index < 0) {
      restoreScrollRef.current = null
      return
    }
    if (topMode) {
      if (index >= windowStart + windowSize) {
        setTopMode(false)
        setWindowSize(messages.length - index + RENDER_INITIAL_MESSAGES)
      } else {
        restoreScrollRef.current = null
      }
      return
    }
    if (index < windowStart) {
      // 以目标为锚点往前留一屏上下文；目标之后的长对话一起进入窗口，
      // 这样位置能停住，用户继续往下滚就能看到新分支的内容。
      setWindowSize(messages.length - index + RENDER_INITIAL_MESSAGES)
      return
    }
    restoreScrollRef.current = null
  }, [session.id, lastMessageId, messages, topMode, windowStart, windowSize])

  // 有新消息（用户发送/回答落盘）时退出顶部只读窗口，回到正常最近消息窗口。
  useEffect(() => {
    if (topMode || focusRange) {
      setTopMode(false)
      setWindowSize(RENDER_INITIAL_MESSAGES)
      setFocusRange(null)
    }
  }, [lastMessageId])

  useEffect(closeSearchPanel, [session.id, lastMessageId])

  const focusTarget = useExtras((state) => state.focus)
  const appliedFocusNonce = useRef(0)
  const pendingFocusScroll = useRef<{ messageId: string; nonce: number } | null>(null)
  const pendingTopScroll = useRef(false)
  const pendingBottomScroll = useRef(false)

  // 搜索/收藏/分支树：收到定位请求后，先沿父链选中那条消息（任意分支），再滚到它
  useEffect(() => {
    if (!focusTarget || focusTarget.sessionId !== session.id) {
      return
    }
    if (appliedFocusNonce.current >= focusTarget.nonce) {
      return
    }
    appliedFocusNonce.current = focusTarget.nonce
    pendingFocusScroll.current = { messageId: focusTarget.messageId, nonce: focusTarget.nonce }
    if (!focusMessage(session.id, focusTarget.messageId)) {
      pendingFocusScroll.current = null
    }
  }, [focusTarget, session.id])

  useEffect(() => {
    const pending = pendingFocusScroll.current
    const scroller = scrollRef.current
    if (!pending || !scroller) {
      return
    }
    const target = scroller.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(pending.messageId)}"]`
    )
    if (target) {
      stickyRef.current = false
      target.scrollIntoView({ block: 'center', behavior: 'smooth' })
      pendingFocusScroll.current = null
      return
    }
    // 目标还没渲染（窗口化只渲染了最近一段/顶部只渲染了前一段）：把窗口撑到包含它，再滚过去。
    const index = messages.findIndex((message) => message.id === pending.messageId)
    if (index < 0) {
      return
    }
    if (topMode || index < windowStart || index >= windowEnd) {
      setTopMode(false)
      setFocusRange(focusWindowFor(index))
    }
  }, [session, windowStart, windowEnd, messages, topMode])

  // 左侧四个跳转按钮：上一轮 / 下一轮（用户消息）、回顶、回底
  const jumpTurn = (direction: -1 | 1) => {
    const scroller = scrollRef.current
    if (!scroller) {
      return
    }
    const nodes = Array.from(scroller.querySelectorAll<HTMLElement>('[data-message-role="user"]'))
    if (nodes.length === 0) {
      return
    }
    const bounds = scroller.getBoundingClientRect()
    let target: HTMLElement | null = null
    if (direction < 0) {
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (nodes[i].getBoundingClientRect().top < bounds.top - 4) {
          target = nodes[i]
          break
        }
      }
    } else {
      let index = -1
      for (let i = 0; i < nodes.length; i++) {
        if (nodes[i].getBoundingClientRect().top <= bounds.top + 8) {
          index = i
        } else {
          break
        }
      }
      target = nodes[index + 1] ?? null
    }
    if (target) {
      stickyRef.current = false
      target.scrollIntoView({ block: 'start', behavior: 'smooth' })
      return
    }
    // 上一轮在还没渲染的更早消息里：扩大窗口并滚过去。
    if (direction < 0 && windowStart > 0) {
      for (let i = windowStart - 1; i >= 0; i -= 1) {
        if (messages[i]?.role === 'user') {
          setWindowSize((value) => Math.max(value, messages.length - i + 4))
          pendingFocusScroll.current = { messageId: messages[i].id, nonce: 0 }
          stickyRef.current = false
          return
        }
      }
    }
  }

  const scrollToTop = () => {
    const scroller = scrollRef.current
    if (!scroller) {
      return
    }
    stickyRef.current = false
    pendingBottomScroll.current = false
    setFocusRange(null)
    // 大对话只切到最前面的窗口，不把整条分支一次渲染进 DOM。
    if (!topMode && messages.length > RENDER_INITIAL_MESSAGES) {
      pendingTopScroll.current = true
      setTopMode(true)
      setWindowSize(RENDER_INITIAL_MESSAGES)
      return
    }
    scroller.scrollTo({ top: 0, behavior: 'smooth' })
  }

  useEffect(() => {
    if (!pendingTopScroll.current) {
      return
    }
    const scroller = scrollRef.current
    if (!scroller) {
      return
    }
    pendingTopScroll.current = false
    scroller.scrollTo({ top: 0, behavior: 'smooth' })
  }, [topMode, windowStart])

  const scrollToBottomNow = () => {
    const scroller = scrollRef.current
    if (!scroller) {
      return
    }
    stickyRef.current = true
    if (topMode || focusRange) {
      pendingTopScroll.current = false
      pendingBottomScroll.current = true
      setTopMode(false)
      setFocusRange(null)
      setWindowSize(RENDER_INITIAL_MESSAGES)
      return
    }
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
  }

  useEffect(() => {
    if (!pendingBottomScroll.current) {
      return
    }
    const scroller = scrollRef.current
    if (!scroller) {
      return
    }
    pendingBottomScroll.current = false
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
  }, [messages.length, topMode, windowSize, focusRange])

  // 右侧滚动条：点按/拖动直接跳转滚动位置（曲屏边缘点不到，所以做宽做靠内）
  const railPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const scroller = scrollRef.current
    const rail = railRef.current
    const thumb = thumbRef.current
    if (!scroller || !rail || !thumb) {
      return
    }
    event.preventDefault()
    const railRect = rail.getBoundingClientRect()
    const trackHeight = railRect.height
    const thumbHeight = thumb.clientHeight || 28
    const usable = Math.max(trackHeight - thumbHeight, 1)
    const maxScroll = Math.max(scroller.scrollHeight - scroller.clientHeight, 0)
    const setFromClientY = (clientY: number) => {
      const top = Math.min(Math.max(clientY - railRect.top - thumbHeight / 2, 0), usable)
      scroller.scrollTop = (top / usable) * maxScroll
    }
    stickyRef.current = false
    setFromClientY(event.clientY)
    updateScrollUi(scroller)
    try {
      rail.setPointerCapture(event.pointerId)
    } catch {
      /* ignore */
    }
    const onMove = (moveEvent: PointerEvent) => {
      setFromClientY(moveEvent.clientY)
    }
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

  // 滑动时显示：左侧四个按钮 + 右侧整体滚动条；停 1.3 秒后一起淡出
  const updateScrollUi = (el: HTMLDivElement) => {
    const wrap = wrapRef.current
    if (!wrap) {
      return
    }
    const viewRect = el.getBoundingClientRect()
    const wrapRect = wrap.getBoundingClientRect()
    const lastChild = el.lastElementChild as HTMLElement | null
    const footerHeight =
      !isMobile && lastChild && lastChild !== contentRef.current
        ? lastChild.getBoundingClientRect().height
        : 0
    const trackHeight = Math.max(0, el.clientHeight - footerHeight)
    const jump = jumpRef.current
    if (jump) {
      jump.style.opacity = '1'
      jump.style.pointerEvents = 'auto'
      // 对齐「消息区」的中心（排除底部输入区），不再跟着输入框一起偏下。
      jump.style.top = viewRect.top - wrapRect.top + trackHeight / 2 + 'px'
    }
    const rail = railRef.current
    const thumb = thumbRef.current
    if (rail && thumb) {
      rail.style.pointerEvents = 'auto'
      if (trackHeight > 0) {
        rail.style.top = viewRect.top - wrapRect.top + 'px'
        rail.style.height = trackHeight + 'px'
        const ratio = Math.min(1, el.clientHeight / Math.max(el.scrollHeight, 1))
        const thumbHeight = Math.max(28, trackHeight * ratio)
        const maxScroll = el.scrollHeight - el.clientHeight
        const progress = maxScroll > 0 ? Math.min(1, Math.max(0, el.scrollTop / maxScroll)) : 0
        thumb.style.height = thumbHeight + 'px'
        thumb.style.top = (trackHeight - thumbHeight) * progress + 'px'
        rail.style.opacity = '1'
      }
    }
    if (hideScrollUiTimer.current !== undefined) {
      clearTimeout(hideScrollUiTimer.current)
    }
    hideScrollUiTimer.current = setTimeout(() => {
      const currentJump = jumpRef.current
      if (currentJump) {
        currentJump.style.opacity = '0'
        currentJump.style.pointerEvents = 'none'
      }
      const currentRail = railRef.current
      if (currentRail) {
        currentRail.style.opacity = '0'
        currentRail.style.pointerEvents = 'none'
      }
    }, 1300)
  }

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      restoreScrollRef.current = { messageId, top: anchorTop }
      stickyRef.current = false
      setFocusRange(null)
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [session.id, streaming]
  )

  // 跨移动端断点时切换滚动层，并保持输入框及当前阅读位置。
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    if (stickyRef.current) {
      scrollToBottom()
    } else {
      el.scrollTop = scrollTopRef.current
    }
    const onScroll = () => {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD
      // 仅在用户向上滚动时停止跟随底部，布局或内容增高时保持跟随状态。
      if (nearBottom) {
        stickyRef.current = true
      } else if (el.scrollTop < scrollTopRef.current) {
        stickyRef.current = false
      }
      scrollTopRef.current = el.scrollTop
      updateScrollUi(el)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      if (hideScrollUiTimer.current !== undefined) {
        clearTimeout(hideScrollUiTimer.current)
        hideScrollUiTimer.current = undefined
      }
    }
  }, [isMobile, scrollToBottom])

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div
        ref={wrapRef}
        className={styles.wrap}
        style={
          chatBackground
            ? ({ '--chat-bg-dim': String(chatBackgroundDim / 100) } as CSSProperties)
            : undefined
        }
      >
        {chatBackground ? (
          <div
            className={styles.bgLayer}
            style={{ backgroundImage: `url("${chatBackground}")` }}
            aria-hidden="true"
          />
        ) : null}
        <div ref={isMobile ? undefined : scrollRef} className={styles.container}>
          <div ref={isMobile ? scrollRef : undefined} className={styles.scroll}>
            <div ref={contentRef} className={styles.column}>
              {windowStart > 0 ? (
                <button
                  type="button"
                  onClick={loadEarlier}
                  style={{
                    display: 'block',
                    margin: '0 auto 16px',
                    padding: '6px 14px',
                    border: '1px solid var(--dsw-alias-border-l2, #ccc)',
                    borderRadius: 999,
                    background: 'transparent',
                    color: 'var(--dsw-alias-label-secondary, #666)',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  显示更早的 {windowStart} 条消息
                </button>
              ) : null}
              {renderedMessages.map((message, index) => {
                const absoluteIndex = windowStart + index
                return message.role === 'user' ? (
                  <UserMessage
                    key={message.id}
                    sessionId={session.id}
                    message={message}
                    retryUploadId={uploadRetryId}
                    isFirst={absoluteIndex === 0}
                    isLast={absoluteIndex === lastIndex || absoluteIndex === lastIndex - 1}
                    busy={streaming}
                    versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                    onSelectVersion={selectVersion}
                  />
                ) : message.summary ? (
                  <SummaryCard
                    key={message.id}
                    sessionId={session.id}
                    message={message}
                    busy={streaming}
                  />
                ) : (
                  <AssistantMessage
                    key={message.id}
                    sessionId={session.id}
                    message={message}
                    isLast={absoluteIndex === lastIndex}
                    nextContextPercent={absoluteIndex === lastIndex ? nextContextPercent : null}
                    streaming={streaming && absoluteIndex === lastIndex}
                    busy={streaming}
                    versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                    onSelectVersion={selectVersion}
                  />
                )
              })}
              {(topMode || focusRange) && windowEnd < messages.length ? (
                <button
                  type="button"
                  onClick={loadLater}
                  style={{
                    display: 'block',
                    margin: '16px auto 0',
                    padding: '6px 14px',
                    border: '1px solid var(--dsw-alias-border-l2, #ccc)',
                    borderRadius: 999,
                    background: 'transparent',
                    color: 'var(--dsw-alias-label-secondary, #666)',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  显示后续的 {messages.length - windowEnd} 条消息
                </button>
              ) : null}
            </div>
          </div>
          {footer}
        </div>
        <div
          ref={railRef}
          className={styles.scrollRail}
          onPointerDown={railPointerDown}
          aria-hidden="true"
        >
          <div ref={thumbRef} className={styles.scrollThumb} />
        </div>
        <div ref={jumpRef} className={styles.jump}>
          <button
            type="button"
            className={styles.jumpButton}
            title="回到顶部"
            aria-label="回到顶部"
            onClick={scrollToTop}
          >
            <JumpChevron up double />
          </button>
          <button
            type="button"
            className={styles.jumpButton}
            title="上一轮"
            aria-label="上一轮"
            onClick={() => jumpTurn(-1)}
          >
            <JumpChevron up />
          </button>
          <button
            type="button"
            className={styles.jumpButton}
            title="下一轮"
            aria-label="下一轮"
            onClick={() => jumpTurn(1)}
          >
            <JumpChevron />
          </button>
          <button
            type="button"
            className={styles.jumpButton}
            title="回到底部"
            aria-label="回到底部"
            onClick={scrollToBottomNow}
          >
            <JumpChevron double />
          </button>
        </div>
      </div>
    </ScrollToBottomContext.Provider>
  )
}
