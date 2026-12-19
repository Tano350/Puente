// Los comprobantes en PDF. La base acepta lo mismo (20261218000001_comprobantes_pdf.sql).
const MAX_BYTES = 5 * 1024 * 1024
const MAX_PAGINAS = 20

export const esRutaPdf = (ruta: string | null | undefined) => ruta?.endsWith('.pdf') ?? false

// "%PDF-", con lo que parte todo PDF
export const esFirmaPdf = (bytes: Uint8Array) => [37, 80, 68, 70, 45].every((valor, i) => bytes[i] === valor)

// Abre el PDF y revisa que sirva como comprobante; si no sirve (o tiene clave), falla
export async function leerPdfBoleta(archivo: Blob) {
  if (archivo.size > MAX_BYTES || !esFirmaPdf(new Uint8Array(await archivo.slice(0, 5).arrayBuffer()))) {
    throw new Error('El comprobante debe ser un PDF válido de hasta 5 MB')
  }
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.load(await archivo.arrayBuffer(), { throwOnInvalidObject: true, updateMetadata: false })
  const paginas = pdf.getPages()
  if (!paginas.length || paginas.length > MAX_PAGINAS || paginas.some((p) => ![p.getWidth(), p.getHeight()].every((n) => Number.isFinite(n) && n > 0))) {
    throw new Error('El comprobante debe tener entre 1 y 20 páginas válidas')
  }
  return pdf
}

// Dónde va una página de un PDF en la hoja de la rendición: centrada, lo más grande que quepa y derecha. Lo escaneado
// con el celular suele venir girado, y pdf-lib incrusta la página sin su giro.
// "marco" es lo que ocupa en la hoja; "dibujo", desde dónde y con qué giro (en grados, contra el reloj) se dibuja.
export function lugarEnLaHoja(pagina: { ancho: number; alto: number; giro: number }, sitio: { x: number; arriba: number; ancho: number; alto: number }) {
  const giro = ((pagina.giro % 360) + 360) % 360
  const [ancho, alto] = giro % 180 ? [pagina.alto, pagina.ancho] : [pagina.ancho, pagina.alto]
  const escala = Math.min(sitio.ancho / ancho, sitio.alto / alto)
  const marco = { x: sitio.x + (sitio.ancho - ancho * escala) / 2, y: sitio.arriba - alto * escala, ancho: ancho * escala, alto: alto * escala }
  return {
    marco,
    dibujo: {
      x: marco.x + (giro === 180 || giro === 270 ? marco.ancho : 0),
      y: marco.y + (giro === 90 || giro === 180 ? marco.alto : 0),
      giro: giro ? -giro : 0,
      escala,
    },
  }
}
