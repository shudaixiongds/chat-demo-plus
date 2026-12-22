export type UsageLike = {
  input_tokens?: number
  cache_creation_input_tokens?: number
  cache_read_input_tokens?: number
  output_tokens?: number
}

export const CONTEXT_LIMIT = 1_000_000

export const contextTokensOf = (usage: UsageLike) =>
  (usage.input_tokens ?? 0) +
  (usage.cache_creation_input_tokens ?? 0) +
  (usage.cache_read_input_tokens ?? 0) +
  (usage.output_tokens ?? 0)

export const contextPercentOf = (usage: UsageLike) =>
  Math.min(100, (contextTokensOf(usage) / CONTEXT_LIMIT) * 100)

export const isPeakTime = (time: number) => {
  const date = new Date(time)
  const utc = date.getTime() + date.getTimezoneOffset() * 60000
  const beijing = new Date(utc + 8 * 3600000)
  const day = beijing.getDay()
  const hour = beijing.getHours()
  return day >= 1 && day <= 5 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18))
}

export const costOf = (usage: UsageLike) => {
  const peak = isPeakTime(Date.now())
  const hit = usage.cache_read_input_tokens ?? 0
  const miss = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)
  const out = usage.output_tokens ?? 0
  return (hit * (peak ? 0.04 : 0.02) + miss * (peak ? 2 : 1) + out * (peak ? 8 : 4)) / 1_000_000
}

/** 三个硬币叠起来的小图标（本轮用量入口）。 */
export const UsageCoinIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <ellipse cx="12" cy="6.5" rx="6" ry="2.5" />
    <path d="M6 6.5v4.2c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V6.5" />
    <path d="M6 10.7V15c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-4.3" />
    <path d="M6 15v3.2c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V15" />
  </svg>
)

/** 低余额时替代硬币的饭碗图标（按熊的手绘简化：鼓起来的饭、碗沿、碗身和一个小碗脚）。 */
export const UsageBowlIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M6.6 10.4c-.2-1.5.8-2.7 2.1-2.9.3-1.1 1.2-1.9 2.3-1.9.6-.7 1.8-.7 2.4 0 1.1 0 2 .8 2.3 1.9 1.3.2 2.3 1.4 2.1 2.9" />
    <path d="M4.2 10.6c3.6 1.6 12 1.6 15.6 0" />
    <path d="M5.3 11.3c.4 3.7 3.2 6.6 6.7 6.6s6.3-2.9 6.7-6.6" />
    <path d="M10.3 18.1c0 1.2.8 1.9 1.7 1.9s1.7-.7 1.7-1.9" />
    <path d="M10.8 7.6h.01M12.9 8.2h.01" />
  </svg>
)

/** 单条回答的用量明细（点该回答的硬币图标展开）。 */
export const UsageDetails = ({ usage }: { usage: UsageLike }) => {
  const contextTokens = contextTokensOf(usage)
  const peak = isPeakTime(Date.now())
  return (
    <div
      style={{
        margin: '0 0 12px',
        padding: '10px 12px',
        borderRadius: 10,
        border: '1px solid rgba(127, 127, 127, 0.28)',
        fontSize: 12,
        lineHeight: 1.7,
        maxWidth: 380,
        wordBreak: 'break-word',
      }}
    >
      <div>
        本轮输入：
        {(
          (usage.input_tokens ?? 0) +
          (usage.cache_creation_input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0)
        ).toLocaleString()}{' '}
        tokens
      </div>
      <div>· 缓存命中：{(usage.cache_read_input_tokens ?? 0).toLocaleString()}</div>
      <div>
        · 未命中：
        {((usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)).toLocaleString()}
      </div>
      <div>本轮输出：{(usage.output_tokens ?? 0).toLocaleString()} tokens</div>
      <div>
        估算费用：约 ¥{costOf(usage).toFixed(4)}（{peak ? '高峰' : '空闲'}时段价）
      </div>
      <div>
        本轮占比：{contextTokens.toLocaleString()} / 1,000,000（
        {((contextTokens / CONTEXT_LIMIT) * 100).toFixed(1)}%）
      </div>
      <div style={{ color: '#8a8f9c' }}>按 deepseek-flash 当前价目估算，不是账单。</div>
    </div>
  )
}
