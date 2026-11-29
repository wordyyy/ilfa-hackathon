export type Sex = 'M' | 'F' | null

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

export interface PatientList {
  total: number
  as_of: string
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

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.detail ?? `Ошибка ${res.status}`)
  }
  return res.json()
}

export const api = {
  summary: () => request<Summary>('/api/stats/summary'),
  patients: (params: Record<string, string | number | boolean>) =>
    request<PatientList>(
      '/api/patients?' + new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])),
    ),
  patient: (id: number | string) => request<PatientCard>(`/api/patients/${id}`),
  importFiles: (files: File[]) => {
    const form = new FormData()
    files.forEach((f) => form.append('files', f))
    return request<ImportReport>('/api/import', { method: 'POST', body: form })
  },
}
