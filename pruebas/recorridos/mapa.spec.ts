import { expect, test, type Page } from '@playwright/test'
import { abrir, es } from './ayuda.ts'

const a = es.agenda
const t = es.mapaDia
const AGENDA = '/agenda?maqueta=lista&hoy=2027-01-12'
const MAPA = '/agenda/mapa?maqueta=lista&hoy=2027-01-12'
// La misma Josefa, sin administrar: ubica solo los eventos que organiza
const MAPA_MIEMBRO = '/agenda/mapa?maqueta=miembro&hoy=2027-01-12'

const fila = (page: Page, id: string) => page.locator(`#mapa-evento-${id}`)
const alfiler = (page: Page, titulo: string) => page.getByRole('region', { name: t.mapa }).getByRole('button', { name: titulo })
const dia = (page: Page, nombre: string) => page.getByRole('button', { name: nombre })

test.describe('Mapa del día', () => {
  test('se abre desde el Calendario; tocar un lugar marca su evento y el evento se abre', async ({ page }) => {
    await abrir(page, AGENDA)
    await page.getByRole('button', { name: a.vista.mapa, exact: true }).click()
    await expect(page).toHaveURL(/\/agenda\/mapa$/)
    await expect(page.getByRole('heading', { name: t.titulo, level: 1 })).toBeVisible()
    const lugar = alfiler(page, 'Reunión con Ana Rojas')
    await lugar.click()
    await expect(lugar).toHaveAttribute('aria-pressed', 'true')
    await expect(fila(page, 'reunion-ana')).toHaveAttribute('data-marcado', 'true')
    // Los que no tienen ubicación también están en la lista
    const almuerzo = fila(page, 'almuerzo-12')
    await expect(almuerzo.getByRole('button', { name: t.ubicar })).toBeVisible()
    await almuerzo.getByRole('button', { name: /^Almuerzo del grupo/ }).click()
    await expect(page).toHaveURL(/\/agenda\/almuerzo-12$/)
    await expect(page.getByRole('heading', { name: 'Almuerzo del grupo', exact: true })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('heading', { name: t.titulo, level: 1 })).toBeVisible()
  })

  test('cada día con lo suyo, en orden, y sin contar a quien está en lista de espera', async ({ page }) => {
    await abrir(page, MAPA)
    const horas = async () => (await page.locator('[id^="mapa-evento-"]').allInnerTexts()).map((x) => /\d\d:\d\d/.exec(x)?.[0])
    expect(await horas()).toEqual([...(await horas())].sort())
    await dia(page, 'Miércoles 13 de enero').click()
    const google = fila(page, 'google')
    await expect(google.getByRole('img', { name: /^Van / })).toBeVisible()
    await expect(google.getByRole('img', { name: /Paula Torres/ })).toHaveCount(0)
    await expect(fila(page, 'plug')).toHaveCount(0)
    // Un rato ocupado no es un evento
    await dia(page, 'Viernes 15 de enero').click()
    await expect(page.locator('[id^="mapa-evento-"]').first()).toBeVisible()
    await expect(page.getByText('Clase online')).toHaveCount(0)
    // El Calendario queda en el día que se miraba
    await page.getByRole('button', { name: a.titulo, exact: true }).click()
    await page.getByRole('tab', { name: a.vista.nombres.dia }).click()
    await expect(dia(page, 'Viernes 15 de enero')).toHaveAttribute('aria-pressed', 'true')
  })

  test('ubicar un evento con las coordenadas de Google Maps, cambiarlo y quitarlo', async ({ page }) => {
    await abrir(page, MAPA)
    const cena = fila(page, 'cena')
    await expect(alfiler(page, 'Cena con exalumnos UC')).toHaveCount(0)
    await cena.getByRole('button', { name: t.ubicar }).click()
    const hoja = page.getByRole('dialog', { name: t.ubicar })
    const punto = hoja.getByRole('textbox', { name: t.punto })
    await expect(hoja.getByRole('link', { name: t.buscar })).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\//)
    await punto.fill('Foreign Cinema')
    await hoja.getByRole('button', { name: es.guardar }).click()
    await expect(hoja.getByText(t.sinCoordenadas)).toBeVisible()
    await punto.fill('https://maps.app.goo.gl/abc123')
    await hoja.getByRole('button', { name: es.guardar }).click()
    await expect(hoja.getByText(t.enlaceCorto)).toBeVisible()
    await punto.fill('(37.7564, -122.4192)')
    await hoja.getByRole('button', { name: es.guardar }).click()
    await expect(hoja).toHaveCount(0)
    await expect(alfiler(page, 'Cena con exalumnos UC')).toBeVisible()
    await cena.getByRole('button', { name: t.cambiar }).click()
    const otra = page.getByRole('dialog', { name: t.cambiar })
    await expect(otra.getByRole('textbox', { name: t.punto })).toHaveValue('37.7564, -122.4192')
    await otra.getByRole('button', { name: t.quitar }).click()
    await expect(alfiler(page, 'Cena con exalumnos UC')).toHaveCount(0)
    await expect(cena.getByRole('button', { name: t.ubicar })).toBeVisible()
  })

  test('sin administrar no se ubican eventos ajenos ni se ven las cerradas de otros', async ({ page }) => {
    await abrir(page, MAPA_MIEMBRO)
    const plug = fila(page, 'plug')
    await expect(plug.getByRole('button', { name: /Plug and Play/ })).toBeVisible()
    await expect(plug.getByRole('button', { name: t.cambiar })).toHaveCount(0)
    await expect(fila(page, 'sequoia')).toHaveCount(0)
    await expect(alfiler(page, 'Reunión con Sequoia')).toHaveCount(0)
    await dia(page, 'Miércoles 13 de enero').click()
    await expect(fila(page, 'google')).toBeVisible()
    await expect(fila(page, 'charla-plaid')).toHaveCount(0)
  })
})
