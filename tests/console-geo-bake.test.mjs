import test from 'node:test'
import assert from 'node:assert/strict'
import { acceptsManualCoordinate, withManualCoordinates } from '../scripts/lib/hospitals.ts'

/**
 * 回归：`location-pick` 之后必须真的改变机构坐标。
 *
 * 之前控制台的 pick 路由只写 `amap-manual.json`、不烘焙，界面说「已写入」，
 * `hospitals.json` 里的坐标却没动——静默失效，没有测试挡不住。
 * 这里覆盖烘焙那一步的变换：人工选定的落点要被补进机构记录、来源变成 manual；
 * 已有的 geocoded 坐标不被人工点覆盖（那是规则，不是漏做）。
 *
 * 路由层的 `data:validate` 闸门由 pick 流程本身跑，沙箱端到端里核对。
 */

const hospital = (patch = {}) => ({
  id: 'h-1',
  name: '示例医院',
  aliases: [],
  adcode: '110000',
  province: '北京市',
  city: '北京市',
  level: '未知',
  category: '其他',
  departments: ['未录入'],
  trauma_service: {
    cptsd_assessment: 'unknown',
    cptsd_bpd_diagnosis: 'unknown',
    icd11_practice: 'unknown',
    evidence: [],
  },
  address: '',
  coordinates: { lat: 40.1, lng: 116.4 },
  coordinates_source: 'province-centroid',
  official_sources: [],
  last_verified_at: '2026-11-11',
  ...patch,
})

const manual = (hospitalId, location) => ({
  hospital_id: hospitalId,
  name: '示例医院',
  status: 'geocoded',
  queried_at: '2026-11-11',
  query: { keywords: '示例医院', city: '北京' },
  candidates: [],
  shortlist: [],
  chosen: { id: 'B000A0989A', name: '示例医院', location },
  picked: { by: '小雨', at: '2026-11-11' },
})

test('人工选点会替换省级近似坐标，来源变成 manual', () => {
  const input = hospital()
  assert.equal(acceptsManualCoordinate(input), true)
  const [output] = withManualCoordinates([input], [manual('h-1', '116.329899,40.066758')])
  assert.equal(output.coordinates_source, 'manual')
  // GCJ-02 -> WGS84：与高德落点同口径逆算，不期望与输入完全相等。
  assert.ok(Math.abs(output.coordinates.lat - 40.065448) < 1e-5, `lat=${output.coordinates.lat}`)
  assert.ok(Math.abs(output.coordinates.lng - 116.323755) < 1e-5, `lng=${output.coordinates.lng}`)
  assert.notDeepEqual(output.coordinates, input.coordinates)
})

test('已有 geocoded 坐标的机构不被人工选点覆盖', () => {
  const input = hospital({ coordinates: { lat: 39.9, lng: 116.3 }, coordinates_source: 'geocoded' })
  assert.equal(acceptsManualCoordinate(input), false)
  const [output] = withManualCoordinates([input], [manual('h-1', '116.329899,40.066758')])
  assert.deepEqual(output.coordinates, { lat: 39.9, lng: 116.3 })
  assert.equal(output.coordinates_source, 'geocoded')
})

test('同一落点连续烘焙两次结果相同（幂等，不会漂移）', () => {
  const once = withManualCoordinates([hospital()], [manual('h-1', '116.329899,40.066758')])
  const twice = withManualCoordinates(once, [manual('h-1', '116.329899,40.066758')])
  assert.deepEqual(twice, once)
  assert.equal(twice[0].coordinates_source, 'manual')
})
