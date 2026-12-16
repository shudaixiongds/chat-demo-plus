import { useAutoRead, useExtras } from '../../services/chat/extras.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { IconButton } from '../base/IconButton.js'
import { IconSearchOutline16 } from '../base/icons.js'

export const IconTree = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="5" r="2.4" />
    <circle cx="6" cy="19" r="2.4" />
    <circle cx="18" cy="19" r="2.4" />
    <path d="M12 7.4v4.1M12 11.5H6v5.1M12 11.5h6v5.1" />
  </svg>
)

export const IconStar = ({ filled = false }: { filled?: boolean }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinejoin="round"
  >
    <path d="M12 3.2l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17.1 6.6 20l1-6.1L3.2 9.6l6.1-.9z" />
  </svg>
)

const IconSpeaker = ({ on }: { on: boolean }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z" />
    {on ? (
      <>
        <path d="M15.5 8.5a5 5 0 010 7" />
        <path d="M18 6a8.5 8.5 0 010 12" />
      </>
    ) : (
      <path d="M16 9l5 6M21 9l-5 6" />
    )}
  </svg>
)

/** 顶栏/工具栏小图标：搜索本对话、分支树、自动朗读新回复（开/关）。 */
export const ExtrasIcons = ({ size = 'xs' }: { size?: 'xs' | 'm' | 'xl' }) => {
  const autoReadMode = useAutoRead((state) => state.mode)
  const setAutoReadMode = useAutoRead((state) => state.setMode)
  const autoRead = autoReadMode !== 'off'
  return (
    <>
      <IconButton
        size={size}
        tone="primary"
        tooltip="搜索本对话（本会话所有分支）"
        tooltipPlacement="bottom"
        icon={<IconSearchOutline16 />}
        onClick={() => useExtras.getState().openPanel('search-session')}
      />
      <IconButton
        size={size}
        tone="primary"
        tooltip="分支树"
        tooltipPlacement="bottom"
        icon={<IconTree />}
        onClick={() => useExtras.getState().openPanel('tree')}
      />
      <IconButton
        size={size}
        tone={autoRead ? 'primary' : 'tertiary'}
        tooltip={
          autoRead
            ? `自动朗读：${autoReadMode === 'always' ? '所有会话' : '仅当前会话'}（点按关闭）`
            : '自动朗读：关（点按开启）'
        }
        tooltipPlacement="bottom"
        icon={<IconSpeaker on={autoRead} />}
        onClick={() => {
          if (autoRead) {
            stopReadAloud()
            setAutoReadMode('off')
          } else {
            setAutoReadMode('session')
          }
        }}
      />
    </>
  )
}
