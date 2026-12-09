import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mapHospitalInputs, wgs84ToGcj02, gcjCoordinateTree } from '../lib/map-coordinates.ts'
import { indexMapLeads, reportHospitalIds } from '../lib/map-lead-records.ts'
import { gcj02ToWgs84 } from '../scripts/geocode-hospitals.ts'
import { MAP_MAX_ZOOM, MapPoint, project, unproject, fitMapBounds } from '../lib/map-camera.ts'
import { chinaViewportKeep, constrainChinaCenter } from '../lib/map-sidebar.ts'

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const hospitals = read('../data/curated/hospitals.json').items
const allReports = read('../data/curated/reports.json').items
const reports = allReports.filter(report => report.status === 'published')
const saved = read('../data/generated/locations.json').results
const leadTypeCounts = items => ({
  public_message: items.filter(report => report.lead_type === 'public_message').length,
  patient_feedback: items.filter(report => report.lead_type === 'patient_feedback').length,
})

test('每个有坐标的机构恰好一个点，点数等于已定位的逐机构关联数', () => {
  const before = structuredClone(hospitals)
  const points = mapHospitalInputs(hospitals, reports, saved)
  const located = hospitals.filter(hospital => hospital.coordinates).map(hospital => hospital.id).sort()
  assert.deepEqual(points.map(point => point.id).sort(), located, '有坐标的机构与地图点必须一一对应')
  const locatedIds = new Set(located)
  const publishedAssociations = reports.reduce((sum, report) =>
    sum + reportHospitalIds(report).filter(id => locatedIds.has(id)).length, 0)
  assert.equal(points.reduce((sum, point) => sum + point.leads, 0), publishedAssociations)
  for (const point of points) {
    const source = saved.find(result => result.status === 'geocoded' && result.hospital_id === point.id)
    assert.deepEqual([point.lng, point.lat], source.chosen.location.split(',').map(Number))
  }
  assert.deepEqual(hospitals, before)
  // 成对回归：同一份数据少一条线索，断言必须变红。少了这一条，上面两行就可能两边一起自动
  // 跟着变、等于没断言。
  const dropped = mapHospitalInputs(hospitals, reports.slice(1), saved).reduce((sum, point) => sum + point.leads, 0)
  assert.notEqual(dropped, publishedAssociations, '少一条已发布关联时点位关联总数必须变化')
})

test('省界只在地图适配层转 GCJ-02，与已有逆转换相符', () => {
  for (const [lng, lat] of [[116.4,39.9], [121.5,31.2], [87.6,43.8], [113.5,22.2]]) {
    const gcj = wgs84ToGcj02(lng, lat)
    const wgs = gcj02ToWgs84(gcj[0], gcj[1])
    assert.ok(Math.abs(wgs[0] - lng) < .000002)
    assert.ok(Math.abs(wgs[1] - lat) < .000002)
  }
  const original = [[[[116.4,39.9],[116.5,40]]]]
  const converted = gcjCoordinateTree(original)
  assert.deepEqual(converted[0][0][0], wgs84ToGcj02(116.4,39.9))
  assert.deepEqual(original[0][0][0], [116.4,39.9])
  assert.deepEqual(wgs84ToGcj02(0,0), [0,0])
})

test('投影世界宽度与官方 SDK z5 的 8192px 相同，往返无缩放偏移', () => {
  assert.equal(4 * (project([0,90],5).x - project([0,0],5).x),8192)
  for (const zoom of [2,3,6.7,10,12,15,20]) {
    const point = { lat:39.9, lng:116.4 }, actual = unproject(project(point,zoom),zoom)
    assert.ok(Math.abs(actual.lat-point.lat) < 1e-10)
    assert.ok(Math.abs(actual.lng-point.lng) < 1e-10)
  }
})

test('全国构图装入桌面与窄屏，边界约束不产生反向区间', () => {
  const bounds = [{lat:17.5,lng:73},{lat:53.8,lng:135.5}]
  for (const [width,height,inset] of [[1280,720,380],[390,844,0],[320,720,0]]) {
    const size = new MapPoint(width,height)
    const frame = fitMapBounds(bounds,size,inset,[80,136,16,16])
    const camera = { project,unproject,getSize:()=>size,getZoom:()=>frame.zoom }
    for (const point of bounds) {
      const screen = project(point,frame.zoom).subtract(project(frame.center,frame.zoom)).add(size.divideBy(2))
      assert.ok(screen.x >= inset+15 && screen.x <= width-15)
      assert.ok(screen.y >= 79 && screen.y <= height-135)
    }
    // 取景约束只要求中国至少留 48px 在屏内，往四个方向拖到极限都不能把中国整个推出去。
    const nw = project({ lat: bounds[1].lat, lng: bounds[0].lng }, frame.zoom)
    const se = project({ lat: bounds[0].lat, lng: bounds[1].lng }, frame.zoom)
    for (const target of [{ lat: 35, lng: 0 }, { lat: 35, lng: 180 }, { lat: 0, lng: 105 }, { lat: 70, lng: 105 }]) {
      const mid = project(constrainChinaCenter(camera, target, 48), frame.zoom)
      const visibleW = Math.min(width, se.x - (mid.x - width / 2)) - Math.max(0, nw.x - (mid.x - width / 2))
      const visibleH = Math.min(height, se.y - (mid.y - height / 2)) - Math.max(0, nw.y - (mid.y - height / 2))
      assert.ok(visibleW >= 47.9 && visibleH >= 47.9, `${width}×${height} 拖到 ${target.lat},${target.lng} 后中国只剩 ${visibleW}×${visibleH}`)
    }
  }
})

test('国内地图拖动边缘按视口比例保留中国范围', () => {
  const bounds = [{ lat: 17.5, lng: 73 }, { lat: 53.8, lng: 135.5 }]
  for (const [width, height] of [[320, 568], [390, 844], [1440, 960]]) {
    const size = new MapPoint(width, height)
    const frame = fitMapBounds(bounds, size, 0, [12, 12, 12, 12])
    const keep = chinaViewportKeep(size)
    const camera = { project, unproject, getSize: () => size, getZoom: () => frame.zoom }
    const nw = project({ lat: bounds[1].lat, lng: bounds[0].lng }, frame.zoom)
    const se = project({ lat: bounds[0].lat, lng: bounds[1].lng }, frame.zoom)
    for (const target of [{ lat: 35, lng: 0 }, { lat: 35, lng: 180 }, { lat: 0, lng: 105 }, { lat: 70, lng: 105 }]) {
      const center = project(constrainChinaCenter(camera, target, keep), frame.zoom)
      const left = center.x - width / 2, top = center.y - height / 2
      const visibleW = Math.min(width, se.x - left) - Math.max(0, nw.x - left)
      const visibleH = Math.min(height, se.y - top) - Math.max(0, nw.y - top)
      assert.ok(visibleW >= keep - .1 && visibleH >= keep - .1, width + '×' + height + ' 视口应保留至少 ' + keep + 'px 中国范围')
    }
  }
})

test('小范围构图不再被旧12级截断，仍遵守统一20级上限', () => {
  const frame=fitMapBounds([{lat:40.8168,lng:111.69},{lat:40.8168001,lng:111.6900001}],new MapPoint(1280,720),380,[0,0,0,0])
  assert.equal(frame.zoom,MAP_MAX_ZOOM)
  assert.equal(frame.zoom,20)
})

test('青岛只保留已定位机构点，本轮市北线索复用原点且高新院区不挂点', () => {
  const points = mapHospitalInputs(hospitals, reports, saved)
  const qingdao = points.find(point => point.name === '青岛市精神卫生中心（市北院区）')
  const cityNorth = allReports.filter(report => report.hospital_name_raw === '青岛精神卫生中心（市北院区）')
  assert.match(qingdao.address, /南京路299号/u)
  assert.equal(qingdao.leads, 2)
  assert.deepEqual(leadTypeCounts(cityNorth), { public_message: 1, patient_feedback: 1 })
  assert.ok(cityNorth.every(report => report.status === 'published' && reportHospitalIds(report).includes(qingdao.id)))
  assert.equal(points.filter(point => point.name.includes('青岛市精神卫生中心')).length, 1)
  assert.equal(points.some(point => point.name.includes('高新院区')), false)
})

test('保留本轮明确出现的江村院区，移除本轮没有来源的青山湖独立点', () => {
  const points = mapHospitalInputs(hospitals, reports, saved)
  const jiangcun = points.find(item => item.id === 'kdocs-amap-b00140hu1c')
  const jiangcunLeads = reports.filter(report => reportHospitalIds(report).includes(jiangcun.id))
  assert.ok(jiangcun.name.includes('江村院区'))
  assert.ok(jiangcun.address.includes('广花二路800号'))
  assert.equal(jiangcun.leads, 1)
  assert.deepEqual(leadTypeCounts(jiangcunLeads), { public_message: 1, patient_feedback: 0 })
  assert.equal(points.some(item => item.name.includes('青山湖院区')), false)
  assert.equal(hospitals.some(item => item.name.includes('青山湖院区')), false)
})

test('北大六院按院区分挂线索', () => {
  const points = mapHospitalInputs(hospitals, reports, saved)
  const campuses = points.filter(point => /北大六院|北京大学第六医院/u.test(point.name))
  const byCampus = Object.fromEntries(campuses.map(point => [
    point.name,
    reports.filter(report => reportHospitalIds(report).includes(point.id)),
  ]))
  assert.deepEqual(campuses.map(point => [point.name, point.address, point.leads]), [
    ['北京大学第六医院（昌平院区）', '科学园路2号', 3],
    ['北京大学第六医院海淀院区', '花园北路51号', 7],
  ])
  const sourceLeads = allReports.filter(report => report.hospital_name_raw === '北京大学第六医院')
  assert.equal(sourceLeads.length, 10)
  assert.ok(sourceLeads.every(report => report.status === 'published'))
  assert.deepEqual(leadTypeCounts(byCampus['北京大学第六医院（昌平院区）']), { public_message: 1, patient_feedback: 2 })
  assert.deepEqual(leadTypeCounts(byCampus['北京大学第六医院海淀院区']), { public_message: 2, patient_feedback: 5 })
  assert.equal(byCampus['北京大学第六医院海淀院区'].length + byCampus['北京大学第六医院（昌平院区）'].length, sourceLeads.length)
})

test('两条多地点来源仍各是一条记录，并各关联两处已确认机构', () => {
  const expectedSites = new Map([
    ['暨南大学附属第一医院东圃院区（广州华侨医院）/江门市中心医院', ['暨南大学附属第一医院(东圃院区)', '江门市中心医院']],
    ['贵州省人民医院/赫章县人民医院', ['贵州省人民医院', '赫章县人民医院']],
  ])
  const multiSiteReports = reports.filter(report => report.hospital_ids?.length)
  assert.equal(multiSiteReports.length, expectedSites.size)

  const points = mapHospitalInputs(hospitals, reports, saved)
  const leadsByHospital = indexMapLeads(reports)
  for (const [sourceName, expectedNames] of expectedSites) {
    const matches = multiSiteReports.filter(report => report.hospital_name_raw === sourceName)
    assert.equal(matches.length, 1, sourceName + ' 必须保持为一条公开记录')
    const [report] = matches
    const siteIds = reportHospitalIds(report)
    const siteNames = siteIds.map(id => hospitals.find(hospital => hospital.id === id)?.name)
    assert.deepEqual(siteNames, expectedNames)
    assert.equal(siteIds.length, 2)
    for (const id of siteIds) {
      assert.ok(points.some(point => point.id === id), sourceName + ' 的已确认机构必须有对应图钉')
      assert.equal(leadsByHospital.get(id)?.filter(lead => lead.id === report.id).length, 1)
    }
    assert.equal(allReports.filter(item => item.id === report.id).length, 1)
  }
})
