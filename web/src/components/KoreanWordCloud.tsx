import { useEffect, useRef } from 'react'
import type { WordItem } from '@/lib/kakaoAnalytics'

const CLOUD_COLORS = [
  '#60A5FA',
  '#FBBF24',
  '#34D399',
  '#A78BFA',
  '#FB7185',
  '#22D3EE',
  '#F472B6',
  '#818CF8',
]

interface PlacedBox {
  x1: number
  y1: number
  x2: number
  y2: number
}

export function KoreanWordCloud({ items }: { items: WordItem[] }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || items.length === 0) return

    const width = 760
    const height = 470
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = width * dpr
    canvas.height = height * dpr

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)

    const maxCount = items[0]?.count ?? 1
    const minCount = items[items.length - 1]?.count ?? 1
    const span = Math.max(1, maxCount - minCount)

    const placed: PlacedBox[] = []
    const cx = width / 2
    const cy = height / 2
    const fontFamily =
      '"Apple SD Gothic Neo", "AppleGothic", "Malgun Gothic", -apple-system, sans-serif'

    items.slice(0, 85).forEach((item, idx) => {
      const ratio = Math.pow((item.count - minCount) / span, 0.58)
      const fontSize = Math.round(14 + ratio * 42)
      const weight = idx < 8 ? 800 : idx < 25 ? 700 : 600
      ctx.font = `${weight} ${fontSize}px ${fontFamily}`

      const metrics = ctx.measureText(item.word)
      const w = metrics.width + 10
      const h = fontSize * 1.16

      // Archimedean spiral placement without collisions
      const seedAngle = (idx * 2.39996) % (Math.PI * 2)
      for (let step = 0; step < 520; step++) {
        const radius = 2.6 * Math.sqrt(step) * 3.1
        const angle = seedAngle + step * 0.34
        const x = cx + radius * Math.cos(angle) * 1.32 - w / 2
        const y = cy + radius * Math.sin(angle) * 0.88 - h / 2

        if (x < 10 || y < 10 || x + w > width - 10 || y + h > height - 10) {
          continue
        }

        const box: PlacedBox = { x1: x, y1: y, x2: x + w, y2: y + h }
        let collides = false
        for (let j = 0; j < placed.length; j++) {
          const p = placed[j]
          if (
            box.x1 < p.x2 &&
            box.x2 > p.x1 &&
            box.y1 < p.y2 &&
            box.y2 > p.y1
          ) {
            collides = true
            break
          }
        }

        if (!collides) {
          placed.push(box)
          ctx.fillStyle = CLOUD_COLORS[idx % CLOUD_COLORS.length]
          ctx.textBaseline = 'middle'
          ctx.fillText(item.word, x + 5, y + h / 2)
          break
        }
      }
    })
  }, [items])

  return (
    <div className="flex w-full items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#080d1f]/80 p-3">
      <canvas
        ref={canvasRef}
        className="h-auto max-h-[460px] w-full max-w-[760px]"
        aria-label="전체 대화 한글 워드클라우드"
      />
    </div>
  )
}
