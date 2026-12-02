import items from '../pid5bf-items.js';

export default {
  meta: {
    id: 'pid5bf', name: 'PID-5-BF', fullName: 'DSM-5 人格量表（成人简版）',
    englishName: 'Personality Inventory for DSM-5 — Brief Form', category: '人格与情绪调节',
    formVersion: 'pid5bf-zh-dsm5-25',
    attribution: { url: 'https://www.mhealthu.com/index.php/list_liangbiao/120/267?page=2' },
  },
  questions: items.map((text, index) => ({ id: index + 1, text })),
  defaultOptions: ['非常或经常不符合', '有时或有点不符合', '有时或有点符合', '非常或经常符合']
    .map((label, value) => ({ label, value })),
  scoring: {
    method: 'sum', dimensionMethod: 'mean', primaryMetricLabel: 'PID-5-BF 总分', primaryMetricUnit: '分',
    minScore: 0, maxScore: 75,
    dimensions: [
      { name: '负性情感', items: [8, 9, 10, 11, 15] },
      { name: '疏离', items: [4, 13, 14, 16, 18] },
      { name: '对抗', items: [17, 19, 20, 22, 25] },
      { name: '去抑制', items: [1, 2, 3, 5, 6] },
      { name: '精神质', items: [7, 12, 21, 23, 24] },
    ],
  },
};
