'use client'

import { ChevronLeft, MapPin } from 'lucide-react'
import { knownText } from '@/lib/hospital-row'
import { splitDoctorNames } from '@/lib/doctor-leads'
import { displayDisorderLabels } from '@/lib/disorder-labels'
import type { Hospital, Report } from '@/lib/schema'
import type { MapDoctorProfile } from './types'

/** 没有 disorders 字段的旧线索不出标签，避免整站冒出一堆「其他」 */
function disorderLabelsOf(lead: Report): string[] {
  return lead.disorders?.length ? displayDisorderLabels(lead.disorders) : []
}

export function HospitalDetail({
  hospital,
  leads,
  provinceName,
  doctorProfiles,
  activeDisorderIds,
  onBackToProvince,
  onLocate,
  onSelectDoctor,
}: {
  hospital: Hospital
  leads: Report[]
  /** 省份简称：返回按钮和没有城市时的兜底都写它。 */
  provinceName: string
  doctorProfiles?: MapDoctorProfile[]
  activeDisorderIds: ReadonlySet<string> | null
  onBackToProvince: () => void
  onLocate: () => void
  onSelectDoctor: (name: string) => void
}) {
  const meta = hospital.location_status === 'pending'
    ? '位置待核实'
    : [knownText(hospital.city) || provinceName, knownText(hospital.address)].filter(Boolean).join(' · ')
  const profiles = new Map(
    (doctorProfiles ?? [])
      .filter((item) => item.hospital_id === hospital.id)
      .map((item) => [item.name, item] as const),
  )
  const rosterTags = (profile: MapDoctorProfile | undefined) => {
    const ids = profile?.disorders?.filter(id => !activeDisorderIds || activeDisorderIds.has(id))
    return ids?.length ? displayDisorderLabels(ids) : []
  }
  const reportsByDoctor = new Map<string, Report[]>()
  for (const lead of leads) {
    for (const name of splitDoctorNames(lead.doctor_name_raw ?? '')) {
      const reports = reportsByDoctor.get(name) ?? []
      reports.push(lead)
      reportsByDoctor.set(name, reports)
    }
  }
  const directoryNames = new Set([
    ...reportsByDoctor.keys(),
    ...[...profiles.values()]
      .filter(profile => !activeDisorderIds || rosterTags(profile).length > 0)
      .map(profile => profile.name),
  ])
  const directory = [...directoryNames].map(name => {
    const profile = profiles.get(name)
    const doctorReports = reportsByDoctor.get(name) ?? []
    return {
      name,
      department: knownText(profile?.department),
      tags: [...new Set([...rosterTags(profile), ...doctorReports.flatMap(disorderLabelsOf)])],
    }
  })
  return (
    <div className="tc-detail">
      <header className="tc-level-head tc-level-head--hospital">
        <button type="button" className="tc-detail-back" aria-label={`返回 ${provinceName}`} onClick={onBackToProvince}>
          <ChevronLeft aria-hidden="true" />
          <span>{provinceName}</span>
        </button>
        <h2 className="tc-detail-title" tabIndex={-1}>{hospital.name}</h2>
        <p className="tc-level-meta">{meta}</p>
      </header>
      {hospital.location_status !== 'pending' && (
        <div className="tc-hospital-actions">
          <button type="button" className="tc-button tc-button--active" onClick={onLocate}>
            <MapPin size={16} aria-hidden="true" />在地图上定位
          </button>
        </div>
      )}
      <section className="tc-detail-section">
        <h3>医生名录</h3>
        {directory.length === 0 ? (
          <p className="tc-small tc-muted">暂无收录医生。</p>
        ) : directory.map((doctor) => (
          <section className="tc-doctor-card" key={doctor.name}>
            <p className="tc-lead-doctor">
              <button type="button" className="tc-doctor-link" data-doctor-name={doctor.name} onClick={() => onSelectDoctor(doctor.name)}>{doctor.name}</button>
              {doctor.tags.map(label => <span key={label} className="tc-lead-tag">{label}</span>)}
            </p>
            <p className={doctor.department ? 'tc-doctor-card-dept' : 'tc-doctor-card-dept is-empty'}>{doctor.department || '暂无门诊收录'}</p>
          </section>
        ))}
      </section>
    </div>
  )
}
