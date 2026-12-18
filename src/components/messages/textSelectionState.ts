import { create } from 'zustand'

/** 当前打开的选择文本内容；null 表示未打开。 */
type TextSelectionState = {
  text: string | null
  open: (text: string) => void
  close: () => void
}

export const useTextSelection = create<TextSelectionState>((set) => ({
  text: null,
  open: (text) => set({ text }),
  close: () => set({ text: null }),
}))
