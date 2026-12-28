import { useEffect } from 'react'
import { useTranslate } from '../i18n/index.js'
import { useTheme } from './theme.js'
import { useSettings } from '../services/settings.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from './viewport.js'
import {
  bindChatPersistence,
  ensureManualSession,
  initChat,
  retrySaveSessions,
  selectSession,
  useChatStore,
} from '../services/chat/store.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel, useSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import { ensureApiKey } from '../components/settings/settingsDialogState.js'
import { OFFICIAL_SIGNER_SHA256, readSignerSha256 } from '../utils/buildIdentity.js'
import { SettingsDialog } from '../components/settings/SettingsDialog.js'
import { Toast } from '../components/base/Toast.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { Button } from '../components/base/Button.js'
import { stopReadAloud, toggleReadAloud, describeReadAloudError } from '../services/speech/readAloud.js'
import {
  applyZoom,
  messageReadTextOf,
  messageTextOf,
  useAutoRead,
  useDisplay,
  useExtras,
  useTtsEngine,
} from '../services/chat/extras.js'
import { getVisibleMessages } from '../services/chat/branches.js'
import { maybeAutoBackup } from '../services/chat/autoBackup.js'
import { useBalance } from '../services/balance.js'
import { BalanceNotice } from '../components/session/BalanceNotice.js'
import { maybeAutoCompress } from '../services/chat/autoCompress.js'
import { rememberRound } from '../services/chat/mcp.js'
import { ContextNotice } from '../components/session/ContextNotice.js'
import { ExtrasOverlays } from '../components/session/ExtrasOverlays.js'
import { TextSelectionDialog } from '../components/messages/TextSelectionDialog.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { closeMobileSider, useMobileSider } from '../components/sider/mobileSiderState.js'
import { MobileSider, Sider } from '../components/sider/Sider.js'
import styles from './App.module.css'

export const App = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  // 移动端侧边栏以独立抽屉管理开合状态
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  const frameRef = useMobileViewport(isMobile)
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useChatStore((state) => state.activeId)
  const dim = useDisplay((state) => state.dim)
  const theme = useTheme()
  const voiceInputEnabled = useSettings((state) => state.voiceInputEnabled)

  usePreventPageScroll(isMobile)

  // Android 系统返回键/返回手势：先关最上层弹窗、面板或抽屉；都没有时才交回 Android 退出。
  // 不需要任何新权限，使用的是系统已有的 back 事件。
  useEffect(() => {
    const handleBack = () => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        return true
      }
      if (useExtras.getState().panel) {
        useExtras.getState().openPanel(null)
        return true
      }
      if (useSearchPanel.getState().entry) {
        closeSearchPanel()
        return true
      }
      if (useMobileSider.getState().open) {
        closeMobileSider()
        return true
      }
      return false
    }
    const bridge = window as unknown as { __dshHandleBack?: () => boolean }
    bridge.__dshHandleBack = handleBack
    return () => {
      delete bridge.__dshHandleBack
    }
  }, [])

  useEffect(() => {
    applyZoom(useDisplay.getState().zoom)
    const ttsBridge = (
      window as unknown as { AndroidTTS?: { setEngine?: (pkg: string) => void } }
    ).AndroidTTS
    const savedEngine = useTtsEngine.getState().enginePackage
    if (ttsBridge && typeof ttsBridge.setEngine === 'function' && savedEngine) {
      try {
        ttsBridge.setEngine(savedEngine)
      } catch {
        /* ignore */
      }
    }
  }, [])

  // 语音输入默认关闭；把开关同步给 Android 壳，关闭时壳会拒绝网页的麦克风请求。
  useEffect(() => {
    const uiBridge = (
      window as unknown as {
        AndroidUI?: { setVoiceInputEnabled?: (enabled: boolean) => void }
      }
    ).AndroidUI
    if (uiBridge && typeof uiBridge.setVoiceInputEnabled === 'function') {
      try {
        uiBridge.setVoiceInputEnabled(voiceInputEnabled)
      } catch {
        /* ignore */
      }
    }
  }, [voiceInputEnabled])

  // 自动备份：就绪后检查一次，之后每 30 分钟再检查（是否到间隔由 maybeAutoBackup 判断）
  useEffect(() => {
    if (!ready) {
      return
    }
    void maybeAutoBackup()
    const timer = setInterval(() => void maybeAutoBackup(), 30 * 60 * 1000)
    return () => clearInterval(timer)
  }, [ready])

  // 每条回答完成后刷新余额（只有回答才会扣钱）；低余额提醒由 BalanceNotice 和回答上的小饭碗显示
  useEffect(() => {
    if (!ready) {
      return
    }
    return useChatStore.subscribe((state, previous) => {
      if (state.importingHistory) {
        return
      }
      const finished = Object.keys(previous.streaming).some((id) => !state.streaming[id])
      if (finished) {
        void useBalance.getState().refresh()
      }
    })
  }, [ready])

  // 上下文自动压缩：回答完成后按设置检查（阈值/保留轮次留空 = 不自动压缩）
  useEffect(() => {
    if (!ready) {
      return
    }
    return useChatStore.subscribe((state, previous) => {
      if (state.importingHistory) {
        return
      }
      const finished = Object.keys(previous.streaming).filter((id) => !state.streaming[id])
      for (const id of finished) {
        void maybeAutoCompress(id).then((oldRoot) => {
          if (oldRoot) {
            showToast('已自动压缩上下文，生成「前情提要」', {
              label: '切回压缩前',
              run: () => {
                selectSession(id)
                useExtras.getState().requestFocus(id, oldRoot)
              },
            })
          }
        })
      }
    })
  }, [ready])

  // MCP 自动写入记忆：回答完成后把本轮问答 hold 进 Ombre（关掉/连不上时静默，不影响聊天）
  useEffect(() => {
    if (!ready) {
      return
    }
    return useChatStore.subscribe((state, previous) => {
      if (state.importingHistory) {
        return
      }
      const finished = Object.keys(previous.streaming).filter((id) => !state.streaming[id])
      for (const id of finished) {
        const session = state.sessionCache[id]
        if (!session) {
          continue
        }
        const path = getVisibleMessages(session)
        const assistant = path.at(-1)
        if (
          !assistant ||
          assistant.role !== 'assistant' ||
          assistant.summary ||
          assistant.status !== 'done' ||
          assistant.stopReason === 'refusal'
        ) {
          continue
        }
        const user = path.at(-2)
        if (!user || user.role !== 'user') {
          continue
        }
        void rememberRound(user.content ?? '', messageTextOf(assistant))
      }
    })
  }, [ready])

  // 自动朗读（所有会话模式）：任何会话的回复从「生成中」结束就朗读最后一条回答
  useEffect(() => {
    const seen = new Set<string>()
    return useChatStore.subscribe((state, previous) => {
      if (useAutoRead.getState().mode !== 'always' || state.importingHistory) {
        return
      }
      for (const id of Object.keys(previous.streaming)) {
        if (state.streaming[id]) {
          continue
        }
        const target = state.sessionCache[id]
        if (!target) {
          continue
        }
        const path = getVisibleMessages(target)
        const assistants = path.filter((message) => message.role === 'assistant')
        const lastAssistant = assistants[assistants.length - 1]
        if (
          !lastAssistant ||
          lastAssistant.status !== 'done' ||
          lastAssistant.stopReason === 'refusal' ||
          seen.has(lastAssistant.id)
        ) {
          continue
        }
        const text = messageReadTextOf(
          lastAssistant,
          useSettings.getState().readThinking
        )
        if (!text.trim()) {
          continue
        }
        seen.add(lastAssistant.id)
        toggleReadAloud(lastAssistant.id, text, (error) => showToast(describeReadAloudError(error)))
      }
    })
  }, [])

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  // 作者签名不匹配时提醒：这是防止二道贩子二次打包的软校验，不是不可绕过的 DRM。
  useEffect(() => {
    const signer = readSignerSha256()
    if (signer && signer !== OFFICIAL_SIGNER_SHA256) {
      showToast('这不是作者签名发布包，可能被二次打包；免费包别花钱买。')
    }
  }, [])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(bindChatPersistence, [])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 切换会话时停止朗读
  useEffect(stopReadAloud, [activeId])
  // 移动端选中会话、切换布局后收起抽屉
  useEffect(closeMobileSider, [activeId, isMobile])

  useEffect(() => {
    void initChat().then(() => ensureManualSession())
    // 首次打开先在设置里输入 API Key
    ensureApiKey()
  }, [])

  return (
    <>
      <div ref={frameRef} className={styles.frame}>
        {isMobile ? <MobileSider /> : siderCollapsed ? null : <Sider />}
        <main className={styles.main}>
          <BalanceNotice />
          <ContextNotice />
          {saveError ? (
            <div className={styles.saveError} role="alert">
              <span>{t('sessionSaveFailed')}</span>
              <Button
                variant="outlined"
                size="s"
                disabled={importingHistory}
                onClick={retrySaveSessions}
              >
                {t('retry')}
              </Button>
            </div>
          ) : null}
          <div className={styles.content}>
            {siderCollapsed ? <CollapsedSider /> : null}
            {!ready || (activeId !== null && !session) ? (
              <div className={styles.loadingView}>
                {isMobile ? <MobileHeader /> : null}
                <div className={styles.loadingState} role="status" aria-live="polite">
                  <span>
                    {(!ready ? initError : sessionLoadError)
                      ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                      : t('sessionLoading')}
                  </span>
                  {(!ready ? initError : sessionLoadError) ? (
                    <Button
                      variant="outlined"
                      size="m"
                      onClick={() => {
                        if (!ready) {
                          void initChat().then(() => ensureManualSession())
                        } else if (activeId !== null) {
                          selectSession(activeId)
                        }
                      }}
                    >
                      {t('retry')}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : session ? (
              <SessionView
                session={session}
                streaming={streaming}
                siderCollapsed={siderCollapsed}
              />
            ) : (
              <Welcome />
            )}
          </div>
        </main>
        <SearchPanel />
      </div>
      <SettingsDialog />
      <TextSelectionDialog />
      <Toast />
      <ExtrasOverlays />
      {theme === 'dark' && dim > 0 ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: '#000',
            opacity: dim,
            pointerEvents: 'none',
            zIndex: 5000,
          }}
        />
      ) : null}
    </>
  )
}
