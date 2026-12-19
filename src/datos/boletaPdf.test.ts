// node --test src/datos/boletaPdf.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { esRutaPdf, leerPdfBoleta, lugarEnLaHoja } from './boletaPdf.ts'

const enPdf = (datos: BlobPart) => new Blob([datos], { type: 'application/pdf' })
async function pdfDe(paginas: number) {
  const pdf = await PDFDocument.create()
  for (let i = 0; i < paginas; i++) pdf.addPage([300, 400])
  return enPdf((await pdf.save()) as Uint8Array<ArrayBuffer>)
}

test('un comprobante en PDF: de 1 a 20 páginas y hasta 5 MB', async () => {
  assert.equal((await leerPdfBoleta(await pdfDe(1))).getPageCount(), 1)
  assert.equal((await leerPdfBoleta(await pdfDe(20))).getPageCount(), 20)
  await assert.rejects(leerPdfBoleta(await pdfDe(21)))
  await assert.rejects(leerPdfBoleta(enPdf('no es un PDF')))
  await assert.rejects(leerPdfBoleta(enPdf(`%PDF-1.7\n${' '.repeat(5 * 1024 * 1024)}`)))
})

test('la ruta dice si es un PDF', () => {
  assert.equal(esRutaPdf('gasto/a.pdf'), true)
  assert.equal(esRutaPdf('gasto/a.jpg'), false)
  assert.equal(esRutaPdf(null), false)
})

// Dónde cae en la hoja un punto de la página (en fracciones de su ancho y su alto, desde abajo a la izquierda)
function enLaHoja(pagina: { ancho: number; alto: number; giro: number }, u: number, v: number) {
  const { dibujo } = lugarEnLaHoja(pagina, SITIO)
  const angulo = (dibujo.giro * Math.PI) / 180
  const [x, y] = [u * pagina.ancho * dibujo.escala, v * pagina.alto * dibujo.escala]
  return [dibujo.x + x * Math.cos(angulo) - y * Math.sin(angulo), dibujo.y + x * Math.sin(angulo) + y * Math.cos(angulo)].map((n) => Math.round(n * 100) / 100)
}
const SITIO = { x: 54, arriba: 700, ancho: 504, alto: 600 }

test('una página de un PDF va centrada, derecha y sin salirse de su lugar, aunque venga girada', () => {
  // Qué esquina de la página queda arriba a la izquierda y cuál abajo a la derecha, según el giro con que se ve
  const esquinas: Record<number, [[number, number], [number, number]]> = {
    0: [[0, 1], [1, 0]],
    90: [[0, 0], [1, 1]],
    180: [[1, 0], [0, 1]],
    270: [[1, 1], [0, 0]],
  }
  for (const [ancho, alto] of [[300, 400], [800, 300]])
    for (const giro of [0, 90, 180, 270, -90, 450]) {
      const pagina = { ancho, alto, giro }
      const { marco } = lugarEnLaHoja(pagina, SITIO)
      const [arriba, abajo] = esquinas[((giro % 360) + 360) % 360]
      const redondo = (n: number) => Math.round(n * 100) / 100
      assert.deepEqual(enLaHoja(pagina, ...arriba), [redondo(marco.x), redondo(marco.y + marco.alto)], `${ancho}×${alto} girada ${giro}: arriba a la izquierda`)
      assert.deepEqual(enLaHoja(pagina, ...abajo), [redondo(marco.x + marco.ancho), redondo(marco.y)], `${ancho}×${alto} girada ${giro}: abajo a la derecha`)
      assert.ok(marco.x >= SITIO.x && marco.x + marco.ancho <= SITIO.x + SITIO.ancho + 0.01 && marco.alto <= SITIO.alto + 0.01)
      assert.equal(redondo(marco.y + marco.alto), SITIO.arriba)
    }
})
