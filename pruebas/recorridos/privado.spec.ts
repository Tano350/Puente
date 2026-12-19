import { expect, test, type Page } from '@playwright/test'
import { abrir, es, esCelular } from './ayuda.ts'

const a = es.agenda
const p = a.privado

const AGENDA = '/agenda?maqueta=lista&hoy=2027-01-12'

// El formulario de «Nuevo»: pantalla entera en el celular, columna del lado en el computador
function formulario(page: Page) {
  return esCelular(page) ? page.getByRole('main') : page.getByRole('complementary')
}

async function nuevoRato(page: Page) {
  await abrir(page, AGENDA)
  await page.getByRole('button', { name: /^Nuevo/ }).first().click()
  await formulario(page).getByRole('button', { name: a.ratoOcupado }).click()
}

// El último rato ocupado que quedó en la maqueta
async function ultimoRato(page: Page) {
  return page.evaluate(async () => {
    const { datosDeMaqueta } = await import('/src/datos/maqueta.ts')
    const lista = datosDeMaqueta().ocupados
    return lista[lista.length - 1]
  })
}

test.describe('«Privado» al crear un rato ocupado', () => {
  test('la fila parte apagada y el texto de abajo sigue lo que escribes', async ({ page }) => {
    await nuevoRato(page)
    const f = formulario(page)
    const interruptor = f.getByRole('switch', { name: p.privado })
    await expect(interruptor).toHaveAttribute('aria-checked', 'false')
    await expect(f.getByText(p.loQueEscribas)).toBeVisible()
    await f.getByLabel(a.crear.queTienes).fill('Clase de inglés')
    await expect(f.getByText(p.grupoVeTitulo('Clase de inglés'))).toBeVisible()
    await interruptor.click()
    await expect(interruptor).toHaveAttribute('aria-checked', 'true')
    await expect(f.getByText(p.grupoSoloVe)).toBeVisible()
    await expect(f.getByText(p.grupoVeTitulo('Clase de inglés'))).toBeHidden()
    // Se puede volver atrás
    await interruptor.click()
    await expect(f.getByText(p.grupoVeTitulo('Clase de inglés'))).toBeVisible()
  })

  test('con «Privado» encendido el rato se guarda privado', async ({ page }) => {
    await nuevoRato(page)
    const f = formulario(page)
    await f.getByLabel(a.crear.queTienes).fill('Llamada con el médico')
    await f.getByLabel(a.crear.dia, { exact: true }).fill('2027-01-13')
    await f.getByLabel(a.crear.desde).fill('15:00')
    await f.getByLabel(a.crear.hasta).fill('16:00')
    await f.getByRole('switch', { name: p.privado }).click()
    await f.getByRole('button', { name: a.crear.marcarOcupado }).click()
    await expect(page.getByRole('status').filter({ hasText: a.crear.marcaste })).toBeVisible()
    expect(await ultimoRato(page)).toMatchObject({ titulo: 'Llamada con el médico', privado: true })
  })

  test('sin tocar el interruptor el rato no es privado', async ({ page }) => {
    await nuevoRato(page)
    const f = formulario(page)
    await f.getByLabel(a.crear.queTienes).fill('Clase de inglés')
    await f.getByLabel(a.crear.dia, { exact: true }).fill('2027-01-13')
    await f.getByLabel(a.crear.desde).fill('15:00')
    await f.getByLabel(a.crear.hasta).fill('16:00')
    await f.getByRole('button', { name: a.crear.marcarOcupado }).click()
    await expect(page.getByRole('status').filter({ hasText: a.crear.marcaste })).toBeVisible()
    expect(await ultimoRato(page)).toMatchObject({ titulo: 'Clase de inglés', privado: false })
  })

  test('un evento no lleva la fila «Privado»; el rato ocupado, una', async ({ page }) => {
    await abrir(page, AGENDA)
    await page.getByRole('button', { name: /^Nuevo/ }).first().click()
    const f = formulario(page)
    await expect(f.getByRole('button', { name: a.crear.crearEvento })).toBeVisible()
    const sin = await f.getByRole('switch', { name: p.privado }).count()
    await f.getByRole('button', { name: a.ratoOcupado }).click()
    await expect(f.getByRole('switch', { name: p.privado })).toHaveCount(sin + 1)
  })
})

test.describe('El aviso de una vez en la Agenda', () => {
  const NUEVA = `${AGENDA}&agenda=nueva`
  const aviso = (page: Page) => page.getByRole('dialog', { name: a.avisoAgenda.titulo })

  test('sale hasta tocar «Entendido» y dice qué calendario se ve', async ({ page }) => {
    await abrir(page, NUEVA)
    await expect(aviso(page)).toBeVisible()
    await expect(aviso(page).getByText(a.avisoAgenda.conCalendario('Josefa: The Bridge'))).toBeVisible()
    await expect(aviso(page).getByText(a.avisoAgenda.ocultar)).toBeVisible()
    await aviso(page).getByRole('button', { name: a.avisoAgenda.entendido }).click()
    await expect(aviso(page)).toBeHidden()
  })

  test('ya entendido, no vuelve a salir', async ({ page }) => {
    await abrir(page, AGENDA)
    await expect(page.getByRole('heading', { name: a.titulo, level: 1 })).toBeVisible()
    await expect(aviso(page)).toBeHidden()
  })

  test('sin calendario elegido, el texto lo dice de otra forma', async ({ page }) => {
    await abrir(page, `${NUEVA}&calendario=compartir`)
    await expect(aviso(page).getByText(a.avisoAgenda.sinCalendario)).toBeVisible()
  })

  test('sin conexión no se puede guardar y se nota', async ({ page }) => {
    await abrir(page, NUEVA)
    await expect(aviso(page)).toBeVisible()
    await page.evaluate(() => window.puenteSenal?.(false))
    const entendido = aviso(page).getByRole('button', { name: a.avisoAgenda.entendido })
    await expect(entendido).toHaveAttribute('aria-disabled', 'true')
    await expect(aviso(page).getByText(a.avisoAgenda.sinRed)).toBeVisible()
    await entendido.click({ force: true })
    await expect(aviso(page)).toBeVisible()
    // Vuelve la señal: ya se puede
    await page.evaluate(() => window.puenteSenal?.(true))
    await expect(entendido).toHaveAttribute('aria-disabled', 'false')
    await entendido.click()
    await expect(aviso(page)).toBeHidden()
  })
})

test.describe('El aviso «Tus eventos no llegan a tu Google Calendar»', () => {
  const CON_PERMISO_FALTANTE = `${AGENDA}&calendario=permiso`

  test('sale mientras falta el permiso y «Arreglar» lleva a los pasos, con Agenda para volver', async ({ page }) => {
    await abrir(page, CON_PERMISO_FALTANTE)
    await expect(page.getByText(a.avisoCalendario.texto)).toBeVisible()
    await page.getByRole('button', { name: a.avisoCalendario.arreglar }).click()
    await expect(page.getByRole('heading', { name: es.tuCalendario.titulo, level: 1 })).toBeVisible()
    await page.getByRole('button', { name: es.secciones.agenda, exact: true }).click()
    await expect(page.getByRole('heading', { name: a.titulo, level: 1 })).toBeVisible()
  })

  test('con todo listo, o con la sincronización apagada, no sale', async ({ page }) => {
    await abrir(page, `${AGENDA}&calendario=listo`)
    await expect(page.getByRole('heading', { name: a.titulo, level: 1 })).toBeVisible()
    await expect(page.getByText(a.avisoCalendario.texto)).toBeHidden()
    await abrir(page, AGENDA)
    await expect(page.getByRole('heading', { name: a.titulo, level: 1 })).toBeVisible()
    await expect(page.getByText(a.avisoCalendario.texto)).toBeHidden()
  })
})
