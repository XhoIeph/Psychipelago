import { MAP_MAX_ZOOM, project as projectPoint } from './map-camera.ts'
import type { MapHospital } from '../components/map/types'

/** 合并阈值按钉身宽度取 40；中心距小于它，两枚钉就会叠住。 */
export const NODE_SPACING = 40

export type MapNodeGroup = {
  x: number
  y: number
  members: MapHospital[]
}

/** 合并距离过近的中心，避免固定网格边界把邻近图钉分开。 */
export function groupMapNodes(hospitals: MapHospital[], project: (hospital: MapHospital) => { x: number; y: number }): MapNodeGroup[] {
  const groups = [...hospitals].sort((a, b) => a.id.localeCompare(b.id)).map((hospital) => ({ ...project(hospital), members: [hospital] }))
  for (;;) {
    let pair: [number, number] | undefined
    let distance = NODE_SPACING
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const next = Math.hypot(groups[i].x - groups[j].x, groups[i].y - groups[j].y)
        if (next < distance) { distance = next; pair = [i, j] }
      }
    }
    if (!pair) return groups
    const [i, j] = pair
    const a = groups[i]
    const b = groups[j]
    const total = a.members.length + b.members.length
    groups[i] = {
      x: (a.x * a.members.length + b.x * b.members.length) / total,
      y: (a.y * a.members.length + b.y * b.members.length) / total,
      members: [...a.members, ...b.members],
    }
    groups.splice(j, 1)
  }
}

/** 单点使用原坐标；聚合中心只由成员坐标决定，不做屏幕避让。 */
export function mapNodeLayout(hospitals: MapHospital[], project: (hospital: MapHospital) => { x: number; y: number }) {
  return groupMapNodes(hospitals, project).map(({ members }) => ({
    key: members.length === 1 ? `hospital:${members[0].id}` : `cluster:${members.map(hospital => hospital.id).sort().join(':')}`,
    lat: members.length === 1 ? members[0].lat : members.reduce((sum, hospital) => sum + hospital.lat, 0) / members.length,
    lng: members.length === 1 ? members[0].lng : members.reduce((sum, hospital) => sum + hospital.lng, 0) / members.length,
    members,
  }))
}

export function hospitalLocateZoom(hospitals: MapHospital[], id: string, startZoom: number): number {
  // Locate the actual pin without changing the coordinates or splitting a coincident cluster.
  for (let zoom = startZoom; ; zoom = Math.min(zoom + 1, MAP_MAX_ZOOM)) {
    const groups = groupMapNodes(hospitals, hospital => projectPoint(hospital, zoom))
    if (groups.some(({ members }) => members.length === 1 && members[0].id === id)) return zoom
    if (zoom >= MAP_MAX_ZOOM) return startZoom
  }
}
