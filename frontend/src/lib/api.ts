export type Sex = 'M' | 'F' | null

export class AuthError extends Error {}
export interface User { id: number; login: string; name: string; role: 'admin' | 'manager'; role_title: string }

export interface PatientRow {
  id: number
  last_name: string
  first_name: string
  sex: Sex
  phone: string | null
  visits: number
  first_visit: string
  last_visit: string
  days_since_last: number
  ltv: number
}

export type PatientStatus = 'active' | 'cooling' | 'lost'
export interface PatientList {
  total: number
  as_of: string
  statuses: Record<PatientStatus, number>
  items: PatientRow[]
}

export interface VisitItem {
  service: string
  doctor: string | null
  qty: number
  price: number
  amount: number
}

export interface Visit {
  id: number
  number: number
  date: string
  author: string | null
  comment: string | null
  total: number
  items: VisitItem[]
}

export interface PatientCard {
  id: number
  last_name: string
  first_name: string
  sex: Sex
  phone: string | null
  marketing_consent: boolean
  note: string | null
  ltv: number
  visits_count: number
  first_visit: string | null
  last_visit: string | null
  days_since_last: number | null
  doctors: string[]
  visits: Visit[]
}

export interface Summary {
  as_of: string
  patients: number
  visits: number
  revenue: number
  by_month: { month: string; visits: number; revenue: number }[]
  top_services: { service: string; count: number; revenue: number }[]
  doctors: { doctor: string; visits: number; revenue: number }[]
}

export interface ImportReport {
  files: number
  created: number
  updated: number
  new_patients: number
  errors: { file: string; error: string }[]
}

export interface SegmentInfo { code: string; title: string; description: string; count: number; avg_ltv: number }
export interface Segments { total: number; as_of: string; segments: SegmentInfo[] }

export type QueueSort = 'priority' | 'deadline' | 'last_contact'

export interface QueueItem {
  patient_id: number; last_name: string; first_name: string; sex: Sex; phone: string | null
  marketing_consent: boolean; segment: string; segment_title: string; reason: string; other_segments: string[]
  status: 'ready' | 'needs_review' | 'no_template'
  primary_segment: string | null
  priority: number; days_since_last: number; ltv: number; visits: number; is_child: boolean
  service: string | null; event_date: string | null; event_days: number | null; due_date: string | null
  last_contact: { date: string; channel: Channel; outcome: Outcome | null } | null
  last_visit?: string | null; last_contact_at?: string | null; task_due_date?: string | null; overdue?: boolean
}
export interface QueuePage { total: number; ready_total: number; restricted_total: number; as_of: string; items: QueueItem[] }

export interface Recommendation {
  template_id: number; title: string; segment: string; segment_title: string; score: number; reason: string; text: string
}
export interface VisitEvidence {
  visit_number: string | null
  visit_date: string | null
  service?: string | null
  doctor?: string | null
  due_date?: string | null
}
export interface Recommendations {
  status: QueueItem['status'] | 'no_outreach'
  primary_segment: string | null
  review_reason: string | null
  review_evidence?: VisitEvidence[]
  review_key: string | null  // отпечаток сверки: «Сверено» снимает ровно её
  last_resolution: { reason: string; created_at: string; user_name: string | null } | null
  segments: {
    code: string
    title: string
    reason: string
    evidence?: VisitEvidence[]
    sources?: ('rules' | 'kev-4b')[]
  }[]
  recommendations: Recommendation[]
}

// Все каналы — менеджер пишет пациенту со своего аккаунта; CRM открывает чат и отмечает отправку
export type Channel = 'manual' | 'whatsapp' | 'telegram_link' | 'max_link'
export const CHANNEL_TITLES: Record<Channel, string> = {
  manual: 'Вручную', whatsapp: 'WhatsApp', telegram_link: 'Telegram', max_link: 'MAX',
}
export interface Communication {
  id: number; patient_id: number; template_id: number | null; template_title: string | null
  segment: string | null; segment_title: string | null; channel: Channel; text: string
  status: 'sent' | 'failed'; error: string | null; created_at: string
  user_name: string | null; user_id: number | null; patient_name?: string; returned?: boolean
  outcome: Outcome | null; outcome_at: string | null; duplicate?: boolean
}
export interface Today {
  date: string; tasks_overdue: number; tasks_today: number; ready: number; sent_today: number; booked_today: number
  top: { patient_id: number; last_name: string; first_name: string; segment: string; segment_title: string; reason: string; ltv: number
    service: string | null; event_date: string | null; days_since_last: number; is_child: boolean }[]
}
export interface Analytics {
  as_of: string; first_date: string | null; start_month: string | null
  kpi: { patients: number; repeat_share: number | null; one_visit_share: number | null; repeat_revenue_share: number | null
    median_days_to_second: number | null; returned_90: number | null; returned_paid_90: number | null; returned_90_judged: number }
  cohorts: { month: string; patients: number; retention: (number | null)[] }[]
  rfm: { code: string; title: string; description: string; action: string; offer: string; patients: number; share: number | null
    revenue: number; revenue_share: number | null; avg_ltv: number }[]
  entry: { category: string; title: string; patients: number; returned: number | null; judged: number; avg_ltv: number }[]
  weekdays: { weekday: string; visits: number; revenue: number }[]
}
export type SegmentKind = 'behavior' | 'reason' | 'link'
export interface SegmentSummary {
  code: string; title: string; description: string; action?: string; offer?: string
  patients: number; share: number | null; revenue_share: number | null; avg_ltv: number; reachable: number
  base?: number; happened?: number; rate?: number | null  // для связок услуг: сколько пришли на вторую услугу
}
export interface SegmentCatalog { as_of: string; reason_as_of?: string; patients: number; behavior: SegmentSummary[]; reasons: SegmentSummary[]; links: SegmentSummary[] }
export interface DoctorRow {
  doctor: string; group: string; patients: number; base: number; returned: number; rate: number | null; avg_check: number; reliable: boolean
}
export interface DoctorGroup { code: string; title: string; parent: string | null; doctors: number; rated: number; rate: number | null; best: string | null }
export interface DoctorStats { as_of: string; window: number; min_base: number; groups: DoctorGroup[]; rows: DoctorRow[] }
export interface SegmentPatient {
  id: number; last_name: string; first_name: string; phone: string | null; consent: boolean
  visits: number; last_visit: string; days_since_last: number; ltv: number; behavior: string; reason: string | null
}
export interface SegmentPatients { total: number; items: SegmentPatient[]; segment: { kind: SegmentKind; code: string; title: string } }
export interface StaffUser { id: number; login: string; name: string; role: 'admin' | 'manager'; role_title: string; active: boolean }
export type StaffPatch = Partial<{ name: string; role: 'admin' | 'manager'; active: boolean; password: string }>

export type Outcome = 'no_answer' | 'callback' | 'booked' | 'declined'
export const OUTCOMES: Record<Outcome, string> = { no_answer: 'Не дозвонился', callback: 'Перезвонить', booked: 'Записался', declined: 'Отказался' }
export interface Journal { total: number; stats: { sent: number; failed: number; contacted: number; returned: number; booked: number; conversion: number }; items: Communication[] }

export interface ResultsGroup { contacted: number; booked: number; returned: number; revenue: number; booked_rate: number; conversion: number }
export interface Results {
  days: 7 | 30 | null; since: string | null; visits_as_of: string
  totals: ResultsGroup & { messages: number }
  outcomes: Record<Outcome | 'none', number>
  by_segment: (ResultsGroup & { code: string | null; title: string; assumed: number | null })[]
  by_manager: (ResultsGroup & { user_id: number | null; name: string; messages: number })[]
}

export interface Template { id: number; code: string | null; title: string; segment: string; audience: string; body: string; active: boolean }
export type TemplateInput = Omit<Template, 'id' | 'code'>

export interface Meta {
  segments: { code: string; title: string; description: string }[]
  audiences: { code: string; title: string }[]
  placeholders: { key: string; title: string }[]
}

export interface Task {
  id: number; patient_id: number; patient_name: string; title: string; due_date: string
  done: boolean; done_at: string | null; created_at: string; author: string | null; overdue: boolean
  due_today?: boolean
  contact?: { id: number; channel: Channel; outcome: Outcome | null; created_at: string } | null
  duplicate?: boolean  // такая же задача уже была поставлена только что — вернули её
  source: { date: string; outcome: Outcome | null; channel: Channel } | null  // контакт, итог которого поставил задачу
}

/** Что обновить после изменения задачи: списки задач, счётчик, очередь (задача может отложить контакт). */
export const TASK_KEYS = ['tasks', 'task-summary', 'patient-tasks', 'queue', 'segments', 'today']

/** Что обновить после отметки отправки или итога контакта: историю, журнал, очередь и задачи. */
export const CONTACT_KEYS = [...TASK_KEYS, 'communications', 'journal', 'next', 'results']

export interface EconomicsSegment { code: string; title: string; count: number; avg_check: number; conversion: number }
export interface EconomicsAssumptions { minutes_per_contact: number; hourly_cost: number; fixed_cost: number; margin: number }
export interface Economics { as_of: string; monthly_revenue: number; assumptions: EconomicsAssumptions; segments: EconomicsSegment[] }

type Params = Record<string, string | number | boolean | null | undefined>
const qs = (params: Params) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const detail = Array.isArray(body.detail) ? body.detail.map((d: { msg: string }) => d.msg).join('; ') : body.detail
    const message = detail ?? `Ошибка ${res.status}`
    throw res.status === 401 ? new AuthError(message) : new Error(message)
  }
  return res.status === 204 ? (undefined as T) : res.json()
}

const send = <T>(url: string, method: string, body?: unknown) =>
  request<T>(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

export const api = {
  me: () => request<User>('/api/auth/me'),
  login: (login: string, password: string) => send<User>('/api/auth/login', 'POST', { login, password }),
  logout: () => send<{ ok: boolean }>('/api/auth/logout', 'POST'),
  summary: () => request<Summary>('/api/stats/summary'),
  meta: () => request<Meta>('/api/meta'),
  patients: (params: Params) => request<PatientList>('/api/patients?' + qs(params)),
  patient: (id: number | string) => request<PatientCard>(`/api/patients/${id}`),
  updatePatient: (id: number, body: { phone: string; marketing_consent: boolean; note: string }) =>
    send<PatientCard>(`/api/patients/${id}`, 'PATCH', body),
  segments: () => request<Segments>('/api/segments'),
  queue: (params: Params) => request<QueuePage>('/api/queue?' + qs(params)),
  queueExportUrl: (params: Params) => '/api/queue/export?' + qs(params),
  recommendations: (id: number) => request<Recommendations>(`/api/patients/${id}/recommendations`),
  resolveReview: (id: number, key: string) => send<{ ok: boolean }>(`/api/patients/${id}/review/resolve`, 'POST', { key }),
  patientCommunications: (id: number) => request<Communication[]>(`/api/patients/${id}/communications`),
  sendCommunication: (id: number, body: { template_id: number | null; segment: string | null; channel: Channel; text: string }) =>
    send<Communication>(`/api/patients/${id}/communications`, 'POST', body),
  undoCommunication: (id: number) => send<void>(`/api/communications/${id}`, 'DELETE'),
  setOutcome: (id: number, outcome: Outcome, callback_date?: string) =>
    send<Communication>(`/api/communications/${id}/outcome`, 'PUT', { outcome, callback_date }),
  nextPatient: (params: Params) => request<{ patient_id: number | null; order_anchor: string | null }>('/api/queue/next?' + qs(params)),
  today: () => request<Today>('/api/today'),
  analytics: () => request<Analytics>('/api/analytics'),
  segmentCatalog: () => request<SegmentCatalog>('/api/segments/catalog'),
  doctors: () => request<DoctorStats>('/api/doctors'),
  segmentPatients: (kind: SegmentKind, code: string, params: Params) =>
    request<SegmentPatients>(`/api/segments/${kind}/${encodeURIComponent(code)}/patients?` + qs(params)),
  segmentExportUrl: (kind: SegmentKind, code: string, params: Params) =>
    `/api/segments/${kind}/${encodeURIComponent(code)}/export?` + qs(params),
  users: () => request<StaffUser[]>('/api/users'),
  createUser: (body: { login: string; name: string; role: 'admin' | 'manager'; password: string }) => send<StaffUser>('/api/users', 'POST', body),
  updateUser: (id: number, body: StaffPatch) => send<StaffUser>(`/api/users/${id}`, 'PATCH', body),
  journal: (params: Params) => request<Journal>('/api/communications?' + qs(params)),
  results: (days: 7 | 30 | null) => request<Results>('/api/results' + (days ? `?days=${days}` : '')),
  templates: () => request<Template[]>('/api/templates'),
  createTemplate: (body: TemplateInput) => send<Template>('/api/templates', 'POST', body),
  updateTemplate: (id: number, body: TemplateInput) => send<Template>(`/api/templates/${id}`, 'PUT', body),
  deleteTemplate: (id: number) => send<void>(`/api/templates/${id}`, 'DELETE'),
  tasks: (status: 'open' | 'done') => request<Task[]>(`/api/tasks?status=${status}`),
  taskSummary: () => request<{ due: number }>('/api/tasks/summary'),
  patientTasks: (id: number) => request<Task[]>(`/api/patients/${id}/tasks`),
  createTask: (id: number, body: { title: string; due_date: string }) => send<Task>(`/api/patients/${id}/tasks`, 'POST', body),
  updateTask: (id: number, done: boolean) => send<Task>(`/api/tasks/${id}`, 'PATCH', { done }),
  economics: () => request<Economics>('/api/economics'),
  importFiles: (files: File[]) => {
    const form = new FormData()
    files.forEach((f) => form.append('files', f))
    return request<ImportReport>('/api/import', { method: 'POST', body: form })
  },
}
