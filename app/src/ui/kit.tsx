import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { play } from '../sound'
import { useI18n } from '../i18n'
import { AlgText } from './AlgText'
import { Icon } from './icons'

export { AlgText, Icon }

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'plain' | 'danger'; size?: 'sm' | 'big'; icon?: string; on?: boolean }
export function Btn({ kind, size, icon, on, children, className = '', onClick, ...rest }: BtnProps) {
  const cls = ['btn', kind, size, on && 'on', icon && !children && 'icon-only', className].filter(Boolean).join(' ')
  return (
    <button type="button" className={cls} onClick={(e) => { play('press'); onClick?.(e) }} {...rest}>
      {icon && <Icon name={icon} />}{children}
    </button>
  )
}

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const pick = (v: T) => { if (v !== value) { play('toggle'); onChange(v) } }
  return (
    <div className="seg" role="radiogroup" aria-label={label} ref={ref} onKeyDown={(e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      if (!d) return
      e.preventDefault()
      const i = (options.findIndex((o) => o.value === value) + d + options.length) % options.length
      pick(options[i]!.value)
      ;(ref.current?.children[i] as HTMLElement).focus()
    }}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} onClick={() => pick(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

export const Switch = ({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) => (
  <button type="button" className="switch" role="switch" aria-checked={value} aria-label={label} onClick={() => { play('toggle'); onChange(!value) }} />
)

export function Page({ title, right, narrow, back, children }: { title: string; right?: ReactNode; narrow?: boolean; back?: string; children: ReactNode }) {
  const { t } = useI18n()
  return (
    <div className={`page ${narrow ? 'narrow' : ''}`}>
      <div className="page-head">
        <div className="row grow" style={{ gap: 4 }}>
          {back && <a href={back} className="btn plain icon-only" aria-label={t('back')} style={{ marginLeft: -10 }}><Icon name="back" /></a>}
          <h1>{title}</h1>
        </div>
        {right}
      </div>
      {children}
    </div>
  )
}

export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <div className="empty"><p>{children}</p>{action}</div>

export function Dialog({ open, onClose, title, children, actions }: { open: boolean; onClose: () => void; title: string; children?: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d || !open) return
    d.showModal()
    return () => d.close()
  }, [open])
  if (!open) return null
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="stack"><h2>{title}</h2>{children}</div>
      {actions && <div className="actions">{actions}</div>}
    </dialog>
  )
}

export function Menu({ items, label }: { items: { label: string; onClick: () => void }[]; label: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', off)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', off); window.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className="menu" ref={ref}>
      <Btn icon="more" kind="plain" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && <div className="menu-pop">{items.map((i) => <button key={i.label} type="button" onClick={() => { setOpen(false); i.onClick() }}>{i.label}</button>)}</div>}
    </div>
  )
}

/* ---- One message at a time, optionally with an action ---- */
interface ToastMsg { text: string; action?: { label: string; run: () => void } }
let current: ToastMsg | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
export function toast(text: string, action?: ToastMsg['action'], seconds = action ? 7 : 3.5) {
  current = action ? { text, action } : { text }
  clearTimeout(timer)
  timer = setTimeout(() => { current = null; emit() }, seconds * 1000)
  emit()
}
export function ToastHost() {
  const m = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => current)
  return (
    <div role="status" aria-live="polite">
      {m && <div className="toast" key={m.text}><span>{m.text}</span>{m.action && <button type="button" onClick={() => { const a = m.action!; current = null; emit(); a.run() }}>{m.action.label}</button>}</div>}
    </div>
  )
}
