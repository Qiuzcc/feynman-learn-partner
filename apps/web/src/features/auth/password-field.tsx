import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function PasswordField({
  id = 'password',
  label = '密码',
  register,
}: {
  id?: string
  label?: string
  register: boolean
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="grid gap-2">
      <label htmlFor={id}>{label}</label>
      <div className="relative">
        <input
          id={id}
          name={id}
          type={visible ? 'text' : 'password'}
          required
          minLength={register ? 8 : undefined}
          maxLength={128}
          className="pr-10"
          autoComplete={register ? 'new-password' : 'current-password'}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="absolute right-1 top-1/2 -translate-y-1/2"
          aria-label={`${visible ? '隐藏' : '显示'}${label}`}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </Button>
      </div>
    </div>
  )
}
