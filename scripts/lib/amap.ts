import type { Hospital, Report } from '../../lib/schema.ts'

export type Poi = {
  id: string
  name: string
  address: string
  location: string
  pname: string
  cityname: string
  adcode: string
  typecode: string
}

export type LocationTarget = { name: string; report_ids: string[]; region: string }
export type LocationResult = LocationTarget & {
  status: 'geocoded' | 'not_found' | 'ambiguous' | 'not_queried'
  reason: string
  candidates: Poi[]
  chosen?: Poi
  matched_name?: string
  campus?: string
  selection_rule?: 'base-name' | 'main-campus' | 'best-score' | 'explicit-campus' | 'visit-site' | 'medical-building' | 'institution-building'
}

export const LOCATION_EVIDENCE = 'data/evidence/locations/amap-2026-11-27.json'

export type LocationRun = {
  /** 这批定位属于哪一轮转写；不含原表地址与表名 */
  source_batch: string
  generated_at: string
  requests: number
  requests_total?: number
  results: LocationResult[]
  /** Verified facilities for roster-only rows that name several practice sites. */
  multi_site_doctors?: {
    source_name: string
    source_region: string
    target_name: string
    locations: { name: string; region: string; hospital_id: string }[]
  }[]
}

export function resumeLocationRun(targets: LocationTarget[], previous: LocationRun): LocationRun {
  const prior = new Map(previous.results.map(result => [targetKey(result.name, result.region), result]))
  return {
    ...previous,
    requests: 0,
    requests_total: previous.requests_total ?? previous.requests,
    results: targets.map(target => {
      const result = prior.get(targetKey(target.name, target.region))
      return result
        ? { ...result, report_ids: target.report_ids }
        : { ...target, status: 'not_queried', reason: '尚未查询', candidates: [] }
    }),
  }
}

export function locationName(name: string, department = '', feedback = ''): string {
  // The hospital lists these inpatient wards at its Changping campus.
  if (/^(北京大学第六医院|北大六院)$/u.test(name) && /^(临床心理病房|综合二科)$/u.test(department)) {
    return '北京大学第六医院（昌平院区）'
  }
  if (name === '广州医科大学附属脑科医院' && /[（(]江村[）)]/u.test(department)) {
    return '广州医科大学附属脑科医院（江村院区）'
  }

  if (name === '江西省精神卫生中心/江西省精神病院' && feedback.includes('青山湖院区')) {
    return '江西省精神病院（青山湖院区）'
  }
  return name
}

/**
 * 同名机构可能分属不同地区（来源表里「重庆精神卫生中心」既标四川也标重庆），
 * 分组必须带上地区，否则两处线索会被合成一个机构、并按错误的省份查询。
 */
function targetKey(name: string, region: string): string {
  return `${name}\u0000${region}`
}

/**
 * 同一行里的公开消息和多条反馈共用原始行 id；后缀只区分独立内容。
 * 机构定位是机构级事实，拆段不会多出机构，所以归集时回到原始行 id。
 */
export function baseReportId(id: string): string {
  return id.replace(/-(?:p\d+|m\d+)$/u, '')
}

/**
 * 原文机构清单：每条线索归到它所属的机构。
 *
 * `extra` 收的是「源表里有这一行、但这一行没能产出线索」的机构（例如备注只写了平台专长介绍）。
 * 它们没有 report_id 可关联，却仍要有一份定位结果——医生档案靠机构名兜底找回这些医生，
 * 少了它，那位医生会连同机构一起从档案里消失。条目的 report_ids 留空，不会有线索被关联上去。
 */
export function locationTargets(reports: Report[], extra: { name: string; region: string }[] = []): LocationTarget[] {
  const groups = new Map<string, LocationTarget>()
  const feedbackByRow = new Map<string, string>()
  for (const report of reports) {
    if (report.lead_type !== 'public_message') {
      const base = baseReportId(report.id)
      if (!feedbackByRow.has(base)) {
        feedbackByRow.set(base, report.evidence_full_text ?? report.evidence_quote)
      }
    }
  }
  for (const report of reports) {
    const base = baseReportId(report.id)
    const context = feedbackByRow.get(base) ?? (report.lead_type === 'public_message' ? '' : report.evidence_full_text ?? report.evidence_quote)
    const name = locationName(report.hospital_name_raw!, report.department, context)
    const region = report.hospital_region ?? ''
    const key = targetKey(name, region)
    const target = groups.get(key) ?? { name, report_ids: [], region }
    if (!target.report_ids.includes(base)) target.report_ids.push(base)
    groups.set(key, target)
  }
  for (const item of extra) {
    if (!item.name) continue
    const key = targetKey(item.name, item.region)
    if (!groups.has(key)) groups.set(key, { name: item.name, region: item.region, report_ids: [] })
  }
  return [...groups.values()]
}

export function locatedHospitalId(target: Pick<LocationTarget, 'name' | 'region'>, run: LocationRun): string | undefined {
  const exact = run.results.find(result => result.name === target.name && result.region === target.region)
  if (exact?.status === 'geocoded' && exact.chosen) return `kdocs-amap-${exact.chosen.id.toLowerCase()}`
  if (target.region) return undefined
  const ids = new Set(run.results
    .filter(result => result.name === target.name && result.status === 'geocoded' && result.chosen)
    .map(result => result.chosen!.id.toLowerCase()))
  return ids.size === 1 ? `kdocs-amap-${[...ids][0]}` : undefined
}

/**
 * 同一个机构在来源里用「/」并列两个名号（「河南省精神卫生中心/新乡医学院第二附属医院」）。
 * 这是两个名字指向一家医院，不是机构全名：查询与匹配都应接受其中任意一个。
 */
export function nameVariants(raw: string): string[] {
  const parts = raw.split('/').map(part => part.trim()).filter(Boolean)
  // 「圣保禄/养和医院」这种写法把「医院」只留在最后一个名号上，前半截缺了通名就查不到。
  return parts.map((part, index) => index < parts.length - 1 && !/医院|卫生院|中心|诊所/u.test(part) ? `${part}医院` : part)
}

function isLocationNote(note: string): boolean {
  return (note.length <= 12 && note.endsWith('院区')) || /^(?:芳村|保定|青岛|南昌|海南)$/u.test(note)
}

export function sourceNameAliases(raw: string): string[] {
  return [...new Set(nameVariants(raw).map(name => name
    .replace(/[（(]([^）)]*)[）)]/gu, (_, note: string) => isLocationNote(note) ? `（${note}）` : '')
    .trim()
  ).filter(name => name.length > 0 && name.length <= 40 && !/[。；！？!?]/u.test(name)))]
}

/** 原文地区写错、机构本身明确的几家：按机构实际所在地定位，原文地名仍原样留在 hospital_region 里备查。 */
const REGION_OVERRIDES: Record<string, string> = {
  // 桂林医学院附属医院在广西桂林，来源把它记在云南。
  '云南 桂林医学院附属医院': '广西',
  // 地区栏空着，但机构名已经写明城市；用它限定省界，原文地区仍保持为空。
  '南京 泰康仙林鼓楼医院': '江苏',
  '天津市公安局安康医院': '天津',
  '山东省千佛山医院': '山东',
  '广州医科大学附属脑科医院': '广东',
}

export function searchName(raw: string): string {
  // 来源在跨省就诊的机构名前写了地区（「云南 大理州第二人民医院」），高德不接受这种前缀。
  const bare = nameVariants(raw)[0].replace(/^[^\s]{2,6}\s+/u, '')
  const withoutNonLocationNote = bare.replace(/[（(]([^）)]*)[）)]/gu, (_, note: string) => isLocationNote(note) ? note : '')
  return (SOURCE_NAME_EXPANSIONS[raw] ?? SOURCE_NAME_EXPANSIONS[bare] ?? SOURCE_NAME_EXPANSIONS[withoutNonLocationNote] ?? bare)
    .replace(/[（(]([^）)]*)[）)]/gu, (_, note: string) => isLocationNote(note) ? note : '')
}

/** 查询与省界校验用的地区；原文地区写错的少数机构按实际所在地查，证据里仍保留原文地区。 */
export function searchRegion(target: LocationTarget): string {
  return REGION_OVERRIDES[target.name] ?? target.region
}

export function reusableLocation(target: LocationTarget, previous: LocationResult[], hospitals: Pick<Hospital, 'id' | 'name' | 'province'>[] = []): LocationResult | undefined {
  const matching = previous.filter(result =>
    result.name === target.name && result.region === target.region && result.status === 'geocoded' && result.chosen,
  )
  const accepted = matching.filter(result => selectPoi(target, [result.chosen!]).chosen)
  const choices = new Map(accepted.map(result => [result.chosen!.id, result]))
  if (choices.size === 1) {
    const result = choices.values().next().value as LocationResult
    return { ...result, report_ids: target.report_ids, reason: '复用上一轮同机构、同地区且通过当前匹配规则的定位' }
  }
  if (choices.size > 1) return undefined

  const regionName = (value: string) => value.replace(/省|市|壮族自治区|维吾尔自治区|回族自治区|自治区|特别行政区/gu, '')
  const sameSite = hospitals.filter(hospital =>
    normalizedName(hospital.name) === normalizedName(target.name) &&
    regionName(hospital.province) === regionName(searchRegion(target)) &&
    hospital.id.startsWith('kdocs-amap-'),
  )
  if (sameSite.length !== 1) return undefined
  const poiId = sameSite[0].id.slice('kdocs-amap-'.length)
  const approved = previous.filter(result => result.status === 'geocoded' && result.chosen?.id.toLowerCase() === poiId)
  const approvedPois = new Map(approved.map(result => [result.chosen!.id, result]))
  if (approvedPois.size !== 1) return undefined
  const result = approvedPois.values().next().value as LocationResult
  return { ...result, name: target.name, region: target.region, report_ids: target.report_ids, reason: '复用同名同地区院区已有的人工确认 POI 定位' }
}

const SOURCE_NAME_EXPANSIONS: Record<string, string> = {
  '湘雅二医院': '中南大学湘雅二医院',
  '合肥市第四医院': '合肥市第四人民医院',
  '长沙湘雅二医院': '中南大学湘雅二医院',
  '郑州第八人民医院': '郑州市第八人民医院',
  '空军军医大学西京医院': '西京医院',
  '山东省戴庄医院': '戴庄医院',
  '山东省精神卫生中心': '山东大学附属精神卫生中心',
  '临沂市荣军医院': '临沂市荣军优抚医院',
  '广州白云心理医院': '白云心理医院',
  '甘肃兰州大学第二医院': '兰州大学第二医院',
  '上海市同济大学附属同济医院': '同济大学附属同济医院',
  '上海新华医院': '上海交通大学医学院附属新华医院',
  '深圳精神卫生中心/康宁医院（坪山院区）': '深圳市康宁医院（坪山院区）',
  '广西南宁第五医院': '南宁市第五人民医院',
  '陕西省西安市西京医院': '西京医院',
  '黑龙江省大庆市第三医院精神科': '大庆市第三医院',
  '中山大学第八附属医院': '中山大学附属第八医院',
  '海南安宁医院': '海南省安宁医院',
  '浙大一附院': '浙江大学医学院附属第一医院',
  '杭州七院': '杭州市第七人民医院',
  '江苏徐州东方医院': '徐州市东方人民医院',
  '中国人民解放军总医院301': '中国人民解放军总医院',
  '湖南儿童医院': '湖南省儿童医院',
  '湖南长沙湘雅医院': '中南大学湘雅医院',
  '广西南宁第一人民医院': '南宁市第一人民医院',
  '河南商丘市第一人民医院': '商丘市第一人民医院',
  '宁夏回族自治区宁安医院': '宁夏宁安医院',
  '贵州中医院大学第一附属医院': '贵州中医药大学第一附属医院',
  '广西北海市人民医院': '北海市人民医院',
  '广西北海市人民医院（银滩院区）': '北海市人民医院（银滩院区）',
  '南京泰康仙林鼓楼医院': '泰康仙林鼓楼医院',
  '浙江省荣军康复医院': '宁波大学附属民康医院',
  // 高德没有江西省精神卫生中心的机构级正名，只有院内「综合门诊楼」（090000）；
  // 另有江西省精神卫生研究所（141300）与江西省心理康复中心两个相关实体，都不在原文名下。
  '江西省精神卫生中心（南昌）': '江西省精神卫生中心',
  '上海市精卫': '上海交通大学医学院附属精神卫生中心',
  '四川省精神卫生中心（绵阳三医院）': '绵阳市第三人民医院',
  '海南医学院第一附属医院': '海南医科大学第一附属医院',
  '中国人民解放军总医院（海南）': '中国人民解放军总医院海南医院',
  '澳门科技大学医院': '科大医院',
  '港安医院': '香港港安医院',
  '苏州广济医院（在吴中人民医院出诊）': '苏州市吴中人民医院',
  // 高德只收录高雄医学大学中和纪念医院，与附设医院同址。
  '高雄医学大学附设医院': '高雄医学大学中和纪念医院',
  // 原文只写「长庚医院」，高德只收林口长庚这一个候选；长庚另有台北/桃园/高雄院区。
  '长庚医院': '长庚医疗财团法人林口长庚纪念医院',
  '河南省郑州大学第一附属医院东区': '郑州大学第一附属医院东区',
  '陕西省宝鸡市康复医院': '宝鸡市康复医院',
  // 盛京医院有南湖/滑翔/沈北三院区，原文没写院区，取南湖（三好街36号，本部）。
  '辽宁省中国医科大学附属盛京医院': '中国医科大学附属盛京医院南湖院区',
  '贵州省贵阳正宇铁路医院（私立）': '贵阳正宇铁路医院',
  '四川省成都第四人民医院': '成都市第四人民医院',
  '四川省宜宾第四人民医院': '宜宾市第四人民医院',
  '广州白云区心理医院': '白云心理医院',
  '内蒙古自治区第三医院': '内蒙古第三医院',
  // 千佛山医院现名山东第一医科大学第一附属医院；按旧名查会先落到济阳区分院。
  '山东省千佛山医院': '山东第一医科大学第一附属医院',
  // 福州市第四医院即福州市神经精神病防治院，现名福州市第二总医院神经精神病防治院。
  '福州第四医院': '福州市第二总医院神经精神病防治院',
  '赣南医学院第一附属医院': '赣南医科大学第一附属医院',
  '湖南省立第二人民医院/脑科医院': '湖南省脑科医院',
  // 高德没有「台大医院」总院机构级条目；西址（常德街1号）是总院所在，
  // 写「台大医院」会落到 7 公里外的癌医中心分院。
  '台湾大学医学院附设医院': '国立台湾大学医学院附设医院西址',
  '山西医科大学第一附属医院': '山西医科大学第一医院',
  '成功大学医学院附设医院': '国立成功大学医学院附设医院',
  '广州市惠爱医院': '广州医科大学附属脑科医院',
  '山东省精卫（青岛）': '青岛市精神卫生中心',
  '山东省青岛精神卫生中心': '青岛市精神卫生中心',
  // 广东省精神卫生中心挂靠在广东省人民医院，高德收录的是惠福分院（惠福西路123号）。
  '广东省精神卫生中心': '广东省人民医院惠福分院',
  // 这家在高德只有英文名 POI，五权路499号与中文名同址。
  '中国医药大学附设医院': 'China Medical University Hospital',
  // 高德没有「澳门大学心理学系诊所」这个医疗条目，取心理学系所在的社科楼（横琴校区，
  // POI 的 pname 写广东省、typecode 是学校，链路上为这一条放行了省界校验）。
  '澳门大学心理学系诊所': '澳门大学社会科学学院',
  '澳门心理卫生中心': '澳門心理衛生中心',
  // 以下四家原文名与高德收录名不一致，按原表字面查不到，属名称差异而非机构缺失。
  // 河南省精神卫生中心与新乡医学院第二附属医院是同一家的两个名号，现已更名河南医药大学第二附属医院。
  '河南省精神卫生中心/新乡医学院第二附属医院': '河南医药大学第二附属医院',
  // 原表把省与市连写进机构名（河北唐山…），高德收录名不带行政区前缀。
  '河北唐山华北理工大学附属医院': '华北理工大学附属医院',
  '甘肃天水市第三人民医院': '天水市第三人民医院',
  // 原文写「冉生」，高德收录为同音的「冉升医院」。
  '北海冉生精神病医院（私立）': '北海冉升医院',
  // 桂林医学院附属医院已更名桂林医科大学第一附属医院；原文没写院区，取乐群路15号的院本部（乐群院区）。
  '桂林医学院附属医院': '桂林医科大学第一附属医院（乐群院区）',
  // 香港明德医院即山顶加列山道41号的明德国际医院，高德只收后者这个名字；
  // 只写「明德国际医院」会先命北京那家，带上城市限定词才能落到香港。
  '明德医院': '香港明德国际医院',
}

/** 港澳台在高德里按「境外」计费：带 city 参数会被判为无境外权限（infocode 20011），不带 city 才可检索。 */
const ABROAD_REGIONS = new Set(['香港', '澳门', '台湾'])

export function searchCity(target: LocationTarget): string {
  const cities: Record<string, string> = {
    '中国医药大学附设医院': '台中市',
    '成功大学医学院附设医院': '台南市',
    '苏州广济医院（在吴中人民医院出诊）': '苏州市',
    // 原文把城市写在机构名里，地区栏却是空的；不带 city 会返回几十条同名候选。
    '南京 泰康仙林鼓楼医院': '南京市',
    '天津市公安局安康医院': '天津市',
    '山东省千佛山医院': '济南市',
    // 广脑的主院区在芳村；不带 city 时同名/分院候选过多。
    '广州医科大学附属脑科医院': '广州市',
    // 来源把桂林写进了云南那一栏，机构本身在桂林市。
    '云南 桂林医学院附属医院': '桂林市',
    // 带省级 city 查「兰州大学第二医院」时，历史证据里落下的是「本部生殖医学中心」；
    // 指定兰州市后首条即医院正名（萃英门82-176号）。
    '兰州大学第二医院': '兰州市',
    '甘肃 兰州大学第二医院': '兰州市',
  }
  // 港澳台不能传 city，否则一律 INSUFFICIENT_ABROAD_PRIVILEGES；结果仍按 pname 限定在本地。
  if (ABROAD_REGIONS.has(searchRegion(target))) return ''
  const hint = target.name.match(/（(保定|青岛|南昌)）/u)?.[1]
  return cities[target.name] ?? (hint ? `${hint}市` : searchRegion(target))
}

const BUILDING = /门诊|急诊|住院|病房|楼|病区|科室|药房|停车|入口|出口|大厅|诊疗|体检|急救|科$/u
const AUXILIARY = /超市|食堂|便利店|美容中心|护理之家|医疗\d+区|解剖室|眼视光部|餐厅|商品部|核振中心|药店|健康管理|服务站|公司|办公室|宿舍|公交站|地铁站|美发|献血屋/u

export function siteCandidates(pois: Poi[]): Poi[] {
  return pois.filter(poi => !BUILDING.test(poi.name) && !AUXILIARY.test(poi.name))
}

export function normalizedName(name: string): string {
  return name.replace(/^首都医科大学附属/u, '')
    .replace(/^国立/u, '')
    // 港澳台的机构名常带地名前缀（「香港明德国际医院」），而 POI 名里未必有：
    // 去掉前缀再比，才不会因为多两个字把同一家判成不同家。
    .replace(/^(?:香港|澳门|澳門|台湾)/u, '')
    .replace(/^北大国际/u, '北京大学国际')
    .replace(/^郑大一附院/u, '郑州大学第一附属医院')
    .replace(/精卫$/u, '精神卫生中心')
    .replace(/医院东区$/u, '医院东院区')
    .replace(/芳村(?:总院|院区)?/u, '芳村')
    .replace(/[\s\p{Cf}（）()·市：:]/gu, '')
}

export function selectPoi(target: LocationTarget, pois: Poi[], requireUniqueWithoutRegion = false): LocationResult {
  const matchedName = searchName(target.name)
  const base: LocationResult = { name: target.name, report_ids: target.report_ids, region: target.region, matched_name: matchedName, status: 'not_found', reason: '高德候选尚未匹配到机构名称', candidates: pois }
  if (/^(北京大学第六医院|北大六院)$/u.test(target.name)) {
    return { ...base, status: 'ambiguous', reason: '北大六院设海淀、昌平院区，来源未指明院区' }
  }
  if (target.name === '山东省精卫（青岛）' || target.name === '山东省青岛精神卫生中心') {
    return { ...base, status: 'ambiguous', reason: '已确认青岛市精神卫生中心有市北和高新院区，原文未指明出诊院区' }
  }
  if (/多点执业/u.test(target.name) || (/[／/]/u.test(target.name) && !SOURCE_NAME_EXPANSIONS[target.name])) {
    // Unreviewed lists may name distinct sites, even when the first name has an exact POI.
    return { ...base, status: 'ambiguous', reason: '原文并列多个名称，须确认是同一机构或指明出诊地点' }
  }
  const wanted = normalizedName(matchedName.replace(/(?:保定|青岛|南昌)$/u, ''))
  const hint = target.name.match(/（(保定|青岛|南昌|海南)）/u)?.[1]
  const region = searchRegion(target)
  const located = pois.filter(poi => {
    if (!poi.location || !poi.address || !poi.pname) return false
    const macauManaged = target.name === '澳门大学心理学系诊所' && /由澳门特别行政区.*管辖/u.test(`${poi.name}${poi.address}`)
    if (!macauManaged && region && poi.pname.replace(/省|市|壮族自治区|维吾尔自治区|回族自治区|自治区|特别行政区/gu, '') !== region.replace(/省|市|壮族自治区|维吾尔自治区|回族自治区|自治区|特别行政区/gu, '')) return false
    const city = searchCity(target)
    if (city && city !== region && !`${poi.cityname}${poi.address}`.includes(city.replace(/市$/u, ''))) return false
    return !hint || `${poi.pname}${poi.cityname}${poi.address}`.includes(hint)
  })
  const names = /在.+出诊/u.test(target.name) ? [wanted] : [wanted, normalizedName(target.name.replace(/（[^）]*）/gu, ''))]
  const scoreName = (name: string, wanted: string) => {
    if (name === wanted) return 100
    if (name.startsWith(wanted) || wanted.startsWith(name)) return 85
    if (name.includes(wanted)) return 78
    let common = 0
    while (common < Math.min(name.length, wanted.length) && name[common] === wanted[common]) common++
    return Math.min(50, common * 6)
  }
  const score = (poi: Poi) => Math.max(...names.map(name => scoreName(normalizedName(poi.name), name)))
  // 高德把「国立台湾大学医学院附设医院西址」这类总院门牌点归在 110200（政务/门牌类），
  // 按「医院名必须是 09 医疗类」一刀切会把唯一的正址筛掉。名字与原文完全相等的候选不再按类别排除。
  const candidates = siteCandidates(located).filter(poi => !/医院|附院/u.test(target.name) || poi.typecode.startsWith('09') || normalizedName(poi.name) === wanted)
  const ranked = candidates.map(poi => ({ poi, score: score(poi) })).filter(item => item.score >= 25).sort((a, b) => b.score - a.score)
  if (/(?:院区|分院|芳村|[东西]址|医院[东西南北]区)/u.test(matchedName)) {
    // A base-name match or a shared campus suffix does not establish the site.
    const campuses = ranked.filter(item => normalizedName(item.poi.name) === wanted)
    return campuses.length === 1
      ? { ...base, status: 'geocoded', reason: '匹配院区名称', selection_rule: 'explicit-campus', chosen: campuses[0].poi }
      : { ...base, reason: '高德候选未唯一匹配指定院区' }
  }
  if (requireUniqueWithoutRegion && !region && ranked.filter(item => item.score === 100).length !== 1) {
    return { ...base, reason: '原文地区空缺，高德未返回唯一的同名机构' }
  }
  const exact = ranked.find(item => item.score === 100)
  // 名字与原文完全相等时直接采用：这是最强证据，不能被「带院本部字样的子科室」抢走
  // （「兰州大学第二医院本部生殖医学中心」里也有「院本部」，但它是一栋生殖中心，不是医院本体）。
  const primary = ranked.find(item => item.score >= 85 && /(?:总院|院本部|主院区)$/u.test(normalizedName(item.poi.name)))
  const selected = exact ?? primary ?? ranked[0]
  if (!selected) {
    const building = located.find(poi => (!/医院|附院/u.test(target.name) || poi.typecode.startsWith('09')) && !AUXILIARY.test(poi.name) && names.some(name => normalizedName(poi.name).startsWith(name)))
    return building ? { ...base, status: 'geocoded', reason: '采用高德院内医疗建筑位置', selection_rule: 'medical-building', chosen: building } : base
  }
  if (target.name === '澳门大学心理学系诊所') return { ...base, status: 'geocoded', reason: '采用心理学系所在社会科学学院建筑点', selection_rule: 'institution-building', chosen: selected.poi }
  const rule = /在.+出诊/u.test(target.name) ? 'visit-site' : selected === exact ? 'base-name' : selected === primary ? 'main-campus' : 'best-score'
  return { ...base, status: 'geocoded', reason: rule === 'visit-site' ? '匹配原文出诊地点' : '按高德主体/本部及名称匹配选取机构代表位置', selection_rule: rule, chosen: selected.poi }
}

export async function searchAmap(key: string, keywords: string, city: string, request = fetch): Promise<{ pois: Poi[]; requests: number }> {
  const pois: Poi[] = []
  let pages = 1
  for (let page = 1; page <= pages; page++) {
    const params = new URLSearchParams({ key, keywords, city, offset: '25', page: String(page), extensions: 'base' })
    let response: Response
    try {
      response = await request(`https://restapi.amap.com/v3/place/text?${params}`, { signal: AbortSignal.timeout(20000) })
    } catch (error) {
      const cause = error as Error & { cause?: { code?: string } }
      throw new Error(`高德网络请求失败：${cause.name}${cause.cause?.code ? `/${cause.cause.code}` : ''}`)
    }
    if (!response.ok) throw new Error(`高德 HTTP ${response.status}`)
    const body = await response.json() as { status: string; info: string; infocode: string; count: string; pois?: Poi[] }
    if (body.status !== '1') throw new Error(`高德 HTTP ${response.status}, status=${body.status}, infocode=${body.infocode}, info=${body.info.replaceAll(key, '[redacted]')}`)
    for (const raw of body.pois ?? []) {
      const poi = Object.fromEntries(['id', 'name', 'address', 'location', 'pname', 'cityname', 'adcode', 'typecode'].map(field => [field, typeof raw[field as keyof Poi] === 'string' ? raw[field as keyof Poi] : ''])) as Poi
      pois.push(poi)
    }
    pages = Math.max(1, Math.ceil(Number(body.count) / 25))
    if (page < pages) await new Promise(resolve => setTimeout(resolve, 1100))
  }
  return { pois, requests: pages }
}

export function linkLocationReports(reports: Report[], run: LocationRun, extra: { name: string; region: string }[] = []): Report[] {
  const targets = locationTargets(reports, extra)
  if (run.results.length !== targets.length) throw new Error('定位清单没有覆盖全部原文机构')
  const byTarget = new Map(run.results.map(result => [targetKey(result.name, result.region), result]))
  if (byTarget.size !== targets.length) throw new Error('定位清单存在重复机构')
  const links = new Map<string, string>()
  for (const target of targets) {
    const result = byTarget.get(targetKey(target.name, target.region))
    if (!result || JSON.stringify(result.report_ids) !== JSON.stringify(target.report_ids)) {
      throw new Error(`定位清单与来源对应不符：${target.name}`)
    }
    if (result.status === 'geocoded') {
      if (!result.chosen || !result.selection_rule || !result.candidates.some(poi => JSON.stringify(poi) === JSON.stringify(result.chosen))) throw new Error(`定位缺少候选依据或选点规则：${target.name}`)
    } else if (result.chosen) throw new Error(`未确定机构不能关联坐标：${target.name}`)
    const hospitalId = locatedHospitalId(target, run)
    if (hospitalId) for (const id of target.report_ids) links.set(id, hospitalId)
  }
  return reports.map(report => {
    const hospitalId = links.get(baseReportId(report.id))
    return hospitalId ? { ...report, hospital_id: hospitalId } : { ...report }
  })
}
