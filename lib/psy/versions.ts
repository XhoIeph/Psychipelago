const VERSION_FAMILIES: Record<string, string> = {
  itq: 'itq',
  itqca: 'itq',
  pcl5: 'pcl5',
  pcl5epinet: 'pcl5',
  pcl5week: 'pcl5',
  pcl5criterion: 'pcl5',
  pcl5lec: 'pcl5',
  pid5: 'pid5',
  pid5bf: 'pid5',
}

export const VERSION_LABELS: Record<string, string> = {
  itq: '成人版',
  itqca: '儿童与青少年版（7–17 岁）',
  pcl5: 'PSYMETRA 中文题本',
  pcl5epinet: 'EPINET 简体中文版',
  pcl5week: '过去一周版 · PSYMETRA 中文题项',
  pcl5criterion: '附 Criterion A 评估',
  pcl5lec: '附 LEC-5 与 Criterion A 评估',
  pid5: '成人完整版',
  pid5bf: '成人简版',
}

export const FAMILY_DESCRIPTIONS: Record<string, string> = {
  itq: '按 ICD-11 评估创伤相关症状；成人与儿童、青少年题本分开作答。',
  pcl5: '根据 DSM-5 评估创伤后应激症状；各版本的题本、回顾时段和附加内容不同。',
  pid5: '评估成人的五个人格特质域；提供完整版与简版。',
}

export const FAMILY_TITLES: Record<string, string> = { pid5: 'DSM-5 人格量表' }

export function versionFamily(id: string): string | undefined {
  return VERSION_FAMILIES[id]
}
