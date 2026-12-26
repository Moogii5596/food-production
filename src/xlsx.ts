// Excel (.xlsx) бичигч, гадны сангүй. Бичвэр бүр «inlineStr» тул томьёо болж ажиллахгүй.
export type Format = 'text' | 'money' | 'qty' | 'count' | 'percent'
export type Cell = string | number | null
export interface Sheet { name: string; head: [title: string, format: Format][]; rows: Cell[][] }

const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); return c >>> 0 })
const crc = (b: Uint8Array) => { let c = ~0; for (const x of b) c = (c >>> 8) ^ table[(c ^ x) & 255]!; return ~c >>> 0 }
/** Шахалтгүй zip: тайлангийн хэмжээнд хангалттай */
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder(), parts: Uint8Array[] = [], index: Uint8Array[] = []
  let at = 0
  for (const [path, content] of files) {
    const name = text.encode(path), body = text.encode(content), head = new DataView(new ArrayBuffer(30)), entry = new DataView(new ArrayBuffer(46))
    head.setUint32(0, 0x04034b50, true); entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true)
    // Нэр UTF-8, огноо 1980-01-01, CRC, хэмжээ
    for (const [v, o] of [[head, 4], [entry, 6]] as const) {
      v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); v.setUint16(o + 8, 0x21, true)
      v.setUint32(o + 10, crc(body), true); v.setUint32(o + 14, body.length, true); v.setUint32(o + 18, body.length, true); v.setUint16(o + 22, name.length, true)
    }
    entry.setUint32(42, at, true)
    parts.push(new Uint8Array(head.buffer), name, body); index.push(new Uint8Array(entry.buffer), name)
    at += 30 + name.length + body.length
  }
  const size = index.reduce((n, p) => n + p.length, 0), end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true)
  const out = new Uint8Array(at + size + 22)
  let o = 0
  for (const p of [...parts, ...index, new Uint8Array(end.buffer)]) { out.set(p, o); o += p.length }
  return out
}

// eslint-disable-next-line no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const col = (i: number): string => (i < 26 ? '' : col(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))
const style: Record<Format, number> = { text: 2, money: 3, qty: 4, count: 3, percent: 5 }
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', pack = 'http://schemas.openxmlformats.org/package/2006'

function sheetXml({ head, rows }: Sheet) {
  const cell = (v: Cell, r: number, c: number, s: number) => (v === null || (typeof v === 'number' && !Number.isFinite(v)) ? '' : typeof v === 'number' ? `<c r="${col(c)}${r}" s="${s}"><v>${v}</v></c>` : `<c r="${col(c)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`)
  const width = head.map(([t], c) => Math.min(48, Math.max(10, 2 + rows.slice(0, 500).reduce((n, r) => Math.max(n, typeof r[c] === 'string' ? (r[c] as string).length : 12), t.length))))
  return `${xml}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${width.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${head.map(([t], c) => cell(t, 1, c, 1)).join('')}</row>${rows.map((r, i) => `<row r="${i + 2}">${r.map((v, c) => cell(v, i + 2, c, style[head[c]![1]])).join('')}</row>`).join('')}</sheetData></worksheet>`
}

export function xlsx(sheets: readonly Sheet[]): Uint8Array<ArrayBuffer> {
  const ids = sheets.map((_, i) => i + 1)
  const xf = (num: number, font = 0, wrap = false) => `<xf numFmtId="${num}" fontId="${font}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"${wrap ? ' applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' : '/>'}`
  return zip([
    ['[Content_Types].xml', `${xml}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${ids.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${xml}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${xml}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${xml}<Relationships xmlns="${pack}/relationships">${ids.map((i) => `<Relationship Id="rId${i}" Type="${rel}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId${ids.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${xml}<styleSheet xmlns="${main}"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.0##"/><numFmt numFmtId="165" formatCode="0.0"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6">${xf(0)}${xf(0, 1)}${xf(0, 0, true)}${xf(3)}${xf(164)}${xf(165)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ])
}
