const reportRubles = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2,
})
const reportRate = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 2 })

export const reportMoney = (value: number) => reportRubles.format(value)
export const reportPercent = (value: number | null) => value === null ? '—' : reportRate.format(value)

const behaviorColors: Record<string, string> = {
  loyal: 'var(--series-positive)',
  growing: 'var(--series-primary)',
  new: 'var(--series-blue)',
  cooling: 'var(--series-ochre)',
  episodic: 'var(--series-neutral)',
  lost: 'var(--series-danger)',
  casual: 'var(--series-neutral)',
}

export const behaviorColor = (code: string) => behaviorColors[code] ?? 'var(--series-neutral)'
