import type { Metadata } from 'next'
import { MapApp } from '@/components/map/MapApp'
import { MapPrivacyNotice } from '@/components/map/MapPrivacyNotice'
import { formatPublishedAt } from '@/lib/format'
import { mapHospitalInputs } from '@/lib/map-coordinates'
import { indexMapLeads } from '@/lib/map-lead-records'
import mapLocations from '@/data/generated/locations.json'
import {
  disorders,
  doctors,
  hospitals,
  provinceStats,
  provinces,
  publicReports,
} from '@/lib/data'

export const metadata: Metadata = {
  title: '就诊地图｜群岛 Psychipelago',
  description: '按省份查找医院，浏览与创伤应激、解离和人格障碍相关的就诊线索。',
  alternates: { canonical: '/map/' },
}

export default function MapPage() {
  const mapHospitals = mapHospitalInputs(hospitals, publicReports, mapLocations.results)
  const reportsByHospital = indexMapLeads(publicReports)
  const leadsByHospital = Object.fromEntries(hospitals.map((hospital) => [
    hospital.id,
    (reportsByHospital.get(hospital.id) ?? []).map((report) => ({
      id: report.id,
      leadType: report.lead_type,
      quote: report.evidence_quote,
      contextNote: report.evidence_context?.parent_excerpt
        ? '该评论回复的原话：「' + report.evidence_context.parent_excerpt + '」'
        : undefined,
      stage: report.stage,
      publishedAt: formatPublishedAt(report.published_at, report.published_at_precision),
      fullText: report.evidence_full_text,
      doctorName: report.doctor_name_raw,
      disorders: report.disorders,
    })),
  ]))
  const reportCounts = Object.fromEntries(hospitals.map((hospital) => [
    hospital.id,
    reportsByHospital.get(hospital.id)?.length ?? 0,
  ]))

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
      {process.env.NEXT_PUBLIC_AMAP_SERVICE_HOST
        ? <link rel="preconnect" href={process.env.NEXT_PUBLIC_AMAP_SERVICE_HOST} />
        : null}
      <MapApp
        provinces={provinces}
        mapHospitals={mapHospitals}
        leadsByHospital={leadsByHospital}
        provinceStats={statMap}
        hospitals={hospitals}
        reports={publicReports}
        disorders={disorders}
        reportCounts={reportCounts}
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
