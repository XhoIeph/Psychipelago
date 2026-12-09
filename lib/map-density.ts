import type { Theme } from './theme'

export type DensityStat = { reports: number; doctors: number }
export type DensityScale = { maxReports: number; maxDoctors: number }

const REPORT_WEIGHT = .8
const DOCTOR_WEIGHT = .2
export const DENSITY_BAND_COUNT = 5

const densityRamp: Record<Theme, readonly string[]> = {
  light: ['#c0de9f', '#9fd5b5', '#7aba9a', '#539e68', '#246d47'],
  dark: ['#16311f', '#2a5237', '#3a6d49', '#4a8759', '#5aa06a'],
}

export const DENSITY_OPACITY: Record<Theme, number> = { light: .72, dark: .9 }

export function densityScale(stats: Record<string, DensityStat>): DensityScale {
  const values = Object.values(stats)
  return {
    maxReports: Math.max(0, ...values.map(({ reports }) => reports)),
    maxDoctors: Math.max(0, ...values.map(({ doctors }) => doctors)),
  }
}

export function densityLimits(stats: Record<string, DensityStat>) {
  const scale = densityScale(stats)
  return scale.maxReports > 0 || scale.maxDoctors > 0
    ? Array.from({ length: DENSITY_BAND_COUNT }, (_, index) => (index + 1) / DENSITY_BAND_COUNT)
    : []
}

export function densityScore(stat: DensityStat, scale: DensityScale) {
  const reportWeight = scale.maxReports > 0 ? REPORT_WEIGHT : 0
  const doctorWeight = scale.maxDoctors > 0 ? DOCTOR_WEIGHT : 0
  const availableWeight = reportWeight + doctorWeight
  if (availableWeight === 0) return 0
  const reportScore = scale.maxReports > 0 ? stat.reports / scale.maxReports : 0
  const doctorScore = scale.maxDoctors > 0 ? stat.doctors / scale.maxDoctors : 0
  return (reportScore * reportWeight + doctorScore * doctorWeight) / availableWeight
}

export function densitySwatch(theme: Theme, band: number, bands = DENSITY_BAND_COUNT) {
  const index = bands <= 1 ? 0 : Math.max(0, Math.min(DENSITY_BAND_COUNT - 1, Math.round(band * (DENSITY_BAND_COUNT - 1) / (bands - 1))))
  return densityRamp[theme][index]
}

export function densityColor(theme: Theme, score: number) {
  if (score <= 0) return 'transparent'
  const band = Math.min(DENSITY_BAND_COUNT - 1, Math.ceil(score * DENSITY_BAND_COUNT - Number.EPSILON) - 1)
  return densitySwatch(theme, band)
}
