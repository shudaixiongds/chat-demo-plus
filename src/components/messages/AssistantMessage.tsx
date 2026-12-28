import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { memo, useState } from 'react'
import { IconEditOutline16, IconRefreshOutline16, IconWarningOutline16 } from '../base/icons.js'
import { describeReply } from '../../services/chat/describe.js'
import { canContinueReply } from '../../services/chat/reply.js'
import {
  continueReply,
  editAssistantContent,
  regenerateReply,
  useChatStore,
} from '../../services/chat/store.js'
import { isFavorite, useExtras, useFavorites } from '../../services/chat/extras.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { useInlineEditMarker } from '../../services/chat/inlineEdit.js'
import type { AssistantMessage as AssistantMessageType } from '../../services/chat/types.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { IconButton } from '../base/IconButton.js'
import { Button } from '../base/Button.js'
import { Markdown } from '../markdown/Markdown.js'
import { SiteThumbnails } from '../search/SiteLogo.js'
import { toggleSearchPanel, useSearchPanel } from '../search/searchPanelState.js'
import { ReadAloudButton } from './ReadAloudButton.js'
import { CopyButton } from './CopyButton.js'
import { isLowBalance, useBalance } from '../../services/balance.js'
import { useContextWarning } from '../../services/chat/contextWarning.js'
import { contextWarningPercentOf, useCompressSettings } from '../../services/chat/compression.js'
import { usePersona } from '../../services/chat/persona.js'
import { useSettings } from '../../services/settings.js'
import { UsageBowlIcon, UsageCoinIcon, UsageDetails } from './UsageInfo.js'
import { ReplyArea } from './ReplyArea.js'
import { useReplyView } from './useReplyView.js'
import {
  BranchSwitcher,
  type MessageVersions,
  type SelectMessageVersion,
} from './BranchSwitcher.js'
import styles from './AssistantMessage.module.css'

const TOP_UP_URL = 'https://platform.deepseek.com/top_up'

export const AssistantMessage = memo(function AssistantMessage({
  sessionId,
  message,
  isLast,
  streaming,
  busy,
  versions,
  onSelectVersion,
  nextContextPercent,
}: {
  sessionId: string
  message: AssistantMessageType
  isLast: boolean
  streaming: boolean
  busy: boolean
  versions: MessageVersions
  onSelectVersion: SelectMessageVersion
  /** 最后一条回答用：下一轮可持续上下文（约，1M 为 100%）。 */
  nextContextPercent: number | null
}) {
  const t = useTranslate()
  const readThinking = useSettings((state) => state.readThinking)
  const view = useReplyView(message, streaming)
  const [editing, setEditing] = useState(false)
  useInlineEditMarker(editing)
  const [draft, setDraft] = useState('')
  const [thinkingDraft, setThinkingDraft] = useState('')
  const [showUsage, setShowUsage] = useState(false)
  const favorites = useFavorites((state) => state.items)
  const toggleFavorite = useFavorites((state) => state.toggle)
  const favorite = isFavorite(favorites, sessionId, message.id)
  const usage = message.usage
  const balanceValue = useBalance((state) => state.value)
  const balanceWarn = useBalance((state) => state.warn)
  // 只在最后一条回答上用饭碗表示低余额；余额回到提醒值以上自动恢复硬币。
  const lowBalance = isLast && isLowBalance({ value: balanceValue, warn: balanceWarn })
  const contextWarnDismissed = useContextWarning((state) => state.dismissed)
  const persona = usePersona()
  const compressMode = useCompressSettings((state) => state.mode)
  const compressThreshold = useCompressSettings((state) => state.threshold)
  const compressKeep = useCompressSettings((state) => state.keep)
  const contextWarningPercent = contextWarningPercentOf(
    compressMode,
    compressThreshold,
    compressKeep
  )
  // 下一轮可持续上下文达到动态提示线且已叉掉提示后，最后一条回答的百分比变成橙色 2 倍大（提醒你该压缩了）。
  const bigContextWarn =
    isLast &&
    contextWarnDismissed &&
    nextContextPercent !== null &&
    nextContextPercent >= contextWarningPercent
  const thinkingText = message.blocks
    .map((block) => (block.type === 'thinking' ? block.thinking : ''))
    .filter(Boolean)
    .join('\n\n')
  const panelEntry = useSearchPanel((state) => state.entry)
  const notice = streaming ? null : describeReply(message)
  // 安全拒绝：已下发的思考与正文按协议丢弃，只显示模板答复。
  const refused = message.stopReason === 'refusal'
  const answer = refused ? null : view.answer
  const responseText = [answer?.text, notice?.presentation === 'response' ? notice.text : null]
    .filter(Boolean)
    .join('\n\n')
  const readText = [readThinking ? thinkingText : null, responseText].filter(Boolean).join('\n\n')
  const copyText = responseText || notice?.text
  const waiting = streaming && view.steps.length === 0 && !view.answer && !message.thinking
  const summaryEntry = `${message.id}-summary`
  return (
    <div className={styles.message} data-message-id={message.id} data-message-role="assistant">
      {persona.aiName || persona.aiAvatar ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          {persona.aiAvatar ? (
            <img
              src={persona.aiAvatar}
              alt=""
              style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover' }}
            />
          ) : null}
          {persona.aiName ? (
            <span style={{ fontSize: 12, color: '#8a8f9c' }}>{persona.aiName}</span>
          ) : null}
        </div>
      ) : null}
      {refused ? null : (
        <ReplyArea
          message={message}
          view={view}
          streaming={streaming}
          hasResponse={!!responseText}
        />
      )}
      {editing ? (
        <div style={{ margin: '10px 0' }}>
          {thinkingText ? (
            <>
              <div style={{ fontSize: 11, color: '#8a8f9c', marginBottom: 4 }}>
                思考（历史轮次不会发给模型，只改显示；「继续生成」时会带上最后一条）
              </div>
              <textarea
                value={thinkingDraft}
                onChange={(event) => setThinkingDraft(event.target.value)}
                disabled={busy}
                rows={5}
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
                  marginBottom: 8,
                }}
              />
            </>
          ) : null}
          <div style={{ fontSize: 11, color: '#8a8f9c', marginBottom: 4 }}>正文</div>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            disabled={busy}
            rows={8}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              border: '1px solid #cbd0dd',
              borderRadius: 10,
              padding: 10,
              fontSize: 14,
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
                if (
                  editAssistantContent(sessionId, message.id, {
                    text: draft,
                    thinking: thinkingText ? thinkingDraft : undefined,
                  })
                ) {
                  setEditing(false)
                }
              }}
            >
              保存修改
            </Button>
          </div>
        </div>
      ) : answer ? (
        <Markdown
          className="ds-assistant-message-main-content"
          content={answer.markdown}
          loading={streaming}
          cacheKey={message.id}
          disableLink={false}
          sources={view.sources}
        />
      ) : null}
      {waiting ? (
        <div className={styles.waiting}>
          {[0, 1, 2].map((index) => (
            <span key={index} className={styles.waitingDot} />
          ))}
        </div>
      ) : null}
      {notice?.presentation === 'response' ? (
        <Markdown
          className="ds-assistant-message-main-content"
          content={notice.text}
          loading={false}
          cacheKey={`${message.id}-template`}
          disableLink={false}
        />
      ) : notice ? (
        <div className={styles.notice}>
          <IconWarningOutline16 />
          <span>
            {notice.text}
            {notice.action === 'apiKey' ? (
              <>
                {' '}
                <button
                  type="button"
                  className={styles.noticeAction}
                  onClick={() => openSettings('data')}
                >
                  {t('changeApiKey')}
                </button>
              </>
            ) : null}
            {notice.action === 'topUp' ? (
              <>
                {' '}
                <a
                  className={styles.noticeAction}
                  href={TOP_UP_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('topUp')}
                </a>
              </>
            ) : null}
          </span>
        </div>
      ) : null}
      {!streaming && !refused && view.searchResults.length > 0 ? (
        <div
          className={clsx(styles.summary, panelEntry === summaryEntry && styles.summaryActive)}
          onClick={() => toggleSearchPanel(summaryEntry, view.searchResults)}
        >
          <SiteThumbnails sources={view.searchResults} />
          <span>
            {t(
              view.searchResults.length === 1 ? 'messageSearchSummary' : 'messageSearchSummaries',
              { count: view.searchResults.length }
            )}
          </span>
        </div>
      ) : null}
      {!streaming && message.mcpInjection
        ? (() => {
            const injection = message.mcpInjection
            const injected = injection.status === 'injected'
            const label = injected ? injection.shortName : `${injection.shortName} 未注入`
            const title = injected
              ? `本轮注入了 MCP 记忆（${injection.serverName ?? injection.shortName}${
                  injection.count !== undefined ? ` · 约 ${injection.count} 段` : ''
                }）· 点击查看`
              : injection.status === 'failed'
                ? `MCP 已触发但注入失败：${injection.error ?? '未知原因'} · 点击查看`
                : 'MCP 已触发，但这次没有检索到记忆 · 点击查看'
            return (
              <div className={styles.mcpRow}>
                <button
                  type="button"
                  className={clsx(styles.mcpTag, injected ? styles.mcpTagOn : styles.mcpTagOff)}
                  title={title}
                  aria-label="查看这轮 MCP 注入"
                  onClick={() => useExtras.getState().openAnswerPreview(sessionId, message.id)}
                >
                  <span className={styles.mcpTagDot} />
                  {label}
                </button>
              </div>
            )
          })()
        : null}
      {streaming ? null : (
        <div className={styles.bottom}>
          <BranchSwitcher versions={versions} disabled={busy} onSelect={onSelectVersion} />
          <div className={clsx(styles.actions, isLast && styles.alwaysShow)}>
            {/* 每条回答都有金币（即使旧回答没有用量记录）；显隐和其他按钮一样：悬停或最后一条。低余额时最后一条变成一碗饭。 */}
            <IconButton
              icon={lowBalance ? <UsageBowlIcon size={21} /> : <UsageCoinIcon />}
              tooltip={
                !usage
                  ? '这条回答没有用量记录'
                  : lowBalance
                    ? '余额偏低（低于提醒值）· 本轮用量'
                    : showUsage
                      ? '收起本轮用量'
                      : '本轮用量'
              }
              tooltipPlacement="bottom"
              onClick={() => setShowUsage((value) => !value)}
            />
            {copyText ? <CopyButton text={copyText} /> : null}
            {readText && !refused ? (
              <ReadAloudButton messageId={message.id} text={readText} />
            ) : null}
            {responseText && !refused ? (
              <IconButton
                icon={<IconEditOutline16 />}
                tooltip="编辑回答"
                tooltipPlacement="bottom"
                disabled={busy}
                onClick={() => {
                  setDraft(answer?.text ?? '')
                  setThinkingDraft(thinkingText)
                  setEditing(true)
                }}
              />
            ) : null}
            <IconButton
              icon={<span style={{ fontSize: 14, lineHeight: 1 }}>{favorite ? '★' : '☆'}</span>}
              tooltip={favorite ? '取消收藏' : '收藏（任意分支都能定位）'}
              tooltipPlacement="bottom"
              onClick={() =>
                toggleFavorite({
                  sessionId,
                  messageId: message.id,
                  role: 'assistant',
                  text: responseText.slice(0, 200),
                  at: Date.now(),
                  sessionTitle:
                    useChatStore.getState().sessions.find((entry) => entry.id === sessionId)
                      ?.title ?? '',
                })
              }
            />
            <IconButton
              icon={<IconRefreshOutline16 />}
              tooltip={t('regenerate')}
              tooltipPlacement="bottom"
              disabled={busy || refused}
              onClick={() => {
                stopReadAloud()
                regenerateReply(sessionId, message.id)
              }}
            />
            {isLast && nextContextPercent !== null ? (
              <span
                style={{
                  fontSize: bigContextWarn ? 22 : 11,
                  color: bigContextWarn ? '#e67e22' : '#8a8f9c',
                  fontWeight: bigContextWarn ? 700 : 400,
                  whiteSpace: 'nowrap',
                }}
                title={
                  '下一轮可持续上下文（已用约）：' +
                  Math.round((nextContextPercent / 100) * 1_000_000).toLocaleString() +
                  ' / 1,000,000（' +
                  nextContextPercent.toFixed(1) +
                  '%）；不含普通搜索临时结果、历史思考和失败轮'
                }
              >
                约 {nextContextPercent.toFixed(1)}%
              </span>
            ) : null}
          </div>
          {isLast && canContinueReply(message) ? (
            <Button
              variant="outlined"
              size="s"
              className={styles.continueButton}
              disabled={busy}
              onClick={() => {
                stopReadAloud()
                continueReply(sessionId, message.id)
              }}
            >
              {t('continueGenerating')}
            </Button>
          ) : null}
        </div>
      )}
      {showUsage ? (
        message.usage ? (
          <UsageDetails usage={message.usage} />
        ) : (
          <div className={styles.noUsage}>这条回答没有用量记录（导入的旧回答或更早的版本）</div>
        )
      ) : null}
    </div>
  )
})
