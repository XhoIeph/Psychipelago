import type { Metadata } from 'next'
import { MapApp } from '@/components/map/MapApp'
import { MapPrivacyNotice } from '@/components/map/MapPrivacyNotice'
import { mapHospitalInputs } from '@/lib/map-coordinates'
import type { MapDisorder, MapHospitalInfo, MapReport } from '@/components/map/types'
import mapLocations from '@/data/generated/locations.json'
import {
  disorders,
  doctors,
  hospitals,
  provinceStats,
  provinces,
  publicReports,
} from '@/lib/data'

const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/+$/, '')

export const metadata: Metadata = {
  title: '就诊地图｜群岛 Psychipelago',
  description: '按省份查找医院，浏览与创伤应激、解离和人格障碍相关的就诊线索。',
  alternates: { canonical: '/map/' },
}

export default function MapPage() {
  const mapHospitals = mapHospitalInputs(hospitals, publicReports, mapLocations.results)
  const mapReports = publicReports.map((report): MapReport => {
    const projected: MapReport = {
      id: report.id,
      disorders: report.disorders,
      evidence_quote: report.evidence_quote,
    }
    if (report.lead_type !== undefined) projected.lead_type = report.lead_type
    if (report.hospital_id !== undefined) projected.hospital_id = report.hospital_id
    if (report.hospital_ids !== undefined) projected.hospital_ids = report.hospital_ids
    if (report.hospital_name_raw !== undefined) projected.hospital_name_raw = report.hospital_name_raw
    if (report.hospital_region !== undefined) projected.hospital_region = report.hospital_region
    if (report.department !== undefined) projected.department = report.department
    if (report.doctor_name_raw !== undefined) projected.doctor_name_raw = report.doctor_name_raw
    if (report.source_topics !== undefined) projected.source_topics = report.source_topics
    if (report.evidence_full_text !== undefined) projected.evidence_full_text = report.evidence_full_text
    return projected
  })
  const mapHospitalsInfo = hospitals.map((hospital): MapHospitalInfo => {
    const projected: MapHospitalInfo = {
      id: hospital.id,
      name: hospital.name,
      aliases: hospital.aliases,
      adcode: hospital.adcode,
      province: hospital.province,
      city: hospital.city,
      departments: hospital.departments,
      trauma_service: { evidence: hospital.trauma_service.evidence },
    }
    if (hospital.address !== undefined) projected.address = hospital.address
    if (hospital.location_status !== undefined) projected.location_status = hospital.location_status
    return projected
  })
  const mapDisorders = disorders.map((disorder): MapDisorder => ({
    id: disorder.id,
    name_zh: disorder.name_zh,
    name_en: disorder.name_en,
  }))

  const statMap = Object.fromEntries(
    provinceStats.items.map((item) => [
      item.adcode,
      {
        reports: item.reports_total,
        doctors: item.doctors_total,
        hospitals: item.hospitals_total,
        withEvidence: item.hospitals_with_service_evidence,
        cptsd: item.reports_by_disorder.cptsd,
        bpd: item.reports_by_disorder.bpd,
      },
    ]),
  )

  return (
    <>
      {/* 跨境链路上每个新域名的 DNS + TLS 要花掉两三个来回，地图 SDK 与安全代理的连接提前建好。 */}
      <link rel="preconnect" href="https://webapi.amap.com" />
      <link rel="preconnect" href="https://jsapi.amap.com" />
      <link rel="preload" as="fetch" href={`${basePath}/geo/china-provinces.json`} crossOrigin="anonymous" />
      {process.env.NEXT_PUBLIC_AMAP_SERVICE_HOST
        ? <link rel="preconnect" href={process.env.NEXT_PUBLIC_AMAP_SERVICE_HOST} />
        : null}
      <MapApp
        provinces={provinces}
        mapHospitals={mapHospitals}
        provinceStats={statMap}
        hospitals={mapHospitalsInfo}
        reports={mapReports}
        disorders={mapDisorders}
        doctorProfiles={doctors.map((doctor) => ({
          hospital_id: doctor.hospital_id,
          name: doctor.name,
          department: doctor.department,
          note: doctor.note,
          disorders: 'disorders' in doctor && Array.isArray(doctor.disorders) ? doctor.disorders : [],
          evaluation_items: doctor.evaluation_items?.map(({ text }) => ({ text })),
        }))}
        privacyNotice={<MapPrivacyNotice />}
      />
    </>
  )
}
