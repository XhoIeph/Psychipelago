import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assertCandidate,
  assertManualPickAllowed,
  candidateViews,
  exactNameCount,
  filterCandidates,
  findLocationUse,
  hospitalAutoLocated,
  readHospitalLocation,
  readManualEntry,
} from '../tools/console/geo.ts'

const entryFor = (overrides = {}) => ({
  hospital_id: 'h1',
  name: '示例医院',
  status: 'queried',
  queried_at: '2026-11-11',
  query: { keywords: '示例医院', city: '北京' },
  candidates: [
    { id: 'B1', name: '示例医院', pname: '北京市', cityname: '北京市', adname: '海淀区', address: '某路 1 号', typecode: '090101', location: '116.1,39.9' },
    { id: 'B2', name: '示例医院东院', pname: '北京市', cityname: '北京市', adname: '朝阳区', address: '某路 2 号', typecode: '090101', location: '116.2,39.8' },
    { id: 'B3', name: '别的医院', pname: '北京市', cityname: '北京市', adname: '西城区', address: '某路 3 号', typecode: '090101', location: '116.3,39.7' },
  ],
  shortlist: ['B1'],
  ...overrides,
})

function root(entries = [], hospitals = []) {
  const dir = mkdtempSync(join(tmpdir(), 'console-geo-'))
  const locations = join(dir, 'data', 'evidence', 'locations')
  mkdirSync(locations, { recursive: true })
  writeFileSync(
    join(locations, 'amap-manual.json'),
    JSON.stringify({ schema_version: '1.0.0', provider: 'amap', entries }, null, 2),
    'utf8',
  )
  const curated = join(dir, 'data', 'curated')
  mkdirSync(curated, { recursive: true })
  writeFileSync(join(curated, 'hospitals.json'), JSON.stringify({ items: hospitals }, null, 2), 'utf8')
  return dir
}

test('候选按高德原样展示，shortlist 只做提示', () => {
  const record = readManualEntry(root([entryFor()]), 'h1')
  const list = candidateViews(record)
  assert.equal(list.length, 3)
  assert.equal(list[0].name, '示例医院')
  assert.equal(list[0].region, '北京市 北京市 海淀区')
  assert.equal(list[0].typecode, '090101')
  assert.equal(list[0].shortlisted, true)
  assert.equal(list[1].shortlisted, false)
  assert.equal(list[0].usedBy, null)
})

test('没有查询记录时候选为空', () => {
  assert.deepEqual(candidateViews(readManualEntry(root([]), 'h1')), [])
})

test('只能在已查询的候选里选定', () => {
  const record = readManualEntry(root([entryFor()]), 'h1')
  assert.equal(assertCandidate(record, 'B2').id, 'B2')
  assert.throws(() => assertCandidate(record, 'B9'), /不在这次查询结果里/u)
  assert.throws(() => assertCandidate(null, 'B1'), /先点「查候选」/u)
})

test('名称过滤只筛显示，完全一致单独计数', () => {
  const record = readManualEntry(root([entryFor()]), 'h1')
  const views = candidateViews(record)
  assert.equal(views.length, 3)
  assert.equal(filterCandidates(views, '东院').length, 1)
  assert.equal(filterCandidates(views, '示例').length, 2)
  assert.equal(filterCandidates(views, '   ').length, 3)
  assert.equal(exactNameCount(views, '示例医院'), 1)
  assert.equal(exactNameCount(views, '示例医院东院'), 1)
  assert.equal(exactNameCount(views, '不存在'), 0)
})

test('同一坐标被别家占用时要能报出是谁', () => {
  const dir = root(
    [
      entryFor(),
      entryFor({ hospital_id: 'h2', name: '占位医院', chosen: { id: 'X1', name: '占位医院', location: '116.5,39.5' } }),
    ],
    [
      { id: 'h3', name: '已有坐标医院', coordinates: { lat: 39.4, lng: 116.6 } },
      { id: 'h1', name: '示例医院', coordinates: { lat: 40.1, lng: 116.9 } },
    ],
  )
  assert.deepEqual(findLocationUse(dir, 'h1', '116.5,39.5'), { hospitalId: 'h2', name: '占位医院' })
  assert.deepEqual(findLocationUse(dir, 'h1', '116.6,39.4'), { hospitalId: 'h3', name: '已有坐标医院' })
  assert.equal(findLocationUse(dir, 'h1', '116.9,40.1'), null)
  assert.equal(findLocationUse(dir, 'h1', undefined), null)
})

test('已有自动定位的机构不允许人工覆盖，新建机构可以改选', () => {
  const dir = root(
    [],
    [
      { id: 'auto', name: '自动定位医院', coordinates: { lat: 39.9, lng: 116.4 }, coordinates_source: 'geocoded' },
      { id: 'manual', name: '人工定位医院', coordinates: { lat: 39.8, lng: 116.3 }, coordinates_source: 'manual' },
      { id: 'centroid', name: '省级近似医院', coordinates: { lat: 39.7, lng: 116.2 }, coordinates_source: 'province-centroid' },
      { id: 'empty', name: '新建医院', coordinates: null },
    ],
  )
  assert.equal(hospitalAutoLocated(dir, 'auto'), true)
  assert.equal(hospitalAutoLocated(dir, 'manual'), false)
  assert.equal(hospitalAutoLocated(dir, 'centroid'), false)
  assert.equal(hospitalAutoLocated(dir, 'empty'), false)
  assert.throws(() => assertManualPickAllowed(dir, 'auto'), /人工选点不会覆盖/u)
  assert.doesNotThrow(() => assertManualPickAllowed(dir, 'manual'))
  assert.doesNotThrow(() => assertManualPickAllowed(dir, 'centroid'))
  assert.doesNotThrow(() => assertManualPickAllowed(dir, 'empty'))

  // 判据是「来源是 geocoded」，不是「有坐标就拦」——后者会把省级近似位置静默锁死。
  assert.equal(readHospitalLocation(dir, 'centroid').source, 'province-centroid')
  assert.equal(readHospitalLocation(dir, 'centroid').coordinates?.lat, 39.7)
  assert.equal(readHospitalLocation(dir, 'empty').source, null)
})
