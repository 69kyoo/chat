import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Eye, EyeOff, LoaderCircle, type LucideIcon } from 'lucide-react'
import { cx } from '@/lib/format'
import { quick, spring } from '@/lib/motion'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'primary' | 'quiet' | 'outline' | 'danger'; busy?: boolean; icon?: LucideIcon; size?: 'sm' | 'md' }
const looks = {
  primary: 'bg-text text-surface font-semibold shadow-[inset_-4px_0_0_var(--accent)] hover:shadow-[inset_-8px_0_0_var(--accent)] hover:-translate-y-px',
  outline: 'glow border border-line-strong font-medium text-text hover:border-[color-mix(in_oklab,var(--text)_40%,transparent)] hover:bg-hover',
  quiet: 'font-medium text-muted hover:bg-hover hover:text-text',
  danger: 'border border-[color-mix(in_oklab,var(--danger)_40%,transparent)] text-danger hover:bg-[color-mix(in_oklab,var(--danger)_12%,transparent)]',
}
export function Button({ look = 'outline', busy, icon: Icon, size = 'md', className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} disabled={disabled || busy} aria-busy={busy} {...rest}
      className={cx('inline-flex shrink-0 items-center justify-center gap-2 rounded-control whitespace-nowrap transition-[transform,background-color,border-color,color,filter,opacity,box-shadow] duration-200 ease-out active:scale-[.97] disabled:opacity-50 disabled:active:scale-100',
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
      <label htmlFor={id} className="text-[13px] font-semibold text-muted">{label}</label>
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
        className={cx('mt-0.5 flex h-[22px] w-[40px] shrink-0 items-center rounded-[7px] p-[3px] transition-colors duration-300', checked ? 'justify-end bg-accent' : 'justify-start bg-line-strong')}>
        <m.span layout transition={spring} className={cx('block h-4 w-[17px] rounded-[4px]', checked ? 'bg-on-accent' : 'bg-surface shadow-sm')} />
      </button>
    </label>
  )
}

/** Segmented choice with one highlight that slides between options. */
export function Segments<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T, el: HTMLElement) => void; options: { value: T; label: string; icon?: LucideIcon; badge?: number }[]; label: string; className?: string }) {
  const id = useId()
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex max-w-full gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={(e) => onChange(o.value, e.currentTarget)}
          className={cx('relative flex h-9 flex-1 items-center justify-center gap-1.5 rounded-t-md px-2.5 text-[13.5px] whitespace-nowrap transition-colors hover:bg-hover', value === o.value ? 'font-semibold text-text' : 'font-medium text-muted hover:text-text')}>
          {value === o.value && <m.span layoutId={`seg-${id}`} transition={spring} className="absolute inset-x-1.5 -bottom-px h-[2.5px] rounded-full bg-[var(--c-accent-text)]" />}
          {o.icon && <o.icon size={15} className="relative" />}<span className="relative">{o.label}</span>
          {!!o.badge && <span className="relative mark tint -ml-0.5">{o.badge}</span>}
        </button>
      ))}
    </div>
  )
}
export const Select = ({ className, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) =>
  <select {...p} className={cx('field h-11 appearance-none bg-[length:16px] bg-[position:right_.8rem_center] bg-no-repeat pr-10 [&>option]:bg-overlay', className)}
    style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%237f969e' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")` }}>{children}</select>
