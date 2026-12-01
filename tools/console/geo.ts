/**
 * 医院定位：页面只做「查候选 / 选一条」两件事，查询与写入都走命令行脚本，
 * 候选和坐标一律原样读回 amap-manual.json，不在前端算坐标、也不手填经纬度。
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Hospital } from '../../lib/schema.ts'
import { acceptsManualCoordinate } from '../../scripts/lib/hospitals.ts'

export const MANUAL_LOCATION_FILE = 'data/evidence/locations/amap-manual.json'

export type GeoPoi = {
  id: string
  name: string
  pname?: string
  cityname?: string
  adname?: string
  address?: string
  typecode?: string
  location?: string
}

export type ManualEntry = {
  hospital_id: string
  name: string
  status: 'queried' | 'geocoded'
  queried_at: string
  query: { keywords: string; city: string }
  candidates: GeoPoi[]
  shortlist: string[]
  chosen?: GeoPoi
  picked?: { by: string; at: string; reason?: string }
}

type ManualFile = { entries: ManualEntry[] }

export type GeoCandidateView = {
  id: string
  name: string
  region: string
  address: string
  typecode: string
  shortlisted: boolean
  /** 这个位置已被哪家机构占用；同坐标会让地图图钉叠在一起，界面上要给提醒。 */
  usedBy: string | null
}

export type LocationUse = { hospitalId: string; name: string }

type HospitalsFile = {
  items?: {
    id: string
    name: string
    coordinates?: { lat: number; lng: number } | null
    coordinates_source?: string | null
  }[]
}

function manualPath(root: string): string {
  return resolve(root, MANUAL_LOCATION_FILE)
}

export function readManualEntry(root: string, hospitalId: string): ManualEntry | null {
  const path = manualPath(root)
  if (!existsSync(path)) return null
  const file = JSON.parse(readFileSync(path, 'utf8')) as ManualFile
  return file.entries.find((entry) => entry.hospital_id === hospitalId) ?? null
}

function sameLocation(left?: string, right?: string): boolean {
  if (!left || !right) return false
  const [leftLng, leftLat] = left.split(',').map(Number)
  const [rightLng, rightLat] = right.split(',').map(Number)
  if (!Number.isFinite(leftLng) || !Number.isFinite(leftLat)) return false
  if (!Number.isFinite(rightLng) || !Number.isFinite(rightLat)) return false
  return Math.abs(leftLng - rightLng) < 1e-6 && Math.abs(leftLat - rightLat) < 1e-6
}

/**
 * 已有自动定位的机构（coordinates_source === 'geocoded'）不允许人工选点覆盖：
 * Kipfel 的派生只补空坐标，这是有意为之的默认；要替换是另一个显式动作，现在不提供。
 *
 * 注意有第三个来源 `province-centroid`（省级近似位置，由数据侧派生），
 * 它不是自动定位，必须允许重选；判据不要写成「有 coordinates 就拦」。
 */
export type HospitalLocationSource = 'geocoded' | 'province-centroid' | 'manual' | null

export function readHospitalLocation(
  root: string,
  hospitalId: string,
): { source: HospitalLocationSource; coordinates: { lat: number; lng: number } | null } {
  const path = resolve(root, 'data/curated/hospitals.json')
  if (!existsSync(path)) return { source: null, coordinates: null }
  const file = JSON.parse(readFileSync(path, 'utf8')) as HospitalsFile
  const item = (file.items ?? []).find((candidate) => candidate.id === hospitalId)
  const source = (item?.coordinates_source ?? null) as HospitalLocationSource
  return { source, coordinates: item?.coordinates ?? null }
}

export function hospitalAutoLocated(root: string, hospitalId: string): boolean {
  // 判据只保留一份：scripts/lib/hospitals.ts 的 acceptsManualCoordinate。
  // 控制台再写一遍 `source === 'geocoded'` 会分叉，出现「界面能选、烘焙不认」这类反向错误。
  const { source, coordinates } = readHospitalLocation(root, hospitalId)
  if (!coordinates) return false
  return !acceptsManualCoordinate({ coordinates, coordinates_source: source } as Hospital)
}

export function assertManualPickAllowed(root: string, hospitalId: string): void {
  if (!hospitalAutoLocated(root, hospitalId)) return
  throw new Error(
    '该机构已有自动定位（coordinates_source = geocoded），人工选点不会覆盖；要替换自动定位需要另一个显式动作，暂未开放。',
  )
}

/**
 * 同一坐标可能来自已有机构（hospitals.json）或别家的本机定位（amap-manual.json）。
 * 只做「谁占了」的提示，不拦截：两个机构共用一点是数据事实，界面不替人决定。
 */
export function findLocationUse(
  root: string,
  hospitalId: string,
  location?: string,
): LocationUse | null {
  if (!location) return null
  const hospitalsPath = resolve(root, 'data/curated/hospitals.json')
  if (existsSync(hospitalsPath)) {
    const file = JSON.parse(readFileSync(hospitalsPath, 'utf8')) as HospitalsFile
    for (const item of file.items ?? []) {
      if (item.id === hospitalId || !item.coordinates) continue
      const candidate = `${item.coordinates.lng},${item.coordinates.lat}`
      if (sameLocation(candidate, location)) return { hospitalId: item.id, name: item.name }
    }
  }
  const manual = manualPath(root)
  if (existsSync(manual)) {
    const file = JSON.parse(readFileSync(manual, 'utf8')) as ManualFile
    for (const entry of file.entries) {
      if (entry.hospital_id === hospitalId) continue
      if (sameLocation(entry.chosen?.location, location)) {
        return { hospitalId: entry.hospital_id, name: entry.name }
      }
    }
  }
  return null
}

/** 候选按高德原样摆出来；shortlist 只是「看着像」的提示，不代表选定。 */
export function candidateViews(
  entry: ManualEntry | null,
  usedBy: (location?: string) => string | null = () => null,
): GeoCandidateView[] {
  if (!entry) return []
  return entry.candidates.map((poi) => ({
    id: poi.id,
    name: poi.name,
    region: [poi.pname, poi.cityname, poi.adname].filter(Boolean).join(' '),
    address: poi.address ?? '',
    typecode: poi.typecode ?? '',
    shortlisted: entry.shortlist.includes(poi.id),
    usedBy: usedBy(poi.location),
  }))
}

/**
 * 候选多时按名称过滤，但「完全一致」要单独数出来：同名才是同一个机构，
 * 相似度只能提示、不能替人选定。
 */
export function filterCandidates(
  candidates: GeoCandidateView[],
  filter: string,
): GeoCandidateView[] {
  const keyword = filter.trim().toLowerCase()
  if (!keyword) return candidates
  return candidates.filter((candidate) => candidate.name.toLowerCase().includes(keyword))
}

export function exactNameCount(candidates: GeoCandidateView[], hospitalName: string): number {
  const target = hospitalName.trim()
  return candidates.filter((candidate) => candidate.name.trim() === target).length
}

/** 选定只能在已查询过的候选里挑；不存在就明确拒绝，避免写进一个高德没返回的坐标。 */
export function assertCandidate(entry: ManualEntry | null, poiId: string): GeoPoi {
  if (!entry) throw new Error('还没有为这家机构查过候选，先点「查候选」')
  const poi = entry.candidates.find((candidate) => candidate.id === poiId)
  if (!poi) throw new Error(`候选 ${poiId} 不在这次查询结果里，重新查一次再选`)
  return poi
}
