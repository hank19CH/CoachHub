/**
 * Sheet import, step 1: file → rows of cells.
 *
 * Every cell keeps the text the coach sees in Excel (`text`) next to its raw value. That matters:
 * Excel stores 70% as 0.7, a typed 1:30 as a fraction of a day, and turns reps like 8-10 into a
 * date, so the raw value alone would import the wrong number.
 */
import * as XLSX from 'xlsx'

export interface SheetCell {
  text: string
  /** Set when the cell is a real number (not a date or a percentage) */
  number?: number
  /** Set when the cell is formatted as a percentage: 70 for 70% */
  percent?: number
  /** Set when Excel holds the cell as a calendar date */
  date?: { y: number; m: number; d: number }
}

export type SheetRow = (SheetCell | null)[]

export interface Sheet {
  name: string
  /** rows[0] is row 1 of the sheet */
  rows: SheetRow[]
  /** How to name each row to the coach when the file has no row numbers (PDFs and photos) */
  rowNames?: string[]
}

const SHEET_FILE = /\.(xlsx|xls|csv)$/i
export const isSheetFile = (fileName: string) => SHEET_FILE.test(fileName)

/** True for date and time number formats ("d-mmm", "[h]:mm"), ignoring quoted text and colours */
const isDateFormat = (z: string) => z !== 'General' && /[dmyhs]/i.test(z.replace(/"[^"]*"|\\.|\[(?![hms]+\])[^\]]*\]/gi, ''))

function toCell(c: XLSX.CellObject | undefined): SheetCell | null {
  if (!c || c.v === undefined || c.v === null || c.t === 'e' || c.t === 'z') return null
  const text = String(c.w ?? c.v).replace(/\s+/g, ' ').trim()
  if (!text) return null
  if (c.t !== 'n') return { text }

  const value = c.v as number
  const format = typeof c.z === 'string' ? c.z : ''
  if (format.includes('%')) return { text, percent: Math.round(value * 10000) / 100 }
  if (format && isDateFormat(format)) {
    // Values under one day are times: their text ("1:30") is what the coach typed
    if (value < 1) return { text: text.replace(/\s*[ap]m$/i, '') }
    const day = new Date(Date.UTC(1899, 11, 30 + Math.floor(value))) // Excel counts days from here
    return { text, date: { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate() } }
  }
  // Plain numbers use the stored value: a narrow format can show 7.25 as 7
  return { text: String(Math.round(value * 10000) / 10000), number: value }
}

function decodeCsv(data: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1252').decode(data) // CSV saved by older Excel
  }
}

export function readSheets(data: ArrayBuffer, fileName: string): Sheet[] {
  const wb = /\.csv$/i.test(fileName)
    ? XLSX.read(decodeCsv(data), { type: 'string', raw: true }) // raw: keep "8-10" as typed
    : XLSX.read(data, { type: 'array', cellNF: true, cellText: true })

  return wb.SheetNames.flatMap((name, i) => {
    const ws = wb.Sheets[name]
    if (!ws || wb.Workbook?.Sheets?.[i]?.Hidden) return []
    // Walk the cells that exist: a sheet's stated range can cover a million formatted blank rows
    const rows: SheetRow[] = []
    let width = 0
    for (const ref of Object.keys(ws)) {
      if (ref.startsWith('!')) continue
      const cell = toCell(ws[ref] as XLSX.CellObject)
      if (!cell) continue
      const { r, c } = XLSX.utils.decode_cell(ref)
      while (rows.length <= r) rows.push([])
      rows[r]![c] = cell
      width = Math.max(width, c + 1)
    }
    for (const row of rows) for (let c = 0; c < width; c++) row[c] ??= null
    // A cell merged down several rows applies to each of them
    for (const m of ws['!merges'] ?? []) {
      const top = rows[m.s.r]?.[m.s.c]
      if (top) for (let r = m.s.r + 1; r <= Math.min(m.e.r, rows.length - 1); r++) rows[r]![m.s.c] = top
    }
    return rows.length ? [{ name, rows }] : []
  })
}
