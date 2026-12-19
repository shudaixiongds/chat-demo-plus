import { useEffect } from 'react'
import { create } from 'zustand'

/** 正在气泡内编辑的消息计数；>0 时隐藏底部输入区，退出编辑后恢复草稿。 */
type InlineEditState = {
  count: number
  begin: () => void
  end: () => void
}

export const useInlineEdit = create<InlineEditState>((set) => ({
  count: 0,
  begin: () => set((state) => ({ count: state.count + 1 })),
  end: () => set((state) => ({ count: Math.max(0, state.count - 1) })),
}))

/** 组件进入/退出气泡编辑时同步全局状态。 */
export const useInlineEditMarker = (editing: boolean) => {
  useEffect(() => {
    if (!editing) {
      return
    }
    useInlineEdit.getState().begin()
    return () => useInlineEdit.getState().end()
  }, [editing])
}
