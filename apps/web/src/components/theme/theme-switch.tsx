import { Button } from '@/components/ui/button'
import { useThemeCycle, type ThemePreference } from './use-theme-cycle'

const NEXT_LABEL: Record<ThemePreference, string> = {
  light: '切换到深色主题',
  dark: '切换到跟随系统主题',
  system: '切换到浅色主题',
}

/** 侧边栏下区的主题按钮：图标 + 当前模式名，点击切到下一个模式。 */
export function ThemeSwitch() {
  const { current, Icon, cycle } = useThemeCycle()

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-lg"
      className="text-muted-foreground hover:text-foreground gap-2"
      aria-label={NEXT_LABEL[current]}
      title={NEXT_LABEL[current]}
      onClick={cycle}
    >
      <Icon aria-hidden="true" />
    </Button>
  )
}
