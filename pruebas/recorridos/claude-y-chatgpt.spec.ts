import { expect, test, type Page } from '@playwright/test'
import { abrir, es, esCelular, LISTA } from './ayuda.ts'

const ia = es.ia

// Tu perfil: en el celular se llega con tu foto, arriba a la derecha de Grupo; en el computador, por la barra lateral
async function irAlPerfil(page: Page) {
  if (esCelular(page)) {
    await page.getByRole('navigation', { name: es.navegacion }).getByRole('link', { name: es.secciones.grupo }).click()
    await page.getByRole('main').getByRole('link', { name: es.perfil.titulo }).click()
  } else {
    await page.getByRole('navigation', { name: es.navegacion }).getByRole('link', { name: es.secciones.perfil }).click()
  }
  await expect(page.getByRole('button', { name: ia.titulo })).toBeVisible()
}

// Para que Copiar funcione de verdad en la prueba
test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

test.describe('Claude y ChatGPT, en Tu perfil', () => {
  test('la fila abre las instrucciones con la dirección, y se vuelve', async ({ page }) => {
    await abrir(page, LISTA)
    await irAlPerfil(page)
    await page.getByRole('button', { name: ia.titulo }).click()
    await expect(page.getByRole('heading', { name: ia.titulo, level: esCelular(page) ? 1 : 2 })).toBeVisible()
    await expect(page.getByRole('group', { name: ia.direccion })).toContainText('/mcp')
    await expect(page.getByRole('heading', { name: ia.conectar, exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: ia.desconectar })).toBeVisible()
    await expect(page.getByRole('listitem')).toHaveCount(3)
    await expect(page.getByText(ia.dondeClaude[1])).toBeVisible()
    await expect(page.getByText(ia.dondeChatgpt[1])).toBeVisible()
    await expect(page.getByText(ia.comoDesconectar[0].trim(), { exact: false })).toBeVisible()
    if (esCelular(page)) {
      await page.getByRole('button', { name: es.perfil.titulo }).click()
    } else {
      await page.getByRole('button', { name: es.cerrar }).click()
    }
    await expect(page.getByRole('heading', { name: ia.conectar, exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: ia.titulo })).toBeVisible()
  })

  test('Copiar copia la dirección, dice Copiada y vuelve a Copiar', async ({ page }) => {
    await abrir(page, LISTA)
    await irAlPerfil(page)
    await page.getByRole('button', { name: ia.titulo }).click()
    await page.getByRole('button', { name: ia.copiar }).click()
    await expect(page.getByRole('button', { name: ia.copiada })).toBeVisible()
    const copiado = await page.evaluate(() => navigator.clipboard.readText())
    expect(copiado).toBe(`${new URL(page.url()).origin}/mcp`)
    await expect(page.getByRole('button', { name: ia.copiar })).toBeVisible({ timeout: 4_000 })
  })

  test('el primer paso cambia entre celular y computador', async ({ page }) => {
    await abrir(page, LISTA)
    await irAlPerfil(page)
    await page.getByRole('button', { name: ia.titulo }).click()
    if (esCelular(page)) {
      await expect(page.getByText(ia.abrirEnElComputador)).toBeVisible()
      await expect(page.getByText(ia.abrir, { exact: true })).toHaveCount(0)
    } else {
      await expect(page.getByText(ia.abrir, { exact: true })).toBeVisible()
      await expect(page.getByText(ia.abrirEnElComputador)).toHaveCount(0)
    }
  })
})
