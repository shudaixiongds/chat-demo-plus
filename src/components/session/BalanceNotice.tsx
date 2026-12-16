import { isLowBalance, useBalance } from '../../services/balance.js'
import styles from './BalanceNotice.module.css'

const TOP_UP_URL = 'https://platform.deepseek.com/top_up'

/** 余额低于提醒值时在顶部弹一次；叉掉后本次低余额期间不再提示，改为最后一条回答的小饭碗。 */
export const BalanceNotice = () => {
  const value = useBalance((state) => state.value)
  const warn = useBalance((state) => state.warn)
  const dismissed = useBalance((state) => state.dismissed)
  const dismiss = useBalance((state) => state.dismiss)
  if (value === null || !isLowBalance({ value, warn }) || dismissed) {
    return null
  }
  return (
    <div className={styles.notice} role="status">
      <span className={styles.text}>
        账户余额 ¥{value.toFixed(2)}，低于提醒值 ¥{warn}
      </span>
      <a className={styles.link} href={TOP_UP_URL} target="_blank" rel="noreferrer">
        去充值
      </a>
      <button
        type="button"
        className={styles.close}
        aria-label="关闭提醒"
        title="关闭提醒：之后最后一条回答的硬币会变成一碗饭，余额回到提醒值以上再变回来"
        onClick={dismiss}
      >
        ×
      </button>
    </div>
  )
}
