/* Цвета и оформление графиков — одни и те же на всех экранах (значения повторяют токены index.css,
   потому что recharts принимает цвет строкой). Одна величина — чернилами, выделение — янтарным, поводы — цветами типов */

export const CHART = {
  series: '#284e74',      // одна величина: выручка, визиты
  seriesFill: 'rgba(40, 78, 116, 0.10)',
  highlight: '#81521e',   // выделенный столбец или точка
  grid: '#d5dfe8',
  cursor: '#bbcad7',
  tick: { fontSize: 12, fill: '#4e6071' },
  tooltip: { borderRadius: 0, border: '1px solid #bbcad7', fontSize: 13, color: '#182533' },
}

/* Шесть ступеней «чем больше, тем гуще чернила». Средние тона пропущены намеренно: на них ни тёмный,
   ни белый текст не дают 4,5:1 — четыре светлые ступени с тёмными цифрами, две тёмные с белыми */
const HEAT_STEPS = [0.06, 0.16, 0.28, 0.42, 0.74, 0.88]

/** Порядковая шкала для тепловой карты когорт: значение → одна из шести ступеней. */
export function heat(v: number | null, max: number) {
  if (v === null) return { background: 'transparent', color: '#4e6071' }
  const i = max > 0 ? Math.min(HEAT_STEPS.length - 1, Math.floor((v / max) * HEAT_STEPS.length)) : 0
  return { background: `rgba(40, 78, 116, ${HEAT_STEPS[i]})`, color: i >= 4 ? '#fff' : '#182533' }
}

/** Сегменты по поведению: «держим» — густые чернила, по мере ослабления связи светлее; «остывают» — янтарь,
    «потерянные» — красный, как просрочка. Порядок совпадает с порядком сегментов на экране. */
export const BEHAVIOR_TONES: Record<string, string> = {
  loyal: '#284e74', growing: '#4d4766', new: '#7b7592', cooling: '#b0700f', episodic: '#a7a2b6', lost: '#c42b1c', casual: '#d4d0de',
}

/** Нулевое значение остаётся на поверхности таблицы. Незакрытый месяц рисуется отдельно. */
export function cohortHeat(value: number) {
  const share = Math.max(0, Math.min(1, value)) * 30
  return `color-mix(in srgb, var(--series-volume) ${share}%, var(--card))`
}
