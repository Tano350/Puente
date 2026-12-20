import { expect, test, type Page } from '@playwright/test'
import { abrir, es, esCelular } from './ayuda.ts'

const a = es.agenda
const m = a.misCalendarios
const AGENDA = '/agenda?maqueta=lista&hoy=2027-01-12'

const ver = (page: Page, vista: string) => page.getByRole('tab', { name: vista }).click()
const panel = (page: Page, vista: string) => page.getByRole('tabpanel', { name: vista })
const hoja = (page: Page) => page.getByRole('dialog', { name: m.titulo })

// Abre «Mis calendarios» y conecta Google (en la maqueta, sin salir de la app)
async function conectar(page: Page) {
  await page.getByRole('button', { name: m.titulo }).click()
  await hoja(page).getByRole('button', { name: m.conectar }).click()
}

// Una línea del Día con algo de tu Google
const delDia = (page: Page, titulo: string) => panel(page, a.vista.nombres.dia).getByRole('listitem').filter({ hasText: titulo })

test.describe('Mis calendarios', () => {
  test('antes de conectar explica el aviso de Google; ya conectado, no', async ({ page }) => {
    await abrir(page, AGENDA)
    await page.getByRole('button', { name: m.titulo }).click()
    await expect(hoja(page).getByText(m.avisoGoogle)).toBeVisible()
    await hoja(page).getByRole('button', { name: m.conectar }).click()
    await expect(hoja(page).getByRole('switch', { name: 'Personal' })).toBeVisible()
    await expect(hoja(page).getByText(m.avisoGoogle)).toHaveCount(0)
  })

  test('tu calendario del viaje va aparte, sin interruptor, y abre «Tu calendario»', async ({ page }) => {
    await abrir(page, AGENDA)
    await conectar(page)
    const suyo = hoja(page).getByRole('button', { name: /^Josefa: The Bridge/ })
    await expect(suyo).toContainText(m.loVeElGrupo)
    await expect(hoja(page).getByRole('switch', { name: 'Personal' })).toBeVisible()
    await expect(hoja(page).getByRole('switch', { name: /The Bridge/ })).toHaveCount(0)
    await suyo.click()
    await expect(page.getByRole('heading', { name: es.tuCalendario.titulo, level: 1 })).toBeVisible()
    await expect(hoja(page)).toHaveCount(0)
    // Se vuelve al Calendario, no a Tu perfil
    await page.getByRole('button', { name: es.secciones.agenda, exact: true }).click()
    await expect(page.getByRole('heading', { name: a.titulo, level: 1 })).toBeVisible()
  })

  test('si todavía no eliges tu calendario del viaje, la lista va sola', async ({ page }) => {
    await abrir(page, `${AGENDA}&calendario=elegir`)
    await conectar(page)
    await expect(hoja(page).getByRole('switch', { name: 'Personal' })).toBeVisible()
    await expect(hoja(page).getByText(m.soloTuLosVes)).toBeVisible()
    await expect(hoja(page).getByText('The Bridge')).toHaveCount(0)
  })

  test('se ve solo lo del calendario que eliges, y no se puede abrir ni cambiar', async ({ page }) => {
    await abrir(page, AGENDA)
    await ver(page, a.vista.nombres.dia)
    await conectar(page)
    const personal = hoja(page).getByRole('switch', { name: 'Personal' })
    await expect(personal).not.toBeChecked()
    await expect(hoja(page).getByRole('switch', { name: 'Viaje' })).not.toBeChecked()
    await personal.click()
    await expect(personal).toBeChecked()
    await page.keyboard.press('Escape')
    const llamada = delDia(page, 'Llamada con la casa')
    await expect(llamada).toContainText(m.soloTu)
    await expect(llamada.getByRole('button')).toHaveCount(0)
    await expect(llamada.getByRole('switch')).toHaveCount(0)
    await expect(delDia(page, 'Arriendo del auto')).toHaveCount(0)
    // Al dejar de elegirlo, se va
    await page.getByRole('button', { name: m.titulo }).click()
    await personal.click()
    await page.keyboard.press('Escape')
    await expect(llamada).toHaveCount(0)
  })

  test('no cuenta como evento: «Organiza» lo esconde y en «Personas» no sale', async ({ page }) => {
    await abrir(page, AGENDA)
    await ver(page, a.vista.nombres.dia)
    await conectar(page)
    await hoja(page).getByRole('switch', { name: 'Personal' }).click()
    await page.keyboard.press('Escape')
    const llamada = delDia(page, 'Llamada con la casa')
    await expect(llamada).toBeVisible()
    await page.getByRole('button', { name: a.vista.organiza, exact: true }).click()
    await page.getByRole('radio', { name: a.vista.losDemas }).click()
    await expect(llamada).toHaveCount(0)
    await page.getByRole('button', { name: a.vista.organizanLosDemas }).click()
    await page.getByRole('radio', { name: a.vista.cualquiera }).click()
    await expect(llamada).toBeVisible()
    await ver(page, a.vista.nombres.personas)
    await expect(panel(page, a.vista.nombres.personas)).toBeVisible()
    await expect(page.getByText('Llamada con la casa')).toHaveCount(0)
    await expect(page.getByLabel(/Llamada con la casa/)).toHaveCount(0)
  })

  test('algo de todo el día va en sus días de California, sin pasar al siguiente', async ({ page }) => {
    await abrir(page, AGENDA)
    await ver(page, a.vista.nombres.dia)
    await conectar(page)
    await hoja(page).getByRole('switch', { name: 'Viaje' }).click()
    await page.keyboard.press('Escape')
    // Del 12 al 13 (en Google, el final es el 14 a las 00:00)
    const arriendo = delDia(page, 'Arriendo del auto')
    await expect(arriendo).toContainText(a.vista.todoElDia)
    await page.getByRole('button', { name: 'Miércoles 13 de enero' }).click()
    await expect(arriendo).toBeVisible()
    await page.getByRole('button', { name: 'Jueves 14 de enero' }).click()
    await expect(arriendo).toHaveCount(0)
    await ver(page, a.vista.nombres.semana)
    await expect(panel(page, a.vista.nombres.semana).getByRole('img', { name: `Arriendo del auto, ${a.vista.todoElDia}` })).toHaveCount(2)
  })

  test('copiar a Google pide permiso aparte y ofrece solo los calendarios donde se puede', async ({ page }) => {
    await abrir(page, AGENDA)
    await conectar(page)
    const donde = hoja(page).getByRole('radiogroup', { name: m.copia })
    await expect(hoja(page).getByRole('heading', { name: m.copia })).toBeVisible()
    await expect(donde).toHaveCount(0)
    await hoja(page).getByRole('button', { name: m.darPermiso }).click()
    await expect(donde.getByRole('radio', { name: m.noCopiar })).toBeChecked()
    await expect(donde.getByRole('radio', { name: 'Viaje' })).toHaveCount(0)
    await donde.getByRole('radio', { name: 'Personal' }).click()
    await expect(donde.getByRole('radio', { name: 'Personal' })).toBeChecked()
    await donde.getByRole('radio', { name: m.noCopiar }).click()
    await expect(donde.getByRole('radio', { name: m.noCopiar })).toBeChecked()
  })

  test('desconectar saca lo tuyo del calendario', async ({ page }) => {
    await abrir(page, AGENDA)
    await ver(page, a.vista.nombres.dia)
    await conectar(page)
    await hoja(page).getByRole('switch', { name: 'Personal' }).click()
    await hoja(page).getByRole('button', { name: m.desconectar }).click()
    await expect(hoja(page).getByRole('button', { name: m.conectar })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(delDia(page, 'Llamada con la casa')).toHaveCount(0)
    await expect(panel(page, a.vista.nombres.dia).getByRole('button', { name: 'Plug and Play' })).toBeVisible()
  })

  test('las fichas caben en una línea', async ({ page }) => {
    await abrir(page, AGENDA)
    const alturas = await Promise.all([a.vista.organiza, a.vista.mapa, m.titulo].map(async (n) => (await page.getByRole('button', { name: n, exact: true }).boundingBox())?.y))
    expect(new Set(alturas.map((y) => Math.round(y ?? -1))).size).toBe(1)
    if (esCelular(page)) expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  })
})
