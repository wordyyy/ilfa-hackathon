// Ссылки «открыть чат по номеру» и копирование текста: менеджер пишет пациенту со своего аккаунта

/** +79161234567 → 79161234567: так номер ждут ссылки WhatsApp и Telegram */
const digits = (phone: string) => phone.replace(/\D/g, '')

export function phoneLink(app: 'whatsapp' | 'telegram', phone: string, text?: string) {
  if (app === 'whatsapp') return `https://wa.me/${digits(phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`
  return `https://t.me/+${digits(phone)}`  // Telegram не умеет подставлять текст в чат по номеру — его копируем
}

/** У MAX нет ссылки на чат по номеру: открываем веб-версию, пациента менеджер находит по номеру сам */
export const MAX_WEB = 'https://web.max.ru'

/** Синхронное копирование: работает прямо в обработчике клика, до открытия нового окна */
export function copyNow(text: string) {
  const focused = document.activeElement as HTMLElement | null
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  try {
    area.select()
    return document.execCommand('copy')
  } catch {
    return false  // не вышло — интерфейс попросит скопировать вручную
  } finally {
    area.remove()
    focused?.focus()  // возвращаем фокус туда, где работал менеджер
  }
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Clipboard API недоступен (http не на localhost, запрет браузера) — пробуем старый способ через выделение
  }
  return copyNow(text)
}
