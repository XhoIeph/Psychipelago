import standard from './pcl5epinet.js';

export default {
  ...standard,
  meta: {
    ...standard.meta,
    id: 'pcl5lec', fullName: '创伤后应激障碍检查量表（附 LEC-5 与 Criterion A）',
    formVersion: 'pcl5lec-zh-site-1',
    description: '先填写生活事件清单和创伤事件问题，再回顾过去一个月的 20 项症状。',
    attribution: { url: 'https://www.ptsd.va.gov/professional/assessment/documents/PCL-5_LEC_criterionA.pdf' },
  },
};
