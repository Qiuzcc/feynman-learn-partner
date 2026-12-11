import { Settings } from 'lucide-react'

import {
  Placeholder,
  type PlaceholderPageProps,
} from '@/components/workspace/placeholder'

export function SettingsPlaceholder(props: PlaceholderPageProps) {
  return (
    <Placeholder
      {...props}
      title="设置"
      description="入口在左下角齿轮，同样占满左侧边栏之外的全部区域。后续接入外观、模型、快捷键等设置项。"
      items={['外观', '模型与连接', '数据与导出']}
      Icon={Settings}
    />
  )
}
