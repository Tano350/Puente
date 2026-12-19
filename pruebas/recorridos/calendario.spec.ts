import { expect, test, type Page } from '@playwright/test'
import { abrir, es } from './ayuda.ts'

const t = es.tuCalendario
const CUENTA = 'diego.larrain@example.com'
const pantalla = (estado?: 'compartir' | 'elegir' | 'permiso') => `/perfil/calendario?maqueta=lista&hoy=2027-01-12${estado ? `&calendario=${estado}` : ''}`

// Lo que haría Google: cambia los calendarios de la maqueta y le pide a la pantalla que vuelva a mirar
async function enGoogle(page: Page, cambio: 'liberarDiego' | 'darPermiso') {
  await page.evaluate(async (que) => {
    const { cambiarCalendariosDeMaqueta } = await import('/src/datos/maqueta.ts')
    const { consultas } = await import('/src/datos/consultas.ts')
    cambiarCalendariosDeMaqueta((lista) =>
      lista.map((c) => {
        if (que === 'darPermiso') return c.google_id === 'cal-josefa' ? { ...c, permiso: 'owner' } : c
        return c.google_id === 'cal-diego' ? { ...c, persona: null } : c
      }),
    )
    await consultas.invalidateQueries()
  }, cambio)
}

test.describe('Tu calendario', () => {
  test('sin calendario a la vista: los tres pasos para compartirlo, con el correo para copiar', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined)
    await abrir(page, pantalla('compartir'))
    await expect(page.getByRole('heading', { name: t.compartir, level: 2 })).toBeVisible()
    for (const punto of [t.crear, t.vuelve]) await expect(page.getByText(punto)).toBeVisible()
    await expect(page.getByText(t.compartelo)).toBeVisible()
    await expect(page.getByText(CUENTA)).toBeVisible()
    // El segundo paso espera: no dice qué hacer todavía
    await expect(page.getByRole('heading', { name: t.permiso, level: 2 })).toBeVisible()
    await expect(page.getByText(t.loNota)).toBeHidden()
    const google = page.getByRole('link', { name: t.abrirGoogle })
    await expect(google).toHaveAttribute('href', 'https://calendar.google.com/calendar/r/settings')
    await expect(google).toHaveAttribute('target', '_blank')
    await page.getByRole('button', { name: t.copiar }).click()
    await expect(page.getByRole('status').filter({ hasText: t.copiaste })).toBeVisible()
    // No hay nada que elegir: sin calendarios libres no aparece la lista
    await expect(page.getByRole('radiogroup')).toBeHidden()
  })

  test('cuando aparece uno libre, se elige y queda todo listo', async ({ page }) => {
    await abrir(page, pantalla('compartir'))
    await expect(page.getByRole('heading', { name: t.compartir, level: 2 })).toBeVisible()
    // En Google se libera un calendario con permiso para hacer cambios: aparece la lista sin tocar nada
    await enGoogle(page, 'liberarDiego')
    await expect(page.getByRole('heading', { name: t.elige, level: 2 })).toBeVisible()
    const lista = page.getByRole('radiogroup', { name: t.calendarios })
    await expect(lista.getByRole('radio')).toHaveCount(1)
    await lista.getByRole('radio', { name: 'Diego: The Bridge' }).click({ force: true })
    await expect(page.getByRole('status').filter({ hasText: t.elegiste('Diego: The Bridge') })).toBeVisible()
    // Ya tiene permiso para hacer cambios: los dos pasos quedan hechos
    await expect(page.getByText('Diego: The Bridge', { exact: true })).toBeVisible()
    await expect(page.getByText(t.ponEventos)).toBeVisible()
    await expect(page.getByRole('button', { name: t.cambiar })).toBeVisible()
    await expect(page.getByText(t.grupoVe('Diego: The Bridge'))).toBeVisible()
  })

  test('«No está en la lista» muestra cómo compartirlo y se puede volver a la lista', async ({ page }) => {
    await abrir(page, pantalla('elegir'))
    await page.getByRole('button', { name: t.noEsta }).click()
    await expect(page.getByRole('heading', { name: t.compartir, level: 2 })).toBeVisible()
    await expect(page.getByText(t.crear)).toBeVisible()
    await page.getByRole('button', { name: t.elige }).click()
    await expect(page.getByRole('radiogroup', { name: t.calendarios })).toBeVisible()
  })

  test('sin permiso para hacer cambios: el segundo paso dice qué cambiar y se arregla solo', async ({ page }) => {
    await abrir(page, pantalla('permiso'))
    await expect(page.getByRole('heading', { name: t.elige, level: 2 })).toBeVisible()
    await expect(page.getByText('Josefa: The Bridge', { exact: true }).first()).toBeVisible()
    await expect(page.getByText(t.cambiaPermiso(CUENTA))).toBeVisible()
    await expect(page.getByText(t.loNota)).toBeVisible()
    await expect(page.getByRole('link', { name: t.abrirGoogle })).toBeVisible()
    await expect(page.getByText(t.grupoVe('Josefa: The Bridge'))).toBeVisible()
    // La sincronización está encendida (?calendario=): no sale la nota de «apagada»
    await expect(page.getByText(t.apagada)).toBeHidden()
    // Para los lectores de pantalla, el paso hecho dice «listo»
    await expect(page.getByRole('listitem').first().getByText(t.hecho)).toBeAttached()
    // En Google le dan el permiso: lo ve sin tocar nada
    await enGoogle(page, 'darPermiso')
    await expect(page.getByText(t.ponEventos)).toBeVisible()
    await expect(page.getByText(t.loNota)).toBeHidden()
  })

  test('«Cambiar» muestra la lista con el tuyo marcado y los libres', async ({ page }) => {
    await abrir(page, pantalla())
    await expect(page.getByText(t.ponEventos)).toBeVisible()
    await page.getByRole('button', { name: t.cambiar }).click()
    const lista = page.getByRole('radiogroup', { name: t.calendarios })
    await expect(lista.getByRole('radio', { name: 'Josefa: The Bridge' })).toBeChecked()
    await expect(lista.getByRole('radio')).toHaveCount(3)
    await lista.getByRole('radio', { name: 'Diego: The Bridge' }).click({ force: true })
    await expect(page.getByRole('status').filter({ hasText: t.elegiste('Diego: The Bridge') })).toBeVisible()
    // Diego le dio permiso para hacer cambios: sigue todo listo, con el nombre nuevo
    await expect(page.getByText('Diego: The Bridge', { exact: true })).toBeVisible()
    await expect(page.getByText(t.grupoVe('Diego: The Bridge'))).toBeVisible()
  })

  test('sin la sincronización encendida lo dice debajo', async ({ page }) => {
    await abrir(page, pantalla())
    await expect(page.getByText(t.apagada)).toBeVisible()
  })

  test('el botón de volver dice de dónde vienes', async ({ page }) => {
    await abrir(page, pantalla())
    await expect(page.getByRole('button', { name: es.perfil.titulo })).toBeVisible()
    // Desde el aviso de la Agenda (navegación dentro de la app, para no perder la maqueta)
    await page.evaluate(() => {
      window.history.pushState({ usr: { desde: 'agenda' }, key: 'agenda', idx: 1 }, '', '/perfil/calendario')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await expect(page.getByRole('button', { name: es.secciones.agenda, exact: true })).toBeVisible()
    await page.getByRole('button', { name: es.secciones.agenda, exact: true }).click()
    await expect(page).toHaveURL(/\/agenda/)
  })
})
