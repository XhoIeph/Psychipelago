import type { Report } from './schema.ts'

export const MAP_LEAD_TYPES = [
  { id: 'public_message', label: '公开消息' },
  { id: 'patient_feedback', label: '患者反馈' },
] as const

export type MapLeadType = (typeof MAP_LEAD_TYPES)[number]['id']

export function reportHospitalIds(report: Pick<Report, 'hospital_ids' | 'hospital_id'>): readonly string[] {
  return report.hospital_ids?.length ? report.hospital_ids : report.hospital_id ? [report.hospital_id] : []
}

export function indexMapLeads<T extends Pick<Report, 'hospital_ids' | 'hospital_id'>>(reports: readonly T[]): Map<string, T[]> {
  const index = new Map<string, T[]>()
  for (const report of reports) {
    for (const id of new Set(reportHospitalIds(report))) {
      const records = index.get(id)
      if (records) records.push(report)
      else index.set(id, [report])
    }
  }
  return index
}

export function mapLeadSummary(reports: readonly Report[]): string {
  const breakdown = MAP_LEAD_TYPES.flatMap(({ id, label }) => {
    const count = reports.filter(report => report.lead_type === id).length
    return count ? [label + ' ' + count + ' 条'] : []
  })
  const legacyCount = reports.filter(report => !report.lead_type).length
  if (!breakdown.length) return '线索 ' + legacyCount + ' 条'
  if (legacyCount) breakdown.push('其他线索 ' + legacyCount + ' 条')
  return breakdown.join(' · ')
}
