import type { Metadata } from 'next'
import { ResourceCatalogue } from '@/components/resources/ResourceCatalogue'

export const metadata: Metadata = {
  title: '资源｜群岛 Psychipelago',
  description: '浏览心理健康科普与转载文章。',
  alternates: { canonical: '/resources/' },
  robots: { index: false, follow: true },
}

export default function ResourcesPage() {
  return <ResourceCatalogue />
}
