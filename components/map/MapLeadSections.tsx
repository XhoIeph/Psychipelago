import { ChevronRight } from 'lucide-react'
import { MAP_LEAD_TYPES } from '@/lib/map-lead-records'
import type { MapReport } from './types'

export function MapLeadSections({ reports, collapsed = false }: { reports: MapReport[]; collapsed?: boolean }) {
  return MAP_LEAD_TYPES.map(({ id, label }) => {
    const entries = reports.filter(report => report.lead_type === id)
    if (collapsed && entries.length === 0) return null
    const title = <>{label}<span className="tc-detail-count">{entries.length} 条</span></>
    const body = entries.length ? (
      <div className="tc-map-lead-records">
        {entries.map(report => (
          <article key={report.id} className="tc-map-lead-record" data-lead-id={report.id}>
            {collapsed && report.doctor_name_raw && <p className="tc-map-lead-byline">{report.doctor_name_raw}</p>}
            <p className="tc-quote">{report.evidence_full_text ?? report.evidence_quote}</p>
          </article>
        ))}
      </div>
    ) : <p className="tc-small tc-muted">暂无收录</p>
    return (
      <section key={id} className="tc-detail-section tc-map-lead-section" data-lead-type={id}>
        {collapsed ? (
          <details>
            <summary>{title}<ChevronRight size={16} aria-hidden="true" /></summary>
            {body}
          </details>
        ) : <><h3>{title}</h3>{body}</>}
      </section>
    )
  })
}
