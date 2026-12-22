import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Eye, EyeOff, LoaderCircle, type LucideIcon } from 'lucide-react'
import { cx } from '@/lib/format'
import { quick, spring } from '@/lib/motion'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'primary' | 'quiet' | 'outline' | 'danger'; busy?: boolean; icon?: LucideIcon; size?: 'sm' | 'md' }
const looks = {
  primary: 'bg-accent text-on-accent font-semibold shadow-[0_1px_0_rgb(255_255_255/.35)_inset,0_6px_18px_-8px_var(--accent)] hover:brightness-[1.06]',
  outline: 'glow border border-line-strong text-text hover:border-[color-mix(in_oklab,var(--text)_34%,transparent)]',
  quiet: 'text-muted hover:bg-hover hover:text-text',
  danger: 'border border-[color-mix(in_oklab,var(--danger)_40%,transparent)] text-danger hover:bg-[color-mix(in_oklab,var(--danger)_12%,transparent)]',
}
export function Button({ look = 'outline', busy, icon: Icon, size = 'md', className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} disabled={disabled || busy} aria-busy={busy} {...rest}
      className={cx('inline-flex shrink-0 items-center justify-center gap-2 rounded-control whitespace-nowrap transition-[transform,background-color,border-color,color,filter,opacity] duration-200 ease-out active:scale-[.97] disabled:opacity-50 disabled:active:scale-100',
        size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm', looks[look], className)}>
      {busy ? <LoaderCircle size={16} className="animate-spin" /> : Icon && <Icon size={size === 'sm' ? 15 : 17} strokeWidth={2} />}
      {children}
    </button>
  )
}

export function IconButton({ icon: Icon, label, active, size = 36, iconSize = 18, className, tip = true, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; active?: boolean; size?: number; iconSize?: number; tip?: boolean }) {
  return (
    <button type="button" aria-label={label} data-tip={tip ? label : undefined} aria-pressed={active} style={{ width: size, height: size }} {...rest}
      className={cx('grid shrink-0 place-items-center rounded-control transition-[transform,background-color,color] duration-150 hover:bg-hover hover:text-text active:scale-90 disabled:opacity-40', active ? 'bg-press text-text' : 'text-muted', className)}>
      <Icon size={iconSize} strokeWidth={1.9} />
    </button>
  )
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: (p: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-muted">{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${id}-hint` : undefined })}
      <AnimatePresence initial={false} mode="wait">
        {(error || hint) && (
          <m.div key={error ? 'error' : 'hint'} id={`${id}-hint`} role={error ? 'alert' : undefined} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={quick}
            className={cx('text-[13px] leading-snug', error ? 'text-danger' : 'text-faint')}>{error || hint}</m.div>
        )}
      </AnimatePresence>
    </div>
  )
}
export const TextInput = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx('field h-11', className)} />
export const TextArea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx('field resize-none', className)} />
export function PasswordInput(p: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <input {...p} type={show ? 'text' : 'password'} className="field h-11 pr-12" />
      <IconButton icon={show ? EyeOff : Eye} label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="absolute top-1 right-1" />
    </div>
  )
}

export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  const id = useId()
  return (
    <label htmlFor={id} className={cx('flex items-start justify-between gap-6 py-2.5', disabled && 'opacity-50')}>
      <span className="grid gap-0.5"><span className="text-sm font-medium">{label}</span>{hint && <span className="text-[13px] leading-snug text-faint">{hint}</span>}</span>
      <button id={id} type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx('mt-0.5 flex h-6 w-10 shrink-0 items-center rounded-full p-[3px] transition-colors duration-300', checked ? 'justify-end bg-accent' : 'justify-start bg-line-strong')}>
        <m.span layout transition={spring} className={cx('block size-[18px] rounded-full', checked ? 'bg-on-accent' : 'bg-white shadow-sm')} />
      </button>
    </label>
  )
}

/** Segmented choice with one highlight that slides between options. */
export function Segments<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T, el: HTMLElement) => void; options: { value: T; label: string; icon?: LucideIcon; badge?: number }[]; label: string; className?: string }) {
  const id = useId()
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex max-w-full gap-0.5 overflow-x-auto rounded-xl border border-line bg-hover p-1', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={(e) => onChange(o.value, e.currentTarget)}
          className={cx('relative flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium whitespace-nowrap transition-colors', value === o.value ? 'text-text' : 'text-muted hover:text-text')}>
          {value === o.value && <m.span layoutId={`seg-${id}`} transition={spring} className="absolute inset-0 rounded-lg border border-line bg-overlay shadow-sm" />}
          {o.icon && <o.icon size={15} className="relative" />}<span className="relative">{o.label}</span>
          {!!o.badge && <span className="num relative rounded-full bg-accent px-1.5 text-[11px] font-bold text-on-accent">{o.badge}</span>}
        </button>
      ))}
    </div>
  )
}
export const Select = ({ className, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) =>
  <select {...p} className={cx('field h-11 appearance-none bg-[length:16px] bg-[position:right_.8rem_center] bg-no-repeat pr-10 [&>option]:bg-overlay', className)}
    style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%237f969e' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")` }}>{children}</select>
