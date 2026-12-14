/** 地图应用内部使用的轻量数据形状（服务端页面组装后传入） */
import type { Disorder, Hospital, Report } from '@/lib/schema'

/** 地图客户端实际读取的线索字段；服务端只投影这些字段，避免把整份来源对象重复序列化进 RSC。 */
export type MapReport = Pick<Report,
  | 'id'
  | 'lead_type'
  | 'hospital_id'
  | 'hospital_ids'
  | 'hospital_name_raw'
  | 'hospital_region'
  | 'department'
  | 'doctor_name_raw'
  | 'disorders'
  | 'source_topics'
  | 'evidence_quote'
  | 'evidence_full_text'
>

/** 地图侧栏、检索和详情读取的机构字段。 */
export type MapHospitalInfo = Pick<Hospital,
  | 'id'
  | 'name'
  | 'aliases'
  | 'adcode'
  | 'province'
  | 'city'
  | 'departments'
  | 'address'
  | 'location_status'
> & {
  trauma_service: Pick<Hospital['trauma_service'], 'evidence'>
}

export type MapDisorder = Pick<Disorder, 'id' | 'name_zh' | 'name_en'>

export type MapDoctorProfile = {
  hospital_id: string
  name: string
  department: string
  note?: string
  disorders?: readonly string[]
  evaluation_items?: { text: string }[]
}

export type MapProvince = {
  adcode: string
  name: string
  short_name: string
}

export type MapHospital = {
  id: string
  name: string
  adcode: string
  province: string
  city: string
  /** 机构地址，卡片第二行跟在城市后面；没收录的机构不出现 */
  address?: string
  category: string
  level: string
  // Only map inputs use the saved Amap GCJ-02 coordinates; curated coordinates remain WGS84.
  lat: number
  lng: number
  coordinateSource?: string
  leads: number
}

export type MapProvinceStat = {
  reports: number
  doctors: number
  hospitals: number
  withEvidence: number
  cptsd: number
  bpd: number
}

export type SearchGroup = '省份' | '医院' | '医生' | '病症'

/** 顶栏下拉与手机底卡共用同一条搜索结果；run 负责进入对应的省、医院、医生或筛选。 */
export type SearchResult = {
  key: string
  group: SearchGroup
  label: string
  sub: string
  run: () => void
}

/** 底卡里按省、医院、医生、病症分组的搜索结果，组内顺序与全局顺序一致。 */
export type SheetSearchGroup = {
  group: SearchGroup
  items: SearchResult[]
}

export const STAGE_LABELS: Record<string, string> = {
  seeking: '求医中',
  consulted: '已就诊',
  assessed: '已做评估',
  diagnosed: '自称已确诊',
  treated: '已接受治疗',
  unknown: '阶段未知',
}
