import { create } from 'zustand'
import type { TtsVoice } from './api/speech.js'
import { normalizeLocation, type UserLocation } from './location.js'

export type Locale = 'zh-CN' | 'en-US'

/** 超长粘贴自动转 TXT 附件的固定阈值（字符数；不开放给用户改）。 */
export const LONG_PASTE_TXT_THRESHOLD = 4000

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

/** 本机设置，存 localStorage：API Key、语言、主题、位置、朗读音色、朗读含思考、语音输入开关、深度思考与智能搜索开关、侧边栏收起状态 */
type Settings = {
  apiKey: string | null
  locale: Locale
  themePreference: ThemePreference
  location: UserLocation | null
  ttsVoice: TtsVoice
  /** 朗读时连思考一起读：默认关闭；自动朗读和单条朗读共用。 */
  readThinking: boolean
  /** 语音转文字：默认关闭；关闭时不请求/使用麦克风 */
  voiceInputEnabled: boolean
  /** 超长粘贴转 TXT 附件：默认关闭 */
  longPasteToTxt: boolean
  /** 长按消息的复制键打开选择文本层；默认开启，可在设置里关闭。 */
  longPressSelect: boolean
  /** 聊天区背景图（压缩后的 JPEG data URL）；null 表示默认纯色。 */
  chatBackground: string | null
  /** 聊天背景遮罩暗度 0 到 100；默认 35。 */
  chatBackgroundDim: number
  thinking: boolean
  search: boolean
  siderCollapsed: boolean
}

const KEYS = {
  apiKey: 'chat-demo:api-key',
  locale: 'chat-demo:locale',
  location: 'chat-demo:location',
  themePreference: 'chat-demo:theme-preference',
  ttsVoice: 'chat-demo:tts-voice',
  readThinking: 'chat-demo:read-thinking',
  voiceInputEnabled: 'chat-demo:voice-input-enabled',
  longPasteToTxt: 'chat-demo:long-paste-to-txt',
  longPressSelect: 'chat-demo:long-press-select',
  chatBackground: 'chat-demo:chat-background',
  chatBackgroundDim: 'chat-demo:chat-background-dim',
  thinking: 'chat-demo:thinking',
  search: 'chat-demo:search',
  siderCollapsed: 'chat-demo:sider-collapsed',
} as const

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** 未保存过时使用服务端默认音色 stella（海星） */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella')

export const useSettings = create<Settings>(() => ({
  apiKey: read(KEYS.apiKey),
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  readThinking: read(KEYS.readThinking) === 'true',
  voiceInputEnabled: read(KEYS.voiceInputEnabled) === 'true',
  longPasteToTxt: read(KEYS.longPasteToTxt) === 'true',
  longPressSelect: read(KEYS.longPressSelect) !== 'false',
  chatBackground: read(KEYS.chatBackground) || null,
  chatBackgroundDim: (() => {
    const value = Number(read(KEYS.chatBackgroundDim))
    return Number.isFinite(value) && value >= 0 && value <= 100 ? value : 35
  })(),
  thinking: read(KEYS.thinking) === 'true',
  search: read(KEYS.search) === 'true',
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
}))

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setTtsVoice = (ttsVoice: TtsVoice) => {
  write(KEYS.ttsVoice, ttsVoice)
  useSettings.setState({ ttsVoice })
}

export const setReadThinking = (readThinking: boolean) => {
  write(KEYS.readThinking, String(readThinking))
  useSettings.setState({ readThinking })
}

export const setVoiceInputEnabled = (voiceInputEnabled: boolean) => {
  write(KEYS.voiceInputEnabled, String(voiceInputEnabled))
  useSettings.setState({ voiceInputEnabled })
}

export const setLongPasteToTxt = (longPasteToTxt: boolean) => {
  write(KEYS.longPasteToTxt, String(longPasteToTxt))
  useSettings.setState({ longPasteToTxt })
}

export const setLongPressSelect = (longPressSelect: boolean) => {
  write(KEYS.longPressSelect, String(longPressSelect))
  useSettings.setState({ longPressSelect })
}

export const setChatBackground = (chatBackground: string | null) => {
  write(KEYS.chatBackground, chatBackground)
  useSettings.setState({ chatBackground })
}

export const setChatBackgroundDim = (chatBackgroundDim: number) => {
  const next = Math.min(100, Math.max(0, Math.round(chatBackgroundDim)))
  write(KEYS.chatBackgroundDim, String(next))
  useSettings.setState({ chatBackgroundDim: next })
}

export const setApiKey = (apiKey: string | null) => {
  write(KEYS.apiKey, apiKey)
  useSettings.setState({ apiKey })
}

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}
