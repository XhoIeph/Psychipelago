'use client'

import { ChevronLeft, MapPin } from 'lucide-react'
import { knownText } from '@/lib/hospital-row'
import { splitDoctorNames } from '@/lib/doctor-leads'
import { displayDisorderLabels } from '@/lib/disorder-labels'
import type { Hospital, Report } from '@/lib/schema'
import { MapLeadSections } from './MapLeadSections'
import type { MapDoctorProfile } from './types'

/** 没有 disorders 字段的旧线索不出标签，避免整站冒出一堆「其他」 */
function disorderLabelsOf(lead: Report): string[] {
  return lead.disorders?.length ? displayDisorderLabels(lead.disorders) : []
}

type LeadGroup = {
  key: string
  names: string[]
  tags: string[]
  leads: Report[]
}

/**
 * 医院页按医生合并成一张卡：同名医生的多条发言归进一组，组头只出一次医生名与病症标签。
 * 没有医生名的报价各自成组（组头只有标签），组内仍是一条发言一个 article.tc-report。
 */
function groupLeadsByDoctor(leads: Report[]): LeadGroup[] {
  const groups: LeadGroup[] = []
  const byName = new Map<string, LeadGroup>()

  for (const lead of leads) {
    const name = (lead.doctor_name_raw ?? '').trim()
    const tags = disorderLabelsOf(lead)

    if (!name) {
      // 没有医生名时各自成卡（不按原帖合并）。
      groups.push({ key: `anon:${lead.id}`, names: [], tags, leads: [lead] })
      continue
    }

    let group = byName.get(name)
    if (!group) {
      group = { key: `doctor:${name}`, names: splitDoctorNames(name), tags: [], leads: [] }
      byName.set(name, group)
      groups.push(group)
    }
    for (const tag of tags) {
      if (!group.tags.includes(tag)) group.tags.push(tag)
    }
    group.leads.push(lead)
  }

  return groups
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
  const leadDoctorNames = new Set(leads.flatMap(lead => splitDoctorNames(lead.doctor_name_raw ?? '')))
  const rosterTags = (profile: MapDoctorProfile | undefined) => {
    const ids = profile?.disorders?.filter(id => !activeDisorderIds || activeDisorderIds.has(id))
    return ids?.length ? displayDisorderLabels(ids) : []
  }
  const rosterOnly = [...profiles.values()].filter(profile =>
    !leadDoctorNames.has(profile.name) && (!activeDisorderIds || rosterTags(profile).length > 0))
  const profileFor = (names: string[]) => names.map((name) => profiles.get(name)).find(Boolean)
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
      <MapLeadSections reports={leads} collapsed />
      {(leads.some(lead => lead.doctor_name_raw || !lead.lead_type) || (leads.length === 0 && rosterOnly.length === 0)) && <section className="tc-detail-section">
      <h3>相关医生</h3>
      {leads.length === 0 ? (
        <p className="tc-small tc-muted">暂无关联线索。</p>
      ) : (
        groupLeadsByDoctor(leads.filter(lead => lead.doctor_name_raw || !lead.lead_type)).map((group) => {
          const profile = profileFor(group.names)
          const department = knownText(profile?.department)
          const tags = group.names.length
            ? [...new Set(group.names.flatMap(name => rosterTags(profiles.get(name))))]
            : group.tags
          return (
            <section key={group.key} className="tc-doctor-card">
              {(group.names.length > 0 || tags.length > 0) && (
                <p className={group.names.length > 0 ? 'tc-lead-doctor' : 'tc-lead-doctor tc-lead-doctor--tags-only'}>
                  {group.names.map((name, index) => (
                    <span key={name}>
                      {index > 0 && <span aria-hidden="true">、</span>}
                      <button type="button" className="tc-doctor-link" data-doctor-name={name} onClick={() => onSelectDoctor(name)}>{name}</button>
                    </span>
                  ))}
                  {tags.map((label) => (
                    <span key={label} className="tc-lead-tag">{label}</span>
                  ))}
                </p>
              )}
              <p className={department ? 'tc-doctor-card-dept' : 'tc-doctor-card-dept is-empty'}>{department || '暂无门诊收录'}</p>
            </section>
          )
        })
      )}
      </section>}
      {rosterOnly.length > 0 && (
        <section className="tc-detail-section">
          <h3>医生名录</h3>
          {rosterOnly.map((doctor) => (
            <section className="tc-doctor-card" key={doctor.name}>
              <p className="tc-lead-doctor">
                <button type="button" className="tc-doctor-link" data-doctor-name={doctor.name} onClick={() => onSelectDoctor(doctor.name)}>{doctor.name}</button>
                {rosterTags(doctor).map(label => <span key={label} className="tc-lead-tag">{label}</span>)}
              </p>
              <p className="tc-doctor-card-dept">{knownText(doctor.department) || '暂无门诊收录'}</p>
            </section>
          ))}
        </section>
      )}
    </div>
  )
}
