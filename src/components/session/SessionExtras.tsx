import { useEffect, useMemo, useRef, useState } from 'react'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { messageTextOf, useAutoRead } from '../../services/chat/extras.js'
import { API_ORIGIN } from '../../services/api/client.js'
import { useSettings } from '../../services/settings.js'
import { describeReadAloudError, toggleReadAloud } from '../../services/speech/readAloud.js'
import { showToast } from '../base/toastState.js'
import type { Session } from '../../services/chat/types.js'
import { ExtrasIcons } from './ExtrasIcons.js'
import styles from './SessionExtras.module.css'

const CONTEXT_LIMIT = 1_000_000

type Usage = {
  input_tokens?: number
  cache_creation_input_tokens?: number
  cache_read_input_tokens?: number
  output_tokens?: number
}

const readWarn = () => {
  try {
    const value = Number(localStorage.getItem('dsh-ext:balance-warn'))
    return Number.isFinite(value) ? Math.max(0, value) : 0
  } catch {
    return 0
  }
}

const isPeakTime = (time: number) => {
  const date = new Date(time)
  const utc = date.getTime() + date.getTimezoneOffset() * 60000
  const beijing = new Date(utc + 8 * 3600000)
  const day = beijing.getDay()
  const hour = beijing.getHours()
  return day >= 1 && day <= 5 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18))
}

const costOf = (usage: Usage) => {
  const peak = isPeakTime(Date.now())
  const hit = usage.cache_read_input_tokens ?? 0
  const miss = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)
  const out = usage.output_tokens ?? 0
  return (hit * (peak ? 0.04 : 0.02) + miss * (peak ? 2 : 1) + out * (peak ? 8 : 4)) / 1_000_000
}

const contextTokensOf = (usage: Usage) =>
  (usage.input_tokens ?? 0) +
  (usage.cache_creation_input_tokens ?? 0) +
  (usage.cache_read_input_tokens ?? 0) +
  (usage.output_tokens ?? 0)

/** 会话顶部工具栏：🪙 图标（本轮用量/余额/上下文）、桌面端的搜索/分支树/自动朗读图标。 */
export const SessionExtras = ({ session }: { session: Session; streaming: boolean }) => {
  const [showUsage, setShowUsage] = useState(false)
  const [balance, setBalance] = useState<{ value: number | null; error?: string } | null>(null)
  const [warn, setWarn] = useState(() => readWarn())
  const path = useMemo(() => getVisibleMessages(session), [session])
  const lastUsage = useMemo(() => {
    for (let i = path.length - 1; i >= 0; i--) {
      const message = path[i]
      if (message.role === 'assistant' && message.usage) {
        return message.usage as Usage
      }
    }
    return null
  }, [path])
  const lastAssistant = useMemo(() => {
    for (let i = path.length - 1; i >= 0; i--) {
      const message = path[i]
      if (message.role === 'assistant') {
        return message
      }
    }
    return null
  }, [path])
  const autoRead = useAutoRead((state) => state.enabled)
  const contextTokens = lastUsage ? contextTokensOf(lastUsage) : 0
  const pct = lastUsage ? Math.min(100, (contextTokens / CONTEXT_LIMIT) * 100) : null
  const low = balance !== null && balance.value !== null && warn > 0 && balance.value < warn

  useEffect(() => {
    try {
      localStorage.setItem('dsh-ext:balance-warn', String(warn))
    } catch {
      /* ignore */
    }
  }, [warn])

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
    const text = messageTextOf(message)
    if (!text.trim()) {
      return
    }
    toggleReadAloud(message.id, text, (error) => showToast(describeReadAloudError(error)))
  }, [autoRead, lastAssistant])

  useEffect(() => {
    if (!showUsage) {
      return
    }
    let cancelled = false
    const apiKey = useSettings.getState().apiKey
    if (!apiKey) {
      setBalance({ value: null, error: '未配置 API key' })
      return
    }
    setBalance(null)
    void fetch(`${API_ORIGIN}/user/balance`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('HTTP'))))
      .then((data: unknown) => {
        if (cancelled) {
          return
        }
        const infos = (data as { balance_infos?: unknown } | null)?.balance_infos
        const list = Array.isArray(infos) ? (infos as Array<Record<string, unknown>>) : []
        const cny = list.find((item) => item.currency === 'CNY') ?? list[0]
        const value = cny ? Number(cny.total_balance) : Number.NaN
        setBalance({
          value: Number.isFinite(value) ? value : null,
          error: Number.isFinite(value) ? undefined : '没有余额数据',
        })
      })
      .catch(() => {
        if (!cancelled) {
          setBalance({ value: null, error: '余额获取失败' })
        }
      })
    return () => {
      cancelled = true
    }
  }, [showUsage])

  return (
    <div className={styles.barWrap}>
      <div className={styles.bar}>
        <button
          type="button"
          className={styles.chip}
          onClick={() => setShowUsage((value) => !value)}
          title="本轮用量 / 上下文 / 账户余额（点开看明细）"
        >
          <span className={styles.coins} aria-hidden="true">
            🪙
          </span>
          {low ? <span className={styles.warnDot}>⚠</span> : null}
        </button>
        <div className={styles.tools}>
          <div className={styles.desktopTools}>
            <ExtrasIcons size="xs" />
          </div>
        </div>
      </div>
      {showUsage ? (
        <div className={styles.popover}>
          {lastUsage ? (
            <>
              <div>
                本轮输入：
                {(
                  (lastUsage.input_tokens ?? 0) +
                  (lastUsage.cache_creation_input_tokens ?? 0) +
                  (lastUsage.cache_read_input_tokens ?? 0)
                ).toLocaleString()}{' '}
                tokens
              </div>
              <div>· 缓存命中：{(lastUsage.cache_read_input_tokens ?? 0).toLocaleString()}</div>
              <div>
                · 未命中：
                {(
                  (lastUsage.input_tokens ?? 0) + (lastUsage.cache_creation_input_tokens ?? 0)
                ).toLocaleString()}
              </div>
              <div>本轮输出：{(lastUsage.output_tokens ?? 0).toLocaleString()} tokens</div>
              <div>
                估算费用：约 ¥{costOf(lastUsage).toFixed(4)}（{isPeakTime(Date.now()) ? '高峰' : '空闲'}
                时段价）
              </div>
              <div>
                上下文：{contextTokens.toLocaleString()} / 1,000,000（
                {((contextTokens / CONTEXT_LIMIT) * 100).toFixed(1)}%）
              </div>
              <div className={styles.muted}>
                按 deepseek-flash 当前价目估算；导入的历史消息本身没有用量记录。顶部显示的是最后一条有
                usage 的回答。
              </div>
            </>
          ) : (
            <div className={styles.muted}>
              这条会话还没有可显示的用量（导入的历史消息不带用量；再发几条消息后会有）。顶部显示的是最后一条有
              usage 的回答。
            </div>
          )}
          <div className={styles.divider} />
          <div>
            账户余额：
            {balance === null
              ? '查询中…'
              : balance.error
                ? balance.error
                : '¥' + (balance.value ?? 0).toFixed(2)}
          </div>
          <div className={styles.warnRow}>
            <span>余额提醒：低于 ¥</span>
            <input
              className={styles.warnInput}
              type="number"
              min={0}
              step={1}
              value={warn}
              onChange={(event) => {
                const value = Number(event.target.value)
                setWarn(Number.isFinite(value) && value >= 0 ? value : 0)
              }}
            />
            <span>提醒（设 0 关闭）</span>
          </div>
          {low ? <div className={styles.lowWarn}>余额不足（低于提醒值），该充值啦。</div> : null}
          {pct === null ? null : null}
        </div>
      ) : null}
    </div>
  )
}
