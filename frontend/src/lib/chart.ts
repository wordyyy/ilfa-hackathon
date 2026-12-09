/* Цвета и оформление графиков — одни и те же на всех экранах (значения повторяют токены index.css,
   потому что recharts принимает цвет строкой). Одна величина — чернилами, выделение — фиолетовым, поводы — цветами типов */

export const CHART = {
  series: '#2b2540',      // одна величина: выручка, визиты
  seriesFill: 'rgba(43, 37, 64, 0.10)',
  highlight: '#5f3dc4',   // выделенный столбец или точка
  grid: '#e1dee8',
  cursor: '#cdc9d6',
  tick: { fontSize: 12, fill: '#6a6479' },
  tooltip: { borderRadius: 0, border: '1px solid #cdc9d6', fontSize: 13, color: '#1c1826' },
}

/* Шесть ступеней «чем больше, тем гуще чернила». Средние тона пропущены намеренно: на них ни тёмный,
   ни белый текст не дают 4,5:1 — четыре светлые ступени с тёмными цифрами, две тёмные с белыми */
const HEAT_STEPS = [0.06, 0.16, 0.28, 0.42, 0.74, 0.88]

/** Порядковая шкала для тепловой карты когорт: значение → одна из шести ступеней. */
export function heat(v: number | null, max: number) {
  if (v === null) return { background: 'transparent', color: '#6a6479' }
  const i = max > 0 ? Math.min(HEAT_STEPS.length - 1, Math.floor((v / max) * HEAT_STEPS.length)) : 0
  return { background: `rgba(43, 37, 64, ${HEAT_STEPS[i]})`, color: i >= 4 ? '#fff' : '#1c1826' }
}

/** Сегменты по поведению: «держим» — густые чернила, по мере ослабления связи светлее; «остывают» — янтарь,
    «потерянные» — красный, как просрочка. Порядок совпадает с порядком сегментов на экране. */
export const BEHAVIOR_TONES: Record<string, string> = {
  loyal: '#2b2540', growing: '#4d4766', new: '#7b7592', cooling: '#b0700f', episodic: '#a7a2b6', lost: '#c42b1c', casual: '#d4d0de',
}
