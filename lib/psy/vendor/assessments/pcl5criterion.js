import standard from './pcl5epinet.js';

export default {
  ...standard,
  meta: {
    ...standard.meta,
    id: 'pcl5criterion', fullName: '创伤后应激障碍检查量表（附 Criterion A）',
    formVersion: 'pcl5criterion-zh-site-1',
    description: '先完成创伤事件问题，再回顾过去一个月的 20 项症状。',
    attribution: { url: 'https://www.ptsd.va.gov/professional/assessment/documents/PCL5_criterionA_form.PDF' },
  },
};
