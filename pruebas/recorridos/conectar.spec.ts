import { expect, test, type Page } from '@playwright/test'
import { es } from './ayuda.ts'

const ia = es.ia

// «Permitir»: la maqueta de desarrollo responde en lugar de Supabase; ?conectar= elige el caso
const enlace = (caso = 'claude') => `/conectar?maqueta=lista&authorization_id=a1&conectar=${caso}`
const volvioA = (page: Page) => page.evaluate(() => (window as unknown as { puenteVolvioA?: string }).puenteVolvioA)

test.describe('Permitir (conectar Claude o ChatGPT)', () => {
  test('permitir con Claude vuelve a Claude con el código', async ({ page }) => {
    await page.goto(enlace())
    await expect(page).toHaveTitle(ia.pregunta('Claude'))
    await expect(page.getByRole('heading', { level: 1, name: ia.pregunta('Claude') })).toBeVisible()
    await expect(page.getByText(ia.podra)).toBeVisible()
    // Sin barras de la app
    await expect(page.getByRole('navigation')).toHaveCount(0)
    await page.getByRole('button', { name: ia.permitir }).click()
    await expect(page.getByRole('status').filter({ hasText: ia.volviendo('Claude') })).toBeVisible()
    await expect.poll(() => volvioA(page)).toContain('claude.ai')
    expect(await volvioA(page)).toContain('code=maqueta')
  })

  test('cancelar vuelve a Claude con el rechazo', async ({ page }) => {
    await page.goto(enlace())
    await page.getByRole('button', { name: ia.cancelar }).click()
    await expect(page.getByRole('status').filter({ hasText: ia.volviendo('Claude') })).toBeVisible()
    await expect.poll(() => volvioA(page)).toContain('error=access_denied')
  })

  test('con ChatGPT pregunta por ChatGPT y vuelve a ChatGPT', async ({ page }) => {
    await page.goto(enlace('chatgpt'))
    await expect(page.getByRole('heading', { level: 1, name: ia.pregunta('ChatGPT') })).toBeVisible()
    await page.getByRole('button', { name: ia.permitir }).click()
    await expect(page.getByRole('status').filter({ hasText: ia.volviendo('ChatGPT') })).toBeVisible()
    await expect.poll(() => volvioA(page)).toContain('chatgpt.com')
  })

  test('si ya lo había permitido, vuelve sola sin preguntar', async ({ page }) => {
    await page.goto(enlace('lista'))
    await expect(page.getByRole('status').filter({ hasText: ia.volviendo('Claude') })).toBeVisible()
    await expect(page.getByRole('button', { name: ia.permitir })).toHaveCount(0)
    await expect.poll(() => volvioA(page)).toContain('code=maqueta')
  })

  test('de otra app, el enlace no sirve y se va a Puente', async ({ page }) => {
    await page.goto(enlace('otra'))
    await expect(page.getByRole('heading', { level: 1, name: ia.noSirve })).toBeVisible()
    await expect(page.getByText(ia.deNuevo)).toBeVisible()
    await expect(page.getByRole('button', { name: ia.permitir })).toHaveCount(0)
    await page.getByRole('button', { name: ia.irAPuente }).click()
    await expect(page).toHaveURL(/\/hoy/)
  })

  test('sin id, el enlace no sirve', async ({ page }) => {
    await page.goto('/conectar?maqueta=lista')
    await expect(page.getByRole('heading', { level: 1, name: ia.noSirve })).toBeVisible()
    await page.getByRole('button', { name: ia.irAPuente }).click()
    await expect(page).toHaveURL(/\/hoy/)
  })
})
