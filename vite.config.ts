import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { brand } from './src/brand.ts'

/** Тогооны дүрс, брэндийн өнгөөр. Зургийн файл хадгалахгүй: өнгө зөвхөн brand.ts-д. */
function icon(size: number): Buffer {
  const rgb = [1, 3, 5].map((i) => parseInt(brand.color.slice(i, i + 2), 16)), rows = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size
    const pot = v > 0.46 && v < 0.74 && Math.abs(u - 0.5) < 0.24 && !(v > 0.66 && Math.hypot(Math.abs(u - 0.5) - 0.16, v - 0.66) > 0.08 && Math.abs(u - 0.5) > 0.16)
    const lid = v > 0.4 && v <= 0.44 && Math.abs(u - 0.5) < 0.3, steam = v > 0.24 && v < 0.35 && [0.4, 0.5, 0.6].some((c) => Math.abs(u - c - 0.012 * Math.sin(v * 55)) < 0.014)
    rows.set(pot || lid || steam ? [255, 255, 255] : rgb, y * (size * 3 + 1) + 1 + x * 3)
  }
  const crc = (b: Buffer) => { let c = ~0; for (const n of b) { c ^= n; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0) } return ~c >>> 0 }
  const chunk = (type: string, data: Buffer) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4); return out }
  const head = Buffer.alloc(13); head.writeUInt32BE(size); head.writeUInt32BE(size, 4); head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

/** Утсанд суулгах тодорхойлолт, дүрс, сүлжээгүй нээгдэх service worker */
const installable = (): Plugin => ({
  name: 'installable', apply: 'build',
  transformIndexHtml: () => [
    { tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' }, { tag: 'link', attrs: { rel: 'icon', href: './icon-192.png' }, injectTo: 'head' },
    { tag: 'link', attrs: { rel: 'apple-touch-icon', href: './icon-192.png' }, injectTo: 'head' }, { tag: 'meta', attrs: { name: 'theme-color', content: brand.color }, injectTo: 'head' },
  ],
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const icons = [192, 512].map((size) => { const fileName = `icon-${size}.png`; this.emitFile({ type: 'asset', fileName, source: icon(size) }); return { src: `./${fileName}`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any maskable' } })
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: JSON.stringify({ name: brand.name, short_name: brand.name, lang: 'mn', start_url: './', scope: './', display: 'standalone', background_color: '#ffffff', theme_color: brand.color, icons }) })
      const files = [...new Set(['index.html', ...Object.keys(bundle).filter((f) => !f.endsWith('.map')), 'icon-192.png', 'manifest.webmanifest'])].map((f) => `./${f}`)
      const code = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: code.replace('__VERSION__', createHash('sha256').update(files.join() + code).digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files)) })
    },
  },
})

export default defineConfig({ plugins: [react(), installable()], base: './' })
