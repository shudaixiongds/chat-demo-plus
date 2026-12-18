import { copyText } from './clipboard.js'

/** Intent binder 对超长文本不友好；超过这个长度改为复制，由用户自行粘贴分享。 */
export const MAX_SHARE_CHARS = 100_000

export type ShareResult = 'shared' | 'copied' | 'failed'

type AndroidUiShare = {
  shareText?: (value: string) => boolean
}

/** 只分享纯文本：优先 Android 系统 Chooser；浏览器或失败时降级为复制。 */
export const shareText = async (text: string): Promise<ShareResult> => {
  if (!text) {
    return 'failed'
  }
  if (text.length > MAX_SHARE_CHARS) {
    return (await copyText(text)) ? 'copied' : 'failed'
  }

  const bridge = (window as unknown as { AndroidUI?: AndroidUiShare }).AndroidUI
  if (bridge?.shareText) {
    try {
      if (bridge.shareText(text) !== false) {
        return 'shared'
      }
    } catch {
      // 落回复制。
    }
  }

  return (await copyText(text)) ? 'copied' : 'failed'
}
