const rub = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 })
const num = new Intl.NumberFormat('ru-RU')
const compact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 })

export const money = (v: number) => rub.format(v)
export const number = (v: number) => num.format(v)
export const moneyCompact = (v: number) => `${compact.format(v)} ₽`

/** Дата в формате ДД.ММ.ГГ. Строка разбирается как есть, без сдвига на часовой пояс браузера. */
export const date = (iso: string | null) => {
  const m = iso ? /^(\d{4})-(\d\d)-(\d\d)/.exec(iso) : null
  return m ? `${m[3]}.${m[2]}.${m[1].slice(2)}` : '—'
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
export const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-')
  return `${MONTHS[Number(m) - 1]} ${y.slice(2)}`
}

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few
  return many
}

export function ago(days: number | null) {
  if (days === null) return '—'
  if (days === 0) return 'в день выгрузки'  // давность считается от последней даты в выгрузках, а не от сегодняшнего числа
  if (days < 31) return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`
  const months = Math.round(days / 30)
  return `${months} ${plural(months, 'месяц', 'месяца', 'месяцев')} назад`
}

export const fullName = (p: { last_name: string; first_name: string }) => `${p.last_name} ${p.first_name}`

export const initials = (p: { last_name: string; first_name: string }) =>
  (p.first_name[0] ?? '') + (p.last_name[0] ?? '')

/** Бэкенд отдаёт время в UTC без зоны — помечаем явно, чтобы браузер показал местное. */
export const dateTime = (iso: string) =>
  new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z').toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit',
  }).replace(',', '')

/** Процент по-русски: десятичная запятая и неразрывный пробел перед знаком. */
export const percent = (fraction: number, digits = 0) =>
  `${(fraction * 100).toFixed(digits).replace('.', ',')}\u00a0%`

/** Дата через n дней в местном времени, в формате YYYY-MM-DD для полей и API. */
export const inDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE')
}
