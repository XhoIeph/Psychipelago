/**
 * 由 curated 数据生成省级聚合（data/generated/province-stats.json）。
 * 站点地图直接消费这个文件，避免在浏览器里重复计算。
 */
import type { Doctor, Hospital, Province, Report } from '../lib/schema.ts'
import { matchProvinceAdcode } from '../lib/region.ts'
import { CURATED_FILES, GENERATED_DIR, readJson, writeJson } from './lib/paths.ts'
import { LOCATION_EVIDENCE } from './lib/amap.ts'
import type { LocationResult } from './lib/amap.ts'
import { GENERATED_LOCATIONS, buildLocationIndex, readManualLocations } from './lib/locations.ts'
import { resolve } from 'node:path'

const provinces = readJson<{ items: Province[] }>(CURATED_FILES.provinces).items
const hospitals = readJson<{ items: Hospital[] }>(CURATED_FILES.hospitals).items
const doctors = readJson<{ items: Doctor[] }>(CURATED_FILES.doctors).items
const reports = readJson<{ items: Report[] }>(CURATED_FILES.reports).items

const publishedReports = reports.filter((report) => report.status === 'published')
const hospitalById = new Map(hospitals.map((hospital) => [hospital.id, hospital]))

/** 线索 → 省级行政区：优先关联机构所在地，其次用自述地区文本匹配省名或简称。 */
function reportAdcodes(report: Report): string[] {
  const ids = report.hospital_ids?.length ? report.hospital_ids : report.hospital_id ? [report.hospital_id] : []
  const adcodes = [...new Set(ids.flatMap(id => {
    const hospital = hospitalById.get(id)
    return hospital ? [hospital.adcode] : []
  }))]
  if (adcodes.length) return adcodes
  // 只用「作者自述所在地」与「医院所在地」；平台 IP 属地不采集
  const fallback = matchProvinceAdcode([report.self_reported_region, report.hospital_region], provinces)
  return fallback ? [fallback] : []
}

const emptyItem = (province: Province) => ({
  adcode: province.adcode,
  reports_total: 0,
  reports_by_disorder: { cptsd: 0, bpd: 0 },
  reports_by_platform: {} as Record<string, number>,
  hospitals_total: 0,
  hospitals_with_service_evidence: 0,
  doctors_total: 0,
  verification: { official: 0, corroborated: 0, unverified: 0 },
})

const items = new Map(provinces.map((province) => [province.adcode, emptyItem(province)]))
let unlocated = 0

for (const report of publishedReports) {
  const adcodes = reportAdcodes(report)
  if (!adcodes.length) {
    unlocated += 1
    continue
  }
  for (const adcode of adcodes) {
    const item = items.get(adcode)
    if (!item) continue
    item.reports_total += 1
    if (report.disorders.includes('cptsd')) item.reports_by_disorder.cptsd += 1
    if (report.disorders.includes('bpd')) item.reports_by_disorder.bpd += 1
    item.reports_by_platform[report.platform] = (item.reports_by_platform[report.platform] ?? 0) + 1
    item.verification[report.verification.level] += 1
  }
}

for (const hospital of hospitals) {
  if (!hospital.coordinates) continue
  const item = items.get(hospital.adcode)
  if (!item) continue
  item.hospitals_total += 1
  const hasEvidence =
    hospital.trauma_service.evidence.length > 0 ||
    hospital.trauma_service.cptsd_assessment !== 'unknown' ||
    hospital.trauma_service.cptsd_bpd_diagnosis !== 'unknown'
  if (hasEvidence) item.hospitals_with_service_evidence += 1
}

for (const doctor of doctors) {
  const hospital = hospitalById.get(doctor.hospital_id)
  if (!hospital) continue
  const item = items.get(hospital.adcode)
  if (!item) continue
  item.doctors_total += 1
}

const statsItems = [...items.values()].sort((a, b) => a.adcode.localeCompare(b.adcode))

const output = {
  schema_version: '1.0.0',
  generated_at: new Date().toISOString(),
  totals: {
    reports: publishedReports.length,
    reports_unlocated: unlocated,
    hospitals: hospitals.filter(hospital => hospital.coordinates).length,
    doctors: doctors.length,
    provinces_with_reports: statsItems.filter((item) => item.reports_total > 0).length,
    provinces_with_hospitals: statsItems.filter((item) => item.hospitals_total > 0).length,
  },
  items: statsItems,
}

writeJson(resolve(GENERATED_DIR, 'province-stats.json'), output)

// 页面出图用的坐标表：冻结的证据结果 + 控制台为源表里没有的机构查到的坐标。
// 证据文件本身不改，它记录的是那一天问了高德什么；这里只做合成。
const locationEvidence = readJson<{ results: LocationResult[] }>(LOCATION_EVIDENCE)
const locations = buildLocationIndex(hospitals, locationEvidence.results, readManualLocations())
writeJson(GENERATED_LOCATIONS, locations)

console.log(
  `✓ 聚合完成：已发布线索 ${output.totals.reports}（未定位 ${unlocated}）、医院 ${output.totals.hospitals}、医生 ${output.totals.doctors}、有线索省份 ${output.totals.provinces_with_reports}`,
)
console.log(
  `✓ 坐标合成：${locations.results.length} 家机构（证据 ${locations.results.filter((r) => r.provenance === 'evidence').length}、控制台新增 ${locations.results.filter((r) => r.provenance === 'manual').length}）`,
)
