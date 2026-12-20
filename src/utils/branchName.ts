/** 分支路径名折叠：按字符预算计算（小分支按钮/下拉用）。 */
export const middleEllipsis = (text: string, max: number): string => {
  if (text.length <= max) {
    return text
  }
  if (max <= 1) {
    return '…'
  }
  const keep = max - 1
  const head = Math.ceil(keep / 2)
  const tail = keep - head
  return text.slice(0, head) + '…' + (tail > 0 ? text.slice(-tail) : '')
}

/**
 * 长路径折叠：优先保留最细支名；有余量把每个前缀缩成前两个字；再不够就让叶支
 * 完整保留、只从整串前半截掉，做中段省略。空间实在放不下叶支时，才整串中间省略。
 */
export const foldBranchName = (name: string, max = 16): string => {
  if (name.length <= max) {
    return name
  }
  const parts = name.split('-')
  if (parts.length > 1) {
    const leaf = parts[parts.length - 1]
    const shortenedPrefixes = parts.slice(0, -1).map((part) => part.slice(0, 2))
    const shortened = [...shortenedPrefixes, leaf].join('-')
    if (shortened.length <= max) {
      return shortened
    }
    if (leaf.length + 1 <= max) {
      const headRoom = max - leaf.length - 1
      const head = parts.slice(0, -1).join('-').slice(0, headRoom)
      return (head ? head + '…' : '…') + leaf
    }
  }
  return middleEllipsis(name, max)
}

/** 按实际像素宽度折叠当前支名称；measure 用与界面相同的字体测量文本宽度。 */
export const foldBranchNameToWidth = (
  name: string,
  maxWidth: number,
  measure: (text: string) => number
): string => {
  if (!name || maxWidth <= 0) {
    return ''
  }
  if (measure(name) <= maxWidth) {
    return name
  }
  const parts = name.split('-')
  if (parts.length > 1) {
    const leaf = parts[parts.length - 1]
    const shortened = [...parts.slice(0, -1).map((part) => part.slice(0, 2)), leaf].join('-')
    if (measure(shortened) <= maxWidth) {
      return shortened
    }
    const ellipsisWidth = measure('…')
    if (leaf && measure(leaf) + ellipsisWidth <= maxWidth) {
      const prefixText = parts.slice(0, -1).join('-')
      const room = maxWidth - measure(leaf) - ellipsisWidth
      let low = 0
      let high = prefixText.length
      while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        if (measure(prefixText.slice(0, mid)) <= room) {
          low = mid
        } else {
          high = mid - 1
        }
      }
      const head = low > 0 ? prefixText.slice(0, low) : ''
      return (head ? head + '…' : '…') + leaf
    }
  }
  // 叶支本身都放不下，或本来就只有一段：整串中段省略，尽量保留头和尾。
  let low = 0
  let high = name.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    const head = Math.ceil(mid / 2)
    const tail = Math.floor(mid / 2)
    const candidate = name.slice(0, head) + '…' + (tail > 0 ? name.slice(-tail) : '')
    if (measure(candidate) <= maxWidth) {
      low = mid
    } else {
      high = mid - 1
    }
  }
  const head = Math.ceil(low / 2)
  const tail = Math.floor(low / 2)
  return name.slice(0, head) + '…' + (tail > 0 ? name.slice(-tail) : '')
}
