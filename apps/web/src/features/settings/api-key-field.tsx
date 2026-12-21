import { useId, useState } from 'react'
import { Eye, EyeOff, ArrowUpRight } from 'lucide-react'
import { settingsControlClass } from './settings-ui'
import { cn } from '@/lib/utils'

const hints = {
  bailian:
    '请使用百炼标准 API Key，不支持 Token Plan 或 Coding Plan 套餐密钥。',
  models: '请使用方舟标准 API Key，不支持 Agent Plan 或 Coding Plan 套餐密钥。',
  speech: '请使用豆包语音控制台的 API Key，支持资源包抵扣或按量后付费。',
  webSearch: '请使用豆包搜索按量后付费密钥。订阅密钥不支持网页读取。',
}
export function ApiKeyField({
  provider,
  service,
  value,
  onChange,
  label = 'API Key',
  href,
  disabled,
}: {
  provider: string
  service: 'models' | 'speech' | 'webSearch'
  value: string
  onChange: (value: string) => void
  label?: string
  href?: string | undefined
  disabled?: boolean
}) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const invalid = provider === 'bailian' && /^sk-sp-/i.test(value.trim())
  const hint =
    provider === 'bailian'
      ? hints.bailian
      : provider === 'volcengine'
        ? hints[service]
        : ''
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-body font-medium">
        <label htmlFor={id}>{label}</label>
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center text-meta text-primary"
          >
            获取 API Key
            <ArrowUpRight className="size-4" />
          </a>
        )}
      </div>
      <div className="relative">
        <input
          id={id}
          className={cn(
            settingsControlClass,
            'pr-10 aria-invalid:border-destructive',
          )}
          autoComplete="off"
          type={visible ? 'text' : 'password'}
          value={value}
          disabled={disabled}
          placeholder={'输入' + label}
          onChange={e => onChange(e.target.value)}
          maxLength={4096}
          aria-invalid={invalid}
          aria-describedby={hint ? id + '-hint' : undefined}
        />
        <button
          type="button"
          aria-label={(visible ? '隐藏 ' : '显示 ') + label}
          disabled={disabled}
          className="absolute inset-y-0 right-0 px-3 text-muted-foreground"
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {hint && (
        <p
          id={id + '-hint'}
          role={invalid ? 'alert' : undefined}
          className={cn(
            'text-caption text-muted-foreground',
            invalid && 'text-destructive',
          )}
        >
          {invalid
            ? '这是百炼套餐密钥。请到百炼北京业务空间获取标准 API Key。'
            : hint}
        </p>
      )}
    </div>
  )
}
