import test from 'node:test'
import assert from 'node:assert/strict'
import { locationTargets, reusableLocation, resumeLocationRun, searchCity, searchName, searchRegion, selectPoi, searchAmap, linkLocationReports, sourceNameAliases } from '../scripts/lib/amap.ts'
import { gcj02ToWgs84, hospitalsFromRun } from '../scripts/geocode-hospitals.ts'

const target = { name: '北京回龙观医院', region: '', report_ids: ['kdocs-test-p1-l1'] }
const poi = { id: 'B001', name: '首都医科大学附属北京回龙观医院', location: '116.3,40.1', address: '南店路7号', pname: '北京市', cityname: '北京市', adcode: '', typecode: '090210' }

test('resume reuses completed results and only leaves unfinished targets for lookup', () => {
  const previous = {
    source_batch: 'test-batch', generated_at: '2026-12-08T10:00:00Z', requests: 7, requests_total: 19,
    results: [
      { ...target, report_ids: ['old-report'], status: 'geocoded', reason: 'confirmed', candidates: [poi], chosen: poi },
      { ...target, name: 'Other Hospital', report_ids: ['old-unlinked'], status: 'ambiguous', reason: 'two campuses', candidates: [poi] },
    ],
  }
  const resumed = resumeLocationRun([
    { ...target, report_ids: ['current-report'] },
    { ...target, name: 'Other Hospital', report_ids: ['current-unlinked'] },
    { ...target, name: 'New Hospital', report_ids: ['new-report'] },
  ], previous)
  assert.equal(resumed.requests, 0)
  assert.equal(resumed.requests_total, 19)
  assert.equal(resumed.results[0].status, 'geocoded')
  assert.deepEqual(resumed.results[0].report_ids, ['current-report'])
  assert.equal(resumed.results[1].status, 'ambiguous')
  assert.deepEqual(resumed.results[1].report_ids, ['current-unlinked'])
  assert.equal(resumed.results[2].status, 'not_queried')
})

test('non-location institution notes do not block an approved Amap name expansion', () => {
  assert.equal(
    searchName('上海市同济大学附属同济医院（能出具书面cptsd诊断）'),
    '同济大学附属同济医院',
  )
  assert.match(searchName('广州医科大学附属脑科医院（江村院区）'), /江村院区/u)
})

test('names that carry the city but leave the region blank stay inside that province', () => {
  const qianfoshan = { name: '山东省千佛山医院', region: '', report_ids: [] }
  assert.equal(searchName(qianfoshan.name), '山东第一医科大学第一附属医院')
  assert.equal(searchCity(qianfoshan), '济南市')
  assert.equal(searchRegion(qianfoshan), '山东')
  assert.equal(searchRegion({ name: '南京 泰康仙林鼓楼医院', region: '', report_ids: [] }), '江苏')
  assert.equal(searchRegion({ name: '天津市公安局安康医院', region: '', report_ids: [] }), '天津')
})

test('hospital aliases keep institution names, split same-site aliases, and discard prose', () => {
  assert.deepEqual(sourceNameAliases('河南省精神卫生中心/新乡医学院第二附属医院'), [
    '河南省精神卫生中心',
    '新乡医学院第二附属医院',
  ])
  assert.deepEqual(sourceNameAliases('上海市同济大学附属同济医院（可出具书面诊断意见）'), [
    '上海市同济大学附属同济医院',
  ])
  assert.deepEqual(sourceNameAliases('北大六院（多点执业说明：两地均可接诊，请先电话确认）'), [
    '北大六院',
  ])
})

test('source rows create targets even with no institution or coordinates', () => {
  assert.deepEqual(locationTargets([{ id: 'a', hospital_name_raw: '北京回龙观医院' }, { id: 'b', hospital_name_raw: '北京回龙观医院' }]), [{ name: '北京回龙观医院', region: '', report_ids: ['a', 'b'] }])
  assert.equal(selectPoi(target, [poi]).chosen.id, 'B001')
})

test('an explicit region cannot match another province and absent adcode is not a missing position', () => {
  assert.equal(selectPoi({ ...target, region: '河南省' }, [poi]).status, 'not_found')
  assert.equal(selectPoi({ ...target, region: '北京市' }, [poi]).status, 'geocoded')
})

test('reuses prior Amap locations only for the same source region and a valid current match', () => {
  const current = { ...target, region: '北京市', report_ids: ['current-report'] }
  const previous = selectPoi(current, [poi])
  const reused = reusableLocation(current, [previous])
  assert.equal(reused.chosen.id, poi.id)
  assert.deepEqual(reused.report_ids, current.report_ids)
  assert.equal(reusableLocation({ ...current, region: '河南省' }, [previous]), undefined)
  assert.equal(reusableLocation(current, [{ ...previous, chosen: { ...poi, pname: '河南省', cityname: '郑州市' } }]), undefined)
  assert.equal(reusableLocation(current, [previous, { ...previous, chosen: { ...poi, id: 'B002' } }]), undefined)
})

test('reuses a prior approved POI for an explicitly named active campus with the same pin and province', () => {
  const current = { ...target, name: '青岛精神卫生中心（市北院区）', region: '山东', report_ids: ['current-campus-report'] }
  const priorTarget = { ...target, name: '青岛市精神卫生中心', region: '山东' }
  const priorPoi = { ...poi, id: 'B02140828V', name: '青岛市精神卫生中心', pname: '山东省', cityname: '青岛市' }
  const prior = selectPoi(priorTarget, [priorPoi])
  const hospital = { id: 'kdocs-amap-b02140828v', name: '青岛市精神卫生中心（市北院区）', province: '山东省' }
  const reused = reusableLocation(current, [], [hospital])
  assert.equal(reused, undefined)
  const fromPrior = reusableLocation(current, [prior], [hospital])
  assert.equal(fromPrior.chosen.id, priorPoi.id)
  assert.deepEqual(fromPrior.report_ids, current.report_ids)
  assert.equal(reusableLocation(current, [prior], [{ ...hospital, province: '辽宁省' }]), undefined)
  assert.equal(reusableLocation(current, [prior], [{ ...hospital, id: 'custom-hospital-id' }]), undefined)
})

test('an unspecified campus uses the institution representative; explicit campus never falls back', () => {
  assert.equal(selectPoi(target, [poi, { ...poi, id: 'B002' }]).selection_rule, 'base-name')
  const campuses = [{ ...poi, name: '北京大学第六医院海淀院区' }, { ...poi, id: 'B002', name: '北京大学第六医院昌平院区' }]
  assert.equal(selectPoi({ ...target, name: '北京大学第六医院' }, campuses).status, 'ambiguous')
  assert.equal(selectPoi({ ...target, name: '北大六院' }, [campuses[1]]).status, 'ambiguous')
  assert.equal(selectPoi({ ...target, name: '北京大学第六医院（海淀院区）' }, campuses).chosen.id, 'B001')
  assert.equal(selectPoi({ ...target, chosen: poi }, []).chosen, undefined)
  assert.equal(selectPoi({ ...target, name: '北京大学第六医院（昌平院区）' }, [campuses[0]]).chosen, undefined)
})

test('hospital matching excludes shops and does not erase institution-defining province names', () => {
  assert.equal(selectPoi({ ...target, name: '广东省精神卫生中心', region: '广东省' }, [{ ...poi, name: '精神卫生中心', pname: '广东省' }]).chosen, undefined)
  assert.equal(selectPoi(target, [{ ...poi, name: '北京回龙观医院超市', typecode: '090601' }]).chosen, undefined)
  const base = { ...poi, name: '厦门大学附属中山医院', pname: '福建省', typecode: '090101' }
  assert.equal(selectPoi({ ...target, name: base.name }, [base, { ...base, id: 'SHOP', name: `${base.name}本部食堂` }]).chosen.id, 'B001')
  // 与医院正名完全相同的候选优先于「…院本部/…院区」这类子科室点：
  // 兰州大学第二医院本部生殖医学中心是一栋楼，不是这家医院。
  const second = { ...poi, name: '兰州大学第二医院', pname: '甘肃省', cityname: '兰州市' }
  assert.equal(selectPoi({ ...target, name: second.name, region: '甘肃' }, [second, { ...second, id: 'OTHER', name: '兰州大学第二医院本部生殖医学中心' }]).chosen.id, 'B001')
})

test('an explicit visiting hospital cannot use the employing hospital location', () => {
  const source = { ...target, name: '苏州广济医院（在吴中人民医院出诊）' }
  const home = { ...poi, name: '苏州市广济医院', pname: '江苏省', cityname: '苏州市' }
  assert.equal(selectPoi(source, [home]).chosen, undefined)
  const visit = { ...home, id: 'VISIT', name: '苏州市吴中人民医院' }
  assert.equal(selectPoi(source, [home, visit]).chosen.id, 'VISIT')
  assert.equal(selectPoi(source, [home, visit]).selection_rule, 'visit-site')
})

test('Macao-administered campus keeps the source administrative region and the original provider label', () => {
  const source = { name: '澳门大学心理学系诊所', region: '澳门', report_ids: ['um-source'] }
  const building = { ...poi, name: '澳门大学社会科学学院(由澳门特别行政区实施管辖)', pname: '广东省', cityname: '珠海市', address: '澳门氹仔大学大马路1号', typecode: '141201' }
  const result = selectPoi(source, [building])
  assert.equal(result.selection_rule, 'institution-building')
  assert.equal(result.chosen.pname, '广东省')
  const hospital = hospitalsFromRun({ generated_at: '2026-10-27T00:00:00Z', results: [result] })[0]
  assert.equal(hospital.adcode, '820000')
  assert.equal(hospital.name, source.name)
})

test('quota and permission failures are reported, not treated as no matches or silently retried', async () => {
  let requests = 0
  await assert.rejects(searchAmap('test-key', '测试医院', '', async () => {
    requests++
    return Response.json({ status: '0', info: 'DAILY_QUERY_OVER_LIMIT', infocode: '10003' })
  }), /HTTP 200, status=0, infocode=10003, info=DAILY_QUERY_OVER_LIMIT/)
  assert.equal(requests, 1)
  await assert.rejects(searchAmap('test-key', '测试医院', '', async () => new Response('', { status: 403 })), /HTTP 403/)
})

test('network errors never print the credential-bearing request URL', async () => {
  try {
    await searchAmap('private-test-key', '测试医院', '', async () => { throw new Error('https://restapi.amap.com/?key=private-test-key') })
    assert.fail('network error must reject')
  } catch (error) {
    assert.match(error.message, /高德网络请求失败/)
    assert.doesNotMatch(error.message, /private-test-key|https:/)
  }
})

test('a successful empty search is a valid institution-level result', async () => {
  assert.deepEqual(await searchAmap('test-key', '测试医院', '', async () => Response.json({ status: '1', info: 'OK', infocode: '10000', count: '0', pois: [] })), { pois: [], requests: 1 })
})

test('linking changes only hospital_id, and rejects incomplete or stale source mappings', () => {
  const reports = [{ id: 'kdocs-test-p1-l1', hospital_name_raw: target.name, evidence_quote: '逐字原文', verification: { level: 'unverified' } }]
  const run = { generated_at: '2026-11-09T00:00:00Z', source_batch: 'sheet-2026-11-09', requests: 1, results: [selectPoi(target, [poi])] }
  const linked = linkLocationReports(reports, run)
  assert.deepEqual(linked[0], { ...reports[0], hospital_id: 'kdocs-amap-b001' })
  assert.equal(reports[0].hospital_id, undefined)
  assert.throws(() => linkLocationReports(reports, { ...run, results: [] }), /覆盖全部/)
  assert.throws(() => linkLocationReports(reports, { ...run, results: [{ ...run.results[0], report_ids: ['old-id'] }] }), /对应不符/)
  const hospitals = hospitalsFromRun(run)
  assert.equal(hospitals[0].adcode, '110000')
  assert.deepEqual(hospitals[0].coordinates, { lng: gcj02ToWgs84(116.3, 40.1)[0], lat: gcj02ToWgs84(116.3, 40.1)[1] })
  assert.deepEqual(hospitals[0].official_sources, [])
  assert.equal(hospitals[0].trauma_service.cptsd_assessment, 'unknown')
})

test('a blank source region links only when the same institution has one confirmed POI', () => {
  const blank = { id: 'blank-region', hospital_name_raw: target.name, evidence_quote: '评价', verification: { level: 'unverified' } }
  const regional = { ...blank, id: 'regional', hospital_region: '北京市' }
  const noMatch = { ...target, report_ids: [blank.id], status: 'not_found', reason: '无候选', candidates: [] }
  const confirmed = selectPoi({ ...target, region: '北京市', report_ids: [regional.id] }, [poi])
  const run = { generated_at: '2026-11-27T00:00:00Z', source_batch: 'batch', requests: 1, results: [noMatch, confirmed] }
  const linked = linkLocationReports([blank, regional], run)
  assert.equal(linked[0].hospital_id, 'kdocs-amap-b001')
  assert.equal(linked[1].hospital_id, 'kdocs-amap-b001')
})

test('a blank source region stays unlinked when same-name POIs point to different locations', () => {
  const blank = { id: 'blank-region', hospital_name_raw: target.name, evidence_quote: '评价' }
  const beijing = { ...blank, id: 'beijing', hospital_region: '北京市' }
  const shanghai = { ...blank, id: 'shanghai', hospital_region: '上海市' }
  const noMatch = { ...target, report_ids: [blank.id], status: 'not_found', reason: '无候选', candidates: [] }
  const north = selectPoi({ ...target, region: '北京市', report_ids: [beijing.id] }, [poi])
  const southPoi = { ...poi, id: 'B002', pname: '上海市', cityname: '上海市', address: '测试路1号' }
  const south = selectPoi({ ...target, region: '上海市', report_ids: [shanghai.id] }, [southPoi])
  const run = { generated_at: '2026-11-27T00:00:00Z', source_batch: 'batch', requests: 2, results: [noMatch, north, south] }
  const linked = linkLocationReports([blank, beijing, shanghai], run)
  assert.equal(linked[0].hospital_id, undefined)
  assert.equal(linked[1].hospital_id, 'kdocs-amap-b001')
  assert.equal(linked[2].hospital_id, 'kdocs-amap-b002')
})

test('an explicit campus cannot resolve solely from the base institution or the same campus suffix', () => {
  const source = { ...target, name: '示例医院（东院区）' }
  const main = { ...poi, name: '示例医院' }
  const other = { ...poi, id: 'OTHER', name: '示例医院附属医院(东院区)' }
  const campus = { ...poi, id: 'EAST', name: '示例医院(东院区)' }
  assert.equal(selectPoi(source, [main, other]).chosen, undefined)
  assert.equal(selectPoi(source, [main, other, campus]).chosen.id, 'EAST')
  assert.equal(selectPoi(source, [campus, { ...campus, id: 'EAST2' }]).chosen, undefined)
})

test('a reviewed campus label survives aliases and keeps separate POI identities', () => {
  const main = { ...poi, id: 'NORTH', name: '示例医院' }
  const east = { ...poi, id: 'EAST', name: '示例医院东院区', address: '示例东路1号', location: '116.4,40.1' }
  const result = selectPoi({ ...target, name: '示例医院' }, [main])
  const hospitals = hospitalsFromRun({ generated_at: '2026-11-26T00:00:00Z', results: [result,
    { ...result, name: '示例医院（北院区）', campus: '北院区' },
    selectPoi({ ...target, name: '示例医院（东院区）' }, [east]),
  ] })
  assert.deepEqual(hospitals.map(hospital => [hospital.id, hospital.name]), [
    ['kdocs-amap-north', '示例医院（北院区）'], ['kdocs-amap-east', east.name],
  ])
})

test('distinct named institutions are not treated as aliases', () => {
  const exact = { ...poi, name: '示例医院(东院区)' }
  assert.equal(selectPoi({ ...target, name: '示例医院（东院区）/另一家医院' }, [exact]).status, 'ambiguous')
  assert.equal(selectPoi({ ...target, name: '示例医院、另一家医院等多点执业' }, [exact]).status, 'ambiguous')
  const alias = { ...poi, name: '河南医药大学第二附属医院' }
  assert.equal(selectPoi({ ...target, name: '河南省精神卫生中心/新乡医学院第二附属医院' }, [alias]).chosen.id, alias.id)
})

test('a Qingdao hospital name without a campus is not assigned to a campus from POI order', () => {
  const source = { ...target, name: '山东省精卫（青岛）', region: '山东' }
  const gaoxin = { ...poi, name: '青岛市精神卫生中心高新院区', pname: '山东省', cityname: '青岛市' }
  assert.equal(selectPoi(source, [gaoxin]).status, 'ambiguous')
})

test('campus-specific departments are matched independently of the parent hospital', () => {
  const reports = [
    { id: 'ward', hospital_name_raw: '北京大学第六医院', department: '临床心理病房' },
    { id: 'mixed', hospital_name_raw: '北京大学第六医院', department: '综合二科/特需门诊' },
    { id: 'general', hospital_name_raw: '北京大学第六医院', department: '精神科' },
    { id: 'clinic', hospital_name_raw: '广州医科大学附属脑科医院', department: '普通精神科门诊(江村)' },
  ]
  assert.deepEqual(locationTargets(reports).map(t => [t.name, t.report_ids]), [
    ['北京大学第六医院（昌平院区）', ['ward']],
    ['北京大学第六医院', ['mixed', 'general']],
    ['广州医科大学附属脑科医院（江村院区）', ['clinic']],
  ])
})
