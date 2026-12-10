'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Hospital, Report } from '@/lib/schema'
import type { MapDoctorProfile } from './types'

export type DoctorDisorderStat = { id: string; label: string }

export function DoctorDetail({
  name,
  hospital,
  disorders,
  profile,
  reports,
  hasTypedLeads,
  onBackToHospital,
}: {
  name: string
  hospital: Hospital
  disorders: DoctorDisorderStat[]
  profile: MapDoctorProfile | null
  reports: Report[]
  hasTypedLeads: boolean
  onBackToHospital: () => void
}) {
  const clinic = profile?.department?.trim()
  const note = profile?.note?.trim()
  const publicMessages = reports.filter((report) => report.lead_type === 'public_message')
  const noteRepeatsPublicMessage = Boolean(note) && publicMessages.some(
    (report) => (report.evidence_full_text ?? report.evidence_quote).trim() === note,
  )
  const ratingItems = hasTypedLeads
    ? reports.filter((report) => report.lead_type === 'patient_feedback').map((report) => ({
      id: report.id,
      text: report.evidence_full_text ?? report.evidence_quote,
    }))
    : (profile?.evaluation_items ?? [])
      .map((item) => item.text?.trim())
      .filter((text): text is string => Boolean(text))
      .map((text) => ({ id: undefined, text }))

  return (
    <div className="tc-detail tc-doctor-detail">
      <header className="tc-level-head tc-level-head--doctor">
        <button type="button" className="tc-detail-back" aria-label={`返回 ${hospital.name}`} onClick={onBackToHospital}>
          <ChevronLeft aria-hidden="true" />
          <span>{hospital.name}</span>
        </button>
        <h2 className="tc-detail-title" tabIndex={-1}>{name}</h2>
      </header>

      {disorders.length > 0 && (
        <ul className="tc-doctor-disorders" aria-label="收录分类">
          {disorders.map((disorder) => (
            <li key={disorder.id}>
              <span>{disorder.label}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="tc-doctor-meta-list">
        <p className="tc-doctor-meta tc-doctor-meta--clinic">
          <span className="tc-doctor-meta-label">门诊</span>
          <span className={clinic ? 'tc-doctor-meta-value' : 'tc-doctor-meta-value is-empty'}>{clinic || '无'}</span>
        </p>
        <p className="tc-doctor-meta tc-doctor-meta--origin tc-doctor-origin">
          <button type="button" className="tc-doctor-origin-link" aria-label={`返回 ${hospital.name}`} onClick={onBackToHospital}>
            <span className="tc-doctor-meta-label">所在医院</span>
            <span className="tc-doctor-meta-value">{hospital.name}</span>
            <ChevronRight className="tc-row-chev" size={16} aria-hidden="true" />
          </button>
        </p>
        <div className="tc-doctor-meta tc-doctor-meta--remarks">
          <span className="tc-doctor-meta-label">备注</span>
          {note || publicMessages.length > 0 ? (
            <div className="tc-doctor-meta-value tc-doctor-meta-messages">
              {note && !noteRepeatsPublicMessage && <p className="tc-doctor-note">{note}</p>}
              {publicMessages.map((report) => (
                <p key={report.id} data-lead-id={report.id}>{report.evidence_full_text ?? report.evidence_quote}</p>
              ))}
            </div>
          ) : <span className="tc-doctor-meta-value is-empty">无</span>}
        </div>
      </div>

      <section className="tc-detail-section tc-doctor-rating" data-lead-type={hasTypedLeads ? 'patient_feedback' : undefined}>
        <h3>{hasTypedLeads ? '患者反馈' : '评价'}<span className="tc-detail-count">{ratingItems.length} 条</span></h3>
        {ratingItems.length === 0 ? (
          <p className="tc-quote tc-doctor-rating-empty">{hasTypedLeads ? '暂无收录' : '无'}</p>
        ) : (
          ratingItems.map(({ id, text }, index) => (
            <article className="tc-rating-card" key={id ?? index} data-lead-id={id}>
              <p className="tc-quote">{text}</p>
            </article>
          ))
        )}
      </section>
    </div>
  )
}
