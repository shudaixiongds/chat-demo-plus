import { useSyncExternalStore } from 'react'
import { useSettings, type ThemePreference } from '../services/settings.js'

export type Theme = 'light' | 'dark'

const query = window.matchMedia('(prefers-color-scheme: dark)')

/**
 * Android 壳固定使用浅色 Activity 主题时，WebView 的 prefers-color-scheme 会一直报 light；
 * 壳通过桥把系统的 uiMode 传进来，并在配置变化时派发事件通知网页。
 */
type ThemeBridge = {
  getSystemTheme?: () => string
  setSystemBars?: (theme: string, color: string) => void
}

const SYSTEM_THEME_EVENT = 'dsh-system-theme-changed'

const getHostSystemTheme = (): Theme | null => {
  const bridge = (window as unknown as { AndroidUI?: ThemeBridge }).AndroidUI
  if (!bridge || typeof bridge.getSystemTheme !== 'function') {
    return null
  }
  try {
    return bridge.getSystemTheme() === 'dark' ? 'dark' : 'light'
  } catch {
    return null
  }
}

const subscribeOsTheme = (listener: () => void) => {
  query.addEventListener('change', listener)
  window.addEventListener(SYSTEM_THEME_EVENT, listener)
  return () => {
    query.removeEventListener('change', listener)
    window.removeEventListener(SYSTEM_THEME_EVENT, listener)
  }
}

const getOsTheme = (): Theme => getHostSystemTheme() ?? (query.matches ? 'dark' : 'light')

const resolveTheme = (preference: ThemePreference, osTheme: Theme): Theme =>
  preference === 'system' ? osTheme : preference

/** 当前实际生效的深浅色：手动选择优先，「跟随系统」时取系统设置 */
export const useTheme = (): Theme => {
  const preference = useSettings((state) => state.themePreference)
  const osTheme = useSyncExternalStore(subscribeOsTheme, getOsTheme)
  return resolveTheme(preference, osTheme)
}

/** 把 CSS 的 rgb()/rgba() 转成 Android Color.parseColor 能接收的 #RRGGBB；认不出时返回空串。 */
const cssColorToHex = (color: string): string => {
  const match = color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*[\d.]+)?\)$/)
  if (!match) {
    return ''
  }
  return (
    '#' +
    match
      .slice(1, 4)
      .map((part) => Math.max(0, Math.min(255, Number(part))).toString(16).padStart(2, '0'))
      .join('')
  )
}

/** 同步 APK 的状态栏/导航栏颜色与图标明暗。浏览器里没有 AndroidUI 桥，直接跳过。 */
const syncSystemBars = (backgroundColor: string) => {
  const bridge = (window as unknown as { AndroidUI?: ThemeBridge }).AndroidUI
  if (!bridge || typeof bridge.setSystemBars !== 'function') {
    return
  }
  const theme = document.body.classList.contains('dark') ? 'dark' : 'light'
  try {
    bridge.setSystemBars(theme, cssColorToHex(backgroundColor))
  } catch {
    /* 忽略桥异常 */
  }
}

const syncPageBackground = () => {
  const backgroundColor = getComputedStyle(document.body).backgroundColor
  document.documentElement.style.backgroundColor = backgroundColor
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', backgroundColor)
  syncSystemBars(backgroundColor)
}

/** 同步页面主题、根画布背景和支持 theme-color 的浏览器栏。 */
const applyTheme = (theme: Theme) => {
  const body = document.body
  // 主题切换帧禁用过渡，使页面颜色同步更新
  body.classList.add('change-theme')
  body.classList.toggle('dark', theme === 'dark')
  body.classList.toggle('light', theme === 'light')
  if (theme === 'dark') {
    body.setAttribute('data-ds-dark-theme', 'dark')
  } else {
    body.removeAttribute('data-ds-dark-theme')
  }
  document.documentElement.style.colorScheme = theme
  // 首次背景色同步在样式表加载完成后执行，适配 WebKit 的 defer 脚本执行顺序。
  if (document.readyState === 'complete') {
    syncPageBackground()
  }
  setTimeout(() => {
    body.classList.remove('change-theme')
  }, 0)
}

let appliedTheme: Theme | null = null

const syncTheme = () => {
  const theme = resolveTheme(useSettings.getState().themePreference, getOsTheme())
  if (theme !== appliedTheme) {
    appliedTheme = theme
    applyTheme(theme)
  }
}

/** 首屏渲染前同步应用一次，之后随主题设置与系统深浅色变化更新 */
export const setupTheme = () => {
  syncTheme()
  if (document.readyState !== 'complete') {
    window.addEventListener('load', syncPageBackground, { once: true })
  }
  query.addEventListener('change', syncTheme)
  window.addEventListener(SYSTEM_THEME_EVENT, syncTheme)
  useSettings.subscribe(syncTheme)
}
