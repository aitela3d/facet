const P: Record<string, React.ReactNode> = {
  timer: <><circle cx="12" cy="13.5" r="7.5" /><path d="M12 9.5v4M9.5 2.8h5M12 2.8V6" /></>,
  train: <><path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" /></>,
  algs: <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9" /></>,
  stats: <><path d="M4 20h16M6.5 16v-4M12 16V6M17.5 16v-7" /></>,
  learn: <><path d="M12 6.5C10 5 7.2 4.5 4 4.5v13c3.2 0 6 .5 8 2 2-1.5 4.8-2 8-2v-13c-3.2 0-6 .5-8 2zM12 6.5v13" /></>,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  other: <><rect x="4" y="4" width="16" height="16" rx="2.5" /><path d="M12 4v16M4 12h16" /></>,
  more: <><circle cx="5.5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="18.5" cy="12" r="1" /></>,
  next: <path d="M9 5l7 7-7 7" />,
  back: <path d="M15 5l-7 7 7 7" />,
  refresh: <><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9" /><path d="M19.5 4.5V9H15" /></>,
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5" />,
  note: <><path d="M5 19l1-4L16.5 4.5l3 3L9 18z" /><path d="M14 7l3 3" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  hand: <><path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10.5v-6a1.5 1.5 0 0 1 3 0V11M14 11V6.5a1.5 1.5 0 0 1 3 0V14c0 4-2 6.5-5.5 6.5-3 0-4.5-1.5-6-4.5L4 13.2a1.5 1.5 0 0 1 2.6-1.4L8 13.5" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></>,
  repeat: <><path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19M16 3l3 3-3 3M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H5M8 21l-3-3 3-3" /></>,
  sync: <><path d="M4.5 10a8 8 0 0 1 14-3L20 9M19.5 14a8 8 0 0 1-14 3L4 15M20 4.5V9h-4.5M4 19.5V15h4.5" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5" /></>,
}
export type IconName = keyof typeof P
export const Icon = ({ name }: { name: string }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{P[name]}</svg>

/** A square-cut stone, the app's only ornament. */
export function Gem({ size = 24, colour = 'var(--accent)' }: { size?: number; colour?: string }) {
  const mix = (w: string, p: number) => `color-mix(in srgb, ${colour} ${p}%, ${w})`
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: 'none', display: 'block' }}>
      <path d="M2 2h20l-6 6H8z" fill={mix('white', 68)} /><path d="M22 2v20l-6-6V8z" fill={mix('white', 86)} />
      <path d="M2 2v20l6-6V8z" fill={mix('black', 90)} /><path d="M2 22h20l-6-6H8z" fill={mix('black', 72)} />
      <path d="M8 8h8v8H8z" fill={colour} />
    </svg>
  )
}
