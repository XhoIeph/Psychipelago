export const PSY_FILTERS = [
  { id: 'all', label: '全部量表', category: null },
  { id: 'trauma', label: '创伤与解离', category: '创伤与解离' },
  { id: 'personality', label: '人格与情绪调节', category: '人格与情绪调节' },
  { id: 'support', label: '其他', category: '伴随困扰与支持' },
] as const

export function psyCategoryLabel(category: string) {
  return PSY_FILTERS.find((filter) => filter.category === category)?.label ?? category
}
