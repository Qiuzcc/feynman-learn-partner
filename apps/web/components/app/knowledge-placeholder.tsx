'use client'

import { BookOpen } from 'lucide-react'

import { Placeholder, type PlaceholderPageProps } from './placeholder'

export function KnowledgePlaceholder(props: PlaceholderPageProps) {
  return (
    <Placeholder
      {...props}
      title="知识库"
      description="这里占满左侧边栏之外的全部区域，列表与详情如何分布由这个页面自己决定。当前阶段只占位，不实现数据与交互。"
      items={['文档列表（按目录 / 更新时间）', '文档详情 + 编辑器']}
      Icon={BookOpen}
    />
  )
}
