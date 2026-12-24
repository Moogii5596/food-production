import { useEffect, useRef, useState } from 'react'
import { money } from './format'

/** Нэг цуваа багана + лавлах шугам. Тоо бүр нь доорх хүснэгт эсвэл tooltip-д бий. */
export function Bars({ data, line, lineLabel, label }: { data: { key: string; short: string; value: number; note?: string }[]; line?: number; lineLabel?: string; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(600)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const h = 210, top = 24, bottom = 26
  const max = Math.max(line ?? 0, ...data.map((d) => d.value)) * 1.08 || 1
  const y = (v: number) => top + (h - top - bottom) * (1 - v / max)
  const step = w / Math.max(1, data.length)
  const bw = Math.min(34, step - 4)
  const every = Math.ceil(46 / step)
  const active = hover === null ? null : data[hover]
  return (
    <div className="chart" ref={box}>
      <svg width={w} height={h} role="img" aria-label={label} onPointerLeave={() => setHover(null)}>
        <line x1={0} x2={w} y1={y(0)} y2={y(0)} className="axis" />
        {data.map((d, i) => {
          const x = i * step + (step - bw) / 2, t = y(d.value), r = Math.min(4, bw / 2)
          return (
            <g key={d.key} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
              <rect x={i * step} y={top} width={step} height={h - top} fill="transparent" />
              <path className={hover === i ? 'bar on' : 'bar'} d={`M${x},${y(0)}V${t + r}Q${x},${t} ${x + r},${t}H${x + bw - r}Q${x + bw},${t} ${x + bw},${t + r}V${y(0)}Z`} />
              {i % every === 0 && <text x={i * step + step / 2} y={h - 8} textAnchor="middle">{d.short}</text>}
            </g>
          )
        })}
        {line !== undefined && <><line x1={0} x2={w} y1={y(line)} y2={y(line)} className="limit" /><text x={0} y={14} className="limit-label">┄ {lineLabel}: {money(line)}</text></>}
      </svg>
      {active && <div className="tip" style={{ left: Math.min(Math.max(80, (hover! + 0.5) * step), w - 80) }}><b>{money(active.value)}</b><br />{active.key}{active.note && <><br />{active.note}</>}</div>}
    </div>
  )
}
