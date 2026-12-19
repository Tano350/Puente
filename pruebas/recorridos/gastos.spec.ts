import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { expect, test, type Page } from '@playwright/test'
import { abrir, es, esCelular } from './ayuda.ts'

const g = es.gastos
const an = g.anotar
const GASTOS = '/gastos?maqueta=lista&hoy=2027-01-12'
// La misma Josefa sin administrar: lo que puede o no con un gasto ajeno se ve solo así (administrando, cambia todo)
const MIEMBRO = '/gastos?maqueta=miembro&hoy=2027-01-12'

// Un gasto de la lista, por su título
const gasto = (page: Page, titulo: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${titulo}`) })

// El panel que se abre encima: pantalla entera en el celular, columna del lado en el computador
const panel = (page: Page, nombre: string) => (esCelular(page) ? page.getByRole('main') : page.getByRole('complementary', { name: nombre }))

async function anotar(page: Page) {
  await page.getByRole('button', { name: g.lista.anotar }).first().click()
  return panel(page, an.titulo)
}

// Desmarca a todos (parte con quienes están allá: si falta alguien, el botón dice "Todos")
async function aNadie(p: ReturnType<typeof panel>) {
  const todos = p.getByRole('button', { name: an.todos, exact: true })
  if (await todos.isVisible()) await todos.click()
  await p.getByRole('button', { name: an.ninguno, exact: true }).click()
}

// Marca a alguien de la lista (por su nombre). La casilla de verdad está escondida en la fila: se lleva al medio, para
// que en el computador no quede bajo el pie del panel (con un gasto en pesos, el formulario es más alto)
async function marcar(p: ReturnType<typeof panel>, nombre: string) {
  const casilla = p.getByRole('checkbox', { name: new RegExp(`^${nombre} `) })
  await casilla.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  await casilla.check({ force: true })
}

// Deja marcadas solo a estas personas (por su nombre en la lista)
async function soloEntre(p: ReturnType<typeof panel>, nombres: string[]) {
  await aNadie(p)
  for (const nombre of nombres) await marcar(p, nombre)
}

// Elige la forma de dividir en su hoja (el menú, en el computador)
async function dividir(page: Page, p: ReturnType<typeof panel>, ahora: string, forma: string) {
  await p.getByRole('button', { name: ahora, exact: true }).click()
  await page.getByRole('dialog', { name: an.comoDividir }).getByRole('button', { name: forma }).click()
}

// Una foto gris de 8×10 px, para la boleta
const FOTO = { name: 'boleta.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAKCAIAAAAGpYjXAAAAD0lEQVR4nGN4hwMwDHcJAPnu3yF5GLxcAAAAAElFTkSuQmCC', 'base64') }

test.describe('Gastos', () => {
  test('anotar un gasto en partes iguales', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Taxi de prueba')
    await p.getByRole('textbox', { name: an.monto }).fill('30')
    await soloEntre(p, ['Tú', 'Andrés', 'Benjamín'])
    await expect(p.getByRole('status').filter({ hasText: an.cadaUna(3, 'US$ 10,00') })).toBeVisible()
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Taxi de prueba') })).toBeVisible()
    // Pagaste los 30 y prestaste los 20 de los otros dos
    await expect(gasto(page, 'Taxi de prueba')).toHaveAccessibleName(/Pagaste US\$ 30,00 prestaste US\$ 20,00/)
  })

  test('anotar con montos exactos: avisa cuánto falta por repartir', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Cena de prueba')
    await p.getByRole('textbox', { name: an.monto }).fill('30')
    await dividir(page, p, an.divisiones.iguales, an.formas.exactos)
    await expect(p.getByRole('button', { name: an.divisiones.exactos })).toBeVisible()
    // Solo yo: con 10 de los 30, faltan 20
    await soloEntre(p, ['Tú'])
    await p.getByRole('textbox', { name: an.tuParte }).fill('10')
    await expect(p.getByText(an.faltan('US$ 20,00'))).toBeVisible()
    // Sumo a Andrés: 25 es de más; 20 cuadra
    await p.getByRole('checkbox', { name: /^Andrés / }).check({ force: true })
    await p.getByRole('textbox', { name: an.parteDe('Andrés') }).fill('25')
    await expect(p.getByText(an.tePasaste('US$ 5,00'))).toBeVisible()
    await p.getByRole('textbox', { name: an.parteDe('Andrés') }).fill('20')
    await expect(p.getByText(an.tePasaste('US$ 5,00'))).toHaveCount(0)
    await expect(p.getByText(an.faltan('US$ 20,00'))).toHaveCount(0)
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Cena de prueba') })).toBeVisible()
    await expect(gasto(page, 'Cena de prueba')).toHaveAccessibleName(/prestaste US\$ 20,00/)
  })

  test('anotar un gasto solo mío', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Café de prueba')
    await p.getByRole('textbox', { name: an.monto }).fill('4,50')
    await dividir(page, p, an.divisiones.iguales, an.formas.solo)
    await expect(p.getByRole('button', { name: an.divisiones.solo })).toBeVisible()
    await expect(p.getByText(an.soloTu)).toBeVisible()
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(gasto(page, 'Café de prueba')).toHaveAccessibleName(new RegExp(g.lista.conmigo.solotuyo))
    await gasto(page, 'Café de prueba').click()
    // Primero el detalle abierto: mientras la lista sigue a la vista, "Solo tuyo" aparece dos veces
    await expect(panel(page, 'Café de prueba').getByRole('heading', { name: 'Café de prueba' })).toBeVisible()
    await expect(panel(page, 'Café de prueba').getByText(g.detalle.soloTuyo)).toBeVisible()
  })

  test('entre quiénes: parte con quienes están allá y "Como el último"', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.monto }).fill('40')
    // El 12 de enero están los 14; el 27, Ignacio y Vicente ya volvieron
    await expect(p.getByRole('button', { name: an.ninguno, exact: true })).toBeVisible()
    await p.getByLabel(an.fecha).fill('2027-01-27')
    await expect(p.getByRole('checkbox', { name: /^Ignacio / })).not.toBeChecked()
    await expect(p.getByRole('checkbox', { name: /^Vicente / })).not.toBeChecked()
    await expect(p.getByRole('checkbox', { name: /^Andrés / })).toBeChecked()
    // Tu último gasto compartido fue el Uber: Catalina, Diego, Martina y tú
    await p.getByRole('button', { name: an.comoElUltimo('Catalina, Diego y Martina') }).click()
    await expect(p.getByRole('status').filter({ hasText: an.cadaUna(4, 'US$ 10,00') })).toBeVisible()
    // Ya elegidos a mano, cambiar la fecha no los toca
    await p.getByLabel(an.fecha).fill('2027-01-12')
    await expect(p.getByRole('status').filter({ hasText: an.cadaUna(4, 'US$ 10,00') })).toBeVisible()
  })

  test('antes del viaje, "Nuevo gasto" parte con todos marcados, también quien paga', async ({ page }) => {
    // El 10 de diciembre nadie está allá; Tomás y Martín todavía no ponen sus fechas
    await abrir(page, '/gastos?maqueta=lista&hoy=2026-12-10')
    const p = await anotar(page)
    await expect(p.getByRole('checkbox', { name: /^Tú / })).toBeChecked()
    await expect(p.getByRole('checkbox', { name: /^Andrés / })).toBeChecked()
    await expect(p.getByRole('button', { name: an.ninguno, exact: true })).toBeVisible()
  })

  test('la foto de la boleta: tocarla la abre y la X la quita', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await page.locator('#anotar-foto').setInputFiles(FOTO)
    await p.getByRole('button', { name: an.verFoto }).click()
    const visor = page.getByRole('dialog', { name: g.detalle.foto })
    await expect(visor.getByRole('img')).toBeVisible()
    await visor.getByRole('button', { name: es.cerrar }).click()
    await expect(visor).toHaveCount(0)
    await expect(p.getByRole('button', { name: an.verFoto })).toBeVisible()
    await p.getByRole('button', { name: an.quitarFoto }).click()
    await expect(p.getByRole('button', { name: an.fotoBoleta })).toBeVisible()
  })

  test('con parte en un gasto que pagó otro, agrego la foto de la boleta y puedo deshacerla', async ({ page }) => {
    await abrir(page, MIEMBRO)
    // Lo pagó Catalina y no tiene foto: Tú no lo puedes editar, pero sí agregar la foto
    await gasto(page, 'Caltrain a San Francisco').click()
    const p = panel(page, 'Caltrain a San Francisco')
    await expect(p.getByRole('button', { name: g.detalle.editar })).toHaveCount(0)
    await page.locator('input[type="file"]').last().setInputFiles(FOTO)
    await expect(p.getByRole('button', { name: g.detalle.verBoleta })).toBeVisible()
    const aviso = page.getByRole('status').filter({ hasText: g.detalle.agregasteFoto })
    await expect(aviso).toBeVisible()
    // La foto es mía: Deshacer la quita y vuelve el botón de agregar
    await aviso.getByRole('button', { name: es.deshacer }).click()
    await expect(p.getByRole('button', { name: g.detalle.agregarFoto })).toBeVisible()
    await expect(p.getByRole('button', { name: g.detalle.verBoleta })).toHaveCount(0)
  })

  test('la foto que puse la quito después desde el visor, y Deshacer la devuelve', async ({ page }) => {
    await abrir(page, MIEMBRO)
    await gasto(page, 'Caltrain a San Francisco').click()
    const p = panel(page, 'Caltrain a San Francisco')
    await page.locator('input[type="file"]').last().setInputFiles(FOTO)
    await p.getByRole('button', { name: g.detalle.verBoleta }).click()
    const visor = page.getByRole('dialog', { name: g.detalle.boletaDe('Caltrain a San Francisco') })
    await visor.getByRole('button', { name: g.detalle.quitarFoto }).click()
    // El visor se cierra y el foco queda en el botón, que ahora es el de agregar
    await expect(visor).toHaveCount(0)
    await expect(p.getByRole('button', { name: g.detalle.agregarFoto })).toBeFocused()
    const aviso = page.getByRole('status').filter({ hasText: g.detalle.quitasteFoto })
    await aviso.getByRole('button', { name: es.deshacer }).click()
    await expect(p.getByRole('button', { name: g.detalle.verBoleta })).toBeVisible()
  })

  test('la foto que puso otro la puedo ver, pero no quitarla ni cambiarla', async ({ page }) => {
    await abrir(page, MIEMBRO)
    // Diego pagó el supermercado y puso la foto; Tú tienes parte
    await gasto(page, 'Supermercado').click()
    const p = panel(page, 'Supermercado')
    await expect(p.getByRole('button', { name: g.detalle.agregarFoto })).toHaveCount(0)
    await expect(p.getByRole('button', { name: g.detalle.editar })).toHaveCount(0)
    await p.getByRole('button', { name: g.detalle.verBoleta }).click()
    const visor = page.getByRole('dialog', { name: g.detalle.boletaDe('Supermercado') })
    await expect(visor.getByRole('img')).toBeVisible()
    await expect(visor.getByRole('button', { name: es.cerrar })).toBeVisible()
    await expect(visor.getByRole('button', { name: g.detalle.quitarFoto })).toHaveCount(0)
    await expect(page.getByRole('button', { name: an.quitarFoto })).toHaveCount(0)
    await expect(page.getByRole('button', { name: g.detalle.agregarFoto })).toHaveCount(0)
  })

  test('quien administra quita cualquier foto desde el visor; sin señal no, y el visor dice por qué', async ({ page }) => {
    await abrir(page, GASTOS)
    await gasto(page, 'Supermercado').click()
    const p = panel(page, 'Supermercado')
    await p.getByRole('button', { name: g.detalle.verBoleta }).click()
    const visor = page.getByRole('dialog', { name: g.detalle.boletaDe('Supermercado') })
    const quitar = visor.getByRole('button', { name: g.detalle.quitarFoto })
    // Tab pasa de "Cerrar" a "Quitar foto" y vuelve, sin salir del visor
    await expect(visor.getByRole('button', { name: es.cerrar })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(quitar).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(visor.getByRole('button', { name: es.cerrar })).toBeFocused()
    // Sin señal se ve apagado; tocarlo lo explica y la foto sigue
    await page.evaluate(() => window.puenteSenal?.(false))
    await expect(quitar).toHaveAttribute('aria-disabled', 'true')
    await quitar.click({ force: true })
    await expect(visor.getByText(g.detalle.necesitasConexion)).toBeVisible()
    await expect(visor.getByRole('img')).toBeVisible()
    // Al volver la señal, el aviso se va y ya se puede
    await page.evaluate(() => window.puenteSenal?.(true))
    await expect(visor.getByText(g.detalle.necesitasConexion)).toHaveCount(0)
    await quitar.click()
    await expect(visor).toHaveCount(0)
    await expect(p.getByRole('button', { name: g.detalle.agregarFoto })).toBeVisible()
    await page.getByRole('status').filter({ hasText: g.detalle.quitasteFoto }).getByRole('button', { name: es.deshacer }).click()
    await expect(p.getByRole('button', { name: g.detalle.verBoleta })).toBeVisible()
  })

  test('sin señal se edita y se elimina un gasto que todavía no sube', async ({ page }) => {
    await abrir(page, GASTOS)
    await page.evaluate(() => window.puenteSenal?.(false))
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Peaje sin señal')
    await p.getByRole('textbox', { name: an.monto }).fill('12')
    await p.getByRole('button', { name: an.anotar }).click()
    await gasto(page, 'Peaje sin señal').click()
    await panel(page, 'Peaje sin señal').getByRole('button', { name: g.detalle.editar }).click()
    const e = panel(page, an.editar)
    await e.getByRole('textbox', { name: an.queFue }).fill('Peaje a Stanford')
    await e.getByRole('button', { name: an.guardar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.guardaste })).toBeVisible()
    const detalle = panel(page, 'Peaje a Stanford')
    await expect(detalle.getByRole('heading', { name: 'Peaje a Stanford' })).toBeVisible()
    await detalle.getByRole('button', { name: g.detalle.eliminar }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: g.detalle.eliminar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.eliminaste('Peaje a Stanford') })).toBeVisible()
    await expect(gasto(page, 'Peaje a Stanford')).toHaveCount(0)
    // Uno que ya subió sigue pidiendo conexión
    await gasto(page, 'Arriendo de bicicletas').click()
    const editar = panel(page, 'Arriendo de bicicletas').getByRole('button', { name: g.detalle.editar })
    await expect(editar).toHaveAttribute('aria-disabled', 'true')
    await editar.click({ force: true })
    await expect(page.getByText(g.detalle.necesitasConexion)).toBeVisible()
  })

  test('sin señal, corregir un gasto que no sube deja su foto, y quitarla la saca de la espera', async ({ page }) => {
    await abrir(page, GASTOS)
    await page.evaluate(() => window.puenteSenal?.(false))
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Taxi con foto')
    await p.getByRole('textbox', { name: an.monto }).fill('9')
    await page.locator('#anotar-foto').setInputFiles(FOTO)
    await p.getByRole('button', { name: an.anotar }).click()
    // Corregir el título no le quita la foto que espera
    await gasto(page, 'Taxi con foto').click()
    await panel(page, 'Taxi con foto').getByRole('button', { name: g.detalle.editar }).click()
    await panel(page, an.editar).getByRole('textbox', { name: an.queFue }).fill('Taxi al centro')
    await panel(page, an.editar).getByRole('button', { name: an.guardar }).click()
    const detalle = panel(page, 'Taxi al centro')
    await expect(detalle.getByRole('button', { name: g.detalle.verBoleta })).toBeVisible()
    // Quitarla al corregir: cuando vuelve la señal, sube el gasto y la foto no
    await detalle.getByRole('button', { name: g.detalle.editar }).click()
    await panel(page, an.editar).getByRole('button', { name: an.quitarFoto }).click()
    await panel(page, an.editar).getByRole('button', { name: an.guardar }).click()
    await expect(panel(page, 'Taxi al centro').getByText(g.detalle.sinSubir)).toBeVisible()
    await page.evaluate(() => window.puenteSenal?.(true))
    await expect(panel(page, 'Taxi al centro').getByText(g.detalle.sinSubir)).toHaveCount(0)
    await expect(panel(page, 'Taxi al centro').getByRole('button', { name: g.detalle.agregarFoto })).toBeVisible()
    await expect(panel(page, 'Taxi al centro').getByRole('button', { name: g.detalle.verBoleta })).toHaveCount(0)
  })

  test('no deja anotar sin título ni monto', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(p.getByText(an.faltaQue)).toBeVisible()
    await expect(p.getByText(an.faltaMonto)).toBeVisible()
  })

  test('más de US$ 1.000 pregunta si está en pesos: corregir deja el monto listo para escribirlo', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Arriendo de prueba')
    const monto = p.getByRole('textbox', { name: an.monto })
    await monto.fill('4500000')
    await p.getByRole('button', { name: an.anotar }).click()
    const pregunta = page.getByRole('alertdialog', { name: an.enPesos })
    await expect(pregunta).toContainText(an.enDolares('US$ 4.500.000,00'))
    await pregunta.getByRole('button', { name: an.corregirMonto }).click()
    await expect(pregunta).toHaveCount(0)
    // El monto queda marcado: lo que se escribe lo reemplaza
    await expect(monto).toBeFocused()
    await page.keyboard.type('5650')
    await expect(monto).toHaveValue('5650')
    // También en dólares pasa de US$ 1.000: se anota al decir que está en dólares
    await p.getByRole('button', { name: an.anotar }).click()
    await page.getByRole('alertdialog', { name: an.enPesos }).getByRole('button', { name: an.estaEnDolares }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Arriendo de prueba') })).toBeVisible()
  })

  test('editar otra cosa de un gasto de más de US$ 1.000 no vuelve a preguntar', async ({ page }) => {
    await abrir(page, GASTOS)
    // El Airbnb de la primera semana: US$ 1.031,38 entre los 14
    await gasto(page, 'Airbnb de la primera semana').click()
    await panel(page, 'Airbnb de la primera semana').getByRole('button', { name: g.detalle.editar }).click()
    const p = panel(page, an.editar)
    await p.getByRole('textbox', { name: an.queFue }).fill('Airbnb de Palo Alto')
    await p.getByRole('button', { name: an.guardar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.guardaste })).toBeVisible()
    await expect(page.getByRole('alertdialog', { name: an.enPesos })).toHaveCount(0)
  })

  test('detalle de un gasto', async ({ page }) => {
    await abrir(page, GASTOS)
    await gasto(page, 'Uber al Plug and Play').click()
    const p = panel(page, 'Uber al Plug and Play')
    await expect(p.getByText(g.detalle.prestaste('US$ 28,80'))).toBeVisible()
    await expect(p.getByText(g.detalle.entre(4, false))).toBeVisible()
    await expect(p.getByText(g.detalle.pagaste)).toBeVisible()
  })

  test('editar un gasto', async ({ page }) => {
    await abrir(page, GASTOS)
    await gasto(page, 'Arriendo de bicicletas').click()
    await panel(page, 'Arriendo de bicicletas').getByRole('button', { name: g.detalle.editar }).click()
    const p = panel(page, an.editar)
    await p.getByRole('textbox', { name: an.queFue }).fill('Bicicletas del domingo')
    await p.getByRole('button', { name: an.guardar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.guardaste })).toBeVisible()
    // Queda abierto el gasto, ya con el título nuevo
    await expect(panel(page, 'Bicicletas del domingo').getByRole('heading', { name: 'Bicicletas del domingo' })).toBeVisible()
  })

  test('eliminar un gasto y deshacer', async ({ page }) => {
    await abrir(page, GASTOS)
    await gasto(page, 'Arriendo de bicicletas').click()
    await panel(page, 'Arriendo de bicicletas').getByRole('button', { name: g.detalle.eliminar }).click()
    const pregunta = page.getByRole('alertdialog')
    await expect(pregunta).toContainText(g.detalle.eliminarPregunta('Arriendo de bicicletas'))
    await pregunta.getByRole('button', { name: g.detalle.eliminar }).click()
    const aviso = page.getByRole('status').filter({ hasText: g.lista.eliminaste('Arriendo de bicicletas') })
    await expect(aviso).toBeVisible()
    await expect(gasto(page, 'Arriendo de bicicletas')).toHaveCount(0)
    await aviso.getByRole('button', { name: es.deshacer }).click()
    // Vuelve el gasto y se abre
    await expect(panel(page, 'Arriendo de bicicletas').getByRole('heading', { name: 'Arriendo de bicicletas' })).toBeVisible()
  })

  test('saldos: quién debe a quién', async ({ page }) => {
    await abrir(page, GASTOS)
    if (esCelular(page)) await page.getByRole('tab', { name: g.pestanas.saldos }).click()
    await expect(page.getByRole('heading', { name: g.saldos.titulo })).toBeVisible()
    // Sobre el monto va la palabra ("debes"), no un signo
    await expect(page.getByText(g.saldos.debesCorto, { exact: true })).toBeVisible()
    await expect(page.getByText(g.saldos.leDeben, { exact: true }).first()).toBeVisible()
    // Cómo saldar también está en el computador, en la columna de la derecha
    await expect(page.getByRole('heading', { name: g.saldos.comoSaldar })).toBeVisible()
  })

  test('saldar: marcar que pagué y deshacer', async ({ page }) => {
    await abrir(page, GASTOS)
    await expect(page.getByText(g.saldos.debes, { exact: true }).first()).toBeVisible()
    // El monto de la deuda, tal como se ve antes de pagar
    const monto = page.locator('[data-monto]:visible').first()
    const deuda = await monto.innerText()
    expect(deuda).toMatch(/\d/)
    await page.getByRole('button', { name: g.saldos.saldar }).first().click()
    const hoja = page.getByRole(esCelular(page) ? 'dialog' : 'complementary', { name: g.saldos.saldar })
    await expect(hoja.getByText(g.saldos.lePagas('Martina'))).toBeVisible()
    await hoja.getByRole('button', { name: g.saldos.marcarPagado }).click()
    const aviso = page.getByRole('status').filter({ hasText: g.saldos.pagaste('Martina') })
    await expect(aviso).toBeVisible()
    // La tarjeta pasa a "al día" y el monto de la deuda se va
    await expect(page.getByText(g.saldos.alDia).first()).toBeVisible()
    await expect(page.locator('[data-monto]:visible')).toHaveCount(0)
    await aviso.getByRole('button', { name: es.deshacer }).click()
    // Deshacer devuelve la deuda, con el mismo monto
    await expect(page.getByText(g.saldos.debes, { exact: true }).first()).toBeVisible()
    await expect(page.locator('[data-monto]:visible').first()).toHaveText(deuda)
  })

  test('me pagó: quien recibe marca lo que le transfirieron, y Deshacer lo devuelve', async ({ page }) => {
    await abrir(page, GASTOS)
    // Pagas una cena de tres: los otros dos te deben su parte
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Cena de prueba')
    await p.getByRole('textbox', { name: an.monto }).fill('600')
    await soloEntre(p, ['Tú', 'Andrés', 'Benjamín'])
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Cena de prueba') })).toBeVisible()
    if (esCelular(page)) await page.getByRole('tab', { name: g.pestanas.saldos }).click()
    // En el computador queda abierto el gasto recién anotado, encima de la columna de la derecha
    else await panel(page, 'Cena de prueba').getByRole('button', { name: es.cerrar }).click()
    // La tarjeta dice cuánto te deben, sin una línea de quiénes: eso se ve en Cómo saldar
    await expect(page.getByText(new RegExp(`^${g.saldos.teDeben}`)).first()).toBeVisible()
    await expect(page.getByText(/te transfieren?\.$/)).toHaveCount(0)
    const botones = page.getByRole('button', { name: / me pagó$/ })
    const cuantos = await botones.count()
    expect(cuantos).toBeGreaterThan(0)
    const nombre = (await botones.first().getAttribute('aria-label'))?.replace(/ me pagó$/, '') ?? ''
    await expect(botones.first()).toHaveText(g.saldos.mePago)
    await botones.first().click()
    const aviso = page.getByRole('status').filter({ hasText: g.saldos.tePago(nombre) })
    await expect(aviso).toBeVisible()
    // Queda uno menos por marcar y esa transferencia pasa a las pagadas
    await expect(botones).toHaveCount(cuantos - 1)
    const pagada = page.getByText(new RegExp(`^${nombre} te transfirió US\\$ `))
    await expect(pagada).toHaveCount(1)
    await aviso.getByRole('button', { name: es.deshacer }).click()
    await expect(botones).toHaveCount(cuantos)
    await expect(pagada).toHaveCount(0)
  })

  test('rendición: marcar y desmarcar gastos', async ({ page }) => {
    await abrir(page, GASTOS)
    if (esCelular(page)) await page.getByRole('tab', { name: g.pestanas.rendicion }).click()
    else await page.getByRole('button', { name: g.rendicion.prepararRendicion }).click()
    const cafe = page.getByRole('checkbox', { name: /Café con Laura Chen/ })
    await expect(cafe).toHaveAttribute('aria-checked', 'true')
    // El café es solo tuyo: no hay una parte que explicar
    await expect(page.getByText(g.rendicion.cuantos(1, false), { exact: true })).toBeVisible()
    await cafe.click()
    await expect(cafe).toHaveAttribute('aria-checked', 'false')
    await expect(page.getByText(g.rendicion.marca)).toBeVisible()
    // El total de "Vas a rendir" se actualiza (aria-live) y queda en cero
    await expect(page.locator('[aria-live="polite"]').filter({ hasText: /^US\$ 0,00$/ })).toBeVisible()
    const uber = page.getByRole('checkbox', { name: /Uber al Plug and Play/ })
    await uber.click()
    await expect(uber).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByText(g.rendicion.cuantos(1))).toBeVisible()
  })

  test('comprobante PDF: se adjunta al anotar y se incluye en la rendición filtrada', async ({ page }) => {
    const recibo = await PDFDocument.create()
    for (const texto of ['Página de prueba uno', 'Página de prueba dos']) recibo.addPage().drawText(texto)
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Comprobante PDF de prueba')
    await p.getByRole('textbox', { name: an.monto }).fill('48')
    await soloEntre(p, ['Tú', 'Andrés'])
    await p.getByRole('button', { name: g.grupo.titulo, exact: true }).click()
    await page.getByRole('dialog', { name: g.grupo.titulo }).getByRole('button', { name: 'Casa Palo Alto' }).click()
    await page.locator('#anotar-foto').setInputFiles({ name: 'recibo.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await recibo.save()) })
    await expect(p.getByRole('button', { name: an.verFoto })).toBeVisible()
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Comprobante PDF de prueba') })).toBeVisible()
    if (esCelular(page)) await page.getByRole('tab', { name: g.pestanas.rendicion }).click()
    else {
      await panel(page, 'Comprobante PDF de prueba').getByRole('button', { name: es.cerrar }).click()
      await page.getByRole('button', { name: g.rendicion.prepararRendicion }).click()
    }
    const lista = esCelular(page) ? page.getByRole('main') : page.getByRole('complementary', { name: g.pestanas.rendicion })
    await lista.getByRole('button', { name: g.grupo.titulo, exact: true }).click()
    await page.getByRole('radio', { name: 'Casa Palo Alto' }).click()
    await expect(lista.getByRole('checkbox', { name: /Café con Laura Chen/ })).toHaveCount(0)
    const fila = lista.getByRole('checkbox', { name: /Comprobante PDF de prueba/ })
    if (await fila.getAttribute('aria-checked') !== 'true') await fila.click()
    await expect(lista.getByText('US$ 24,00', { exact: true }).first()).toBeVisible()
    const descarga = page.waitForEvent('download')
    await lista.getByRole('button', { name: g.rendicion.descargar }).click()
    const archivo = await (await descarga).path()
    const pdf = await PDFDocument.load(await readFile(archivo ?? ''))
    expect(pdf.getPageCount()).toBe(3)
  })

  test('grupo: la lista se filtra por uno, por los que no tienen, y vuelve a todos', async ({ page }) => {
    await abrir(page, GASTOS)
    const filtro = (nombre: string) => page.getByRole('main').getByRole('button', { name: nombre, exact: true })
    await expect(gasto(page, 'Café con Laura Chen')).toBeVisible()
    await filtro(g.grupo.titulo).click()
    await page.getByRole('radio', { name: 'Casa Palo Alto' }).click()
    await expect(gasto(page, 'Café con Laura Chen')).toHaveCount(0)
    await expect(gasto(page, 'Airbnb')).toBeVisible()
    await filtro(g.grupo.es('Casa Palo Alto')).click()
    await page.getByRole('radio', { name: g.grupo.sinGrupo }).click()
    await expect(gasto(page, 'Café con Laura Chen')).toBeVisible()
    await expect(gasto(page, 'Airbnb')).toHaveCount(0)
    await filtro(g.grupo.es(g.grupo.sinGrupo)).click()
    await page.getByRole('radio', { name: g.grupo.todos }).click()
    await expect(gasto(page, 'Airbnb')).toBeVisible()
  })

  test('rendición: lo que pagaste sin tener parte se nombra, y el nombre abre el gasto', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Regalo de prueba')
    await p.getByRole('textbox', { name: an.monto }).fill('20')
    await soloEntre(p, ['Andrés', 'Benjamín'])
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Regalo de prueba') })).toBeVisible()
    if (esCelular(page)) await page.getByRole('tab', { name: g.pestanas.rendicion }).click()
    else {
      // En el computador queda abierto el gasto recién anotado, encima de la columna de la derecha
      await panel(page, 'Regalo de prueba').getByRole('button', { name: es.cerrar }).click()
      await page.getByRole('button', { name: g.rendicion.prepararRendicion }).click()
    }
    const r = g.rendicion.sinParte
    await expect(page.getByText(`${r.antes}Regalo de prueba${r.despues}`, { exact: true })).toBeVisible()
    // No está en la lista: no tienes parte que rendir
    await expect(page.getByRole('checkbox', { name: /Regalo de prueba/ })).toHaveCount(0)
    await page.getByRole('button', { name: g.rendicion.abrirGasto('Regalo de prueba') }).click()
    await expect(panel(page, 'Regalo de prueba').getByRole('heading', { name: 'Regalo de prueba' })).toBeVisible()
  })

  // ---------- En pesos ----------
  // La maqueta trae el dólar de cada día: el martes 12 de enero, $ 950,00

  const pesos = (p: ReturnType<typeof panel>) => p.getByRole('button', { name: an.monedas.pesos, exact: true })
  const enDolares = (p: ReturnType<typeof panel>) => p.locator('#anotar-en-dolares')

  test('anotar en pesos: se pasa a dólares con el dólar del día y el detalle muestra los pesos', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Almuerzo en pesos')
    await pesos(p).click()
    await expect(pesos(p)).toHaveAttribute('aria-pressed', 'true')
    await p.getByRole('textbox', { name: an.montoPesos }).fill('45000')
    await expect(enDolares(p)).toHaveText('US$ 47,37')
    await expect(p.getByRole('button', { name: `${an.dolarDelDia} $ 950,00` })).toBeVisible()
    await soloEntre(p, ['Tú', 'Andrés'])
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Almuerzo en pesos') })).toBeVisible()
    // Los saldos van en dólares: prestaste la mitad (el centavo que sobra queda en ti)
    await expect(gasto(page, 'Almuerzo en pesos')).toHaveAccessibleName(/Pagaste US\$ 47,37 prestaste US\$ 23,68/)
    if (esCelular(page)) await gasto(page, 'Almuerzo en pesos').click()
    await expect(panel(page, 'Almuerzo en pesos').getByText(g.detalle.enPesos('$ 45.000', '$ 950,00', false))).toBeVisible()
  })

  test('el dólar a mano se escribe en su hoja, queda con el gasto y se ve al editarlo', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Almuerzo a mano')
    await pesos(p).click()
    await p.getByRole('textbox', { name: an.montoPesos }).fill('45000')
    await p.getByRole('button', { name: `${an.dolarDelDia} $ 950,00` }).click()
    const hoja = page.getByRole('dialog', { name: an.valorDolar })
    const campo = hoja.getByRole('textbox', { name: an.dolarEnPesos })
    // Parte con el dólar que se usa, marcado: lo que se escribe lo reemplaza
    await expect(campo).toBeFocused()
    await page.keyboard.type('5')
    await hoja.getByRole('button', { name: an.listo }).click()
    await expect(hoja.getByText(an.dolarRaro)).toBeVisible()
    await campo.fill('1000')
    await hoja.getByRole('button', { name: an.listo }).click()
    await expect(hoja).toHaveCount(0)
    await expect(enDolares(p)).toHaveText('US$ 45,00')
    // «Usar el del día» lo devuelve
    await p.getByRole('button', { name: `${an.dolarAMano} $ 1.000,00` }).click()
    await page.getByRole('dialog', { name: an.valorDolar }).getByRole('button', { name: an.usarDelDia }).click()
    await expect(enDolares(p)).toHaveText('US$ 47,37')
    // A mano otra vez, con Enter, y se anota así
    await p.getByRole('button', { name: `${an.dolarDelDia} $ 950,00` }).click()
    await expect(page.getByRole('dialog', { name: an.valorDolar }).getByRole('textbox', { name: an.dolarEnPesos })).toBeFocused()
    await page.keyboard.type('1000')
    await page.keyboard.press('Enter')
    await expect(enDolares(p)).toHaveText('US$ 45,00')
    await soloEntre(p, ['Tú', 'Andrés'])
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Almuerzo a mano') })).toBeVisible()
    if (esCelular(page)) await gasto(page, 'Almuerzo a mano').click()
    const detalle = panel(page, 'Almuerzo a mano')
    await expect(detalle.getByText(g.detalle.enPesos('$ 45.000', '$ 1.000,00', true))).toBeVisible()
    // Al editarlo sigue en pesos, con su dólar a mano; cambiar el título no lo toca
    await detalle.getByRole('button', { name: g.detalle.editar }).click()
    const e = panel(page, an.editar)
    await expect(pesos(e)).toHaveAttribute('aria-pressed', 'true')
    await expect(e.getByRole('textbox', { name: an.montoPesos })).toHaveValue('45.000')
    await expect(e.getByRole('button', { name: `${an.dolarAMano} $ 1.000,00` })).toBeVisible()
    await e.getByRole('textbox', { name: an.queFue }).fill('Almuerzo del martes')
    await e.getByRole('button', { name: an.guardar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.guardaste })).toBeVisible()
    await expect(panel(page, 'Almuerzo del martes').getByText(g.detalle.enPesos('$ 45.000', '$ 1.000,00', true))).toBeVisible()
  })

  test('montos exactos en pesos: cada parte en pesos, y en dólares suman el total', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Cena en pesos')
    await pesos(p).click()
    await p.getByRole('textbox', { name: an.montoPesos }).fill('30000')
    await dividir(page, p, an.divisiones.iguales, an.formas.exactos)
    await soloEntre(p, ['Tú'])
    await p.getByRole('textbox', { name: an.tuParte }).fill('10000')
    await expect(p.getByText(an.faltan('$ 20.000'))).toBeVisible()
    await marcar(p, 'Andrés')
    await p.getByRole('textbox', { name: an.parteDe('Andrés') }).fill('20000')
    await expect(p.getByText(an.suma('$ 30.000'))).toBeVisible()
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Cena en pesos') })).toBeVisible()
    // $ 10.000 y $ 20.000 a $ 950: US$ 10,53 y US$ 21,05, que suman los US$ 31,58 del total
    await expect(gasto(page, 'Cena en pesos')).toHaveAccessibleName(/Pagaste US\$ 31,58 prestaste US\$ 21,05/)
  })

  test('más de US$ 1.000 en dólares: «Es en pesos» lo pasa a pesos y muestra cuánto es en dólares', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Cabaña en pesos')
    await p.getByRole('textbox', { name: an.monto }).fill('3482615')
    await p.getByRole('button', { name: an.anotar }).click()
    const pregunta = page.getByRole('alertdialog', { name: an.enPesos })
    await pregunta.getByRole('button', { name: an.esEnPesos }).click()
    await expect(pregunta).toHaveCount(0)
    // El mismo número, ahora en pesos; el foco queda en «Pesos»
    await expect(pesos(p)).toHaveAttribute('aria-pressed', 'true')
    await expect(pesos(p)).toBeFocused()
    await expect(p.getByRole('textbox', { name: an.montoPesos })).toHaveValue('3.482.615')
    await expect(enDolares(p)).toHaveText('US$ 3.665,91')
    // En pesos ya no pregunta
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Cabaña en pesos') })).toBeVisible()
  })

  test('sin el dólar del día, pide escribirlo antes de anotar', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await p.getByRole('textbox', { name: an.queFue }).fill('Pasaje en pesos')
    await pesos(p).click()
    await p.getByRole('textbox', { name: an.montoPesos }).fill('80000')
    // Un día que la serie no tiene
    await p.getByLabel(an.fecha).fill('2026-06-01')
    const escribir = p.getByRole('button', { name: `${an.sinDolar} ${an.escribirlo}` })
    await expect(escribir).toBeVisible()
    await expect(enDolares(p)).toHaveCount(0)
    await soloEntre(p, ['Tú'])
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(p.getByText(an.faltaDolar)).toBeVisible()
    await expect(escribir).toBeFocused()
    await escribir.click()
    await page.keyboard.type('1000')
    await page.getByRole('dialog', { name: an.valorDolar }).getByRole('button', { name: an.listo }).click()
    await expect(p.getByText(an.faltaDolar)).toHaveCount(0)
    await expect(enDolares(p)).toHaveText('US$ 80,00')
    await p.getByRole('button', { name: an.anotar }).click()
    await expect(page.getByRole('status').filter({ hasText: g.lista.anotaste('Pasaje en pesos') })).toBeVisible()
  })

  test('a comienzos de año sirve el dólar de fin del año anterior; más adelante, hay que escribirlo', async ({ page }) => {
    await abrir(page, GASTOS)
    const p = await anotar(page)
    await pesos(p).click()
    await p.getByRole('textbox', { name: an.montoPesos }).fill('94010')
    // El sábado 2 de enero todavía no hay dólar de 2027: sirve el del miércoles 30 de diciembre
    await p.getByLabel(an.fecha).fill('2027-01-02')
    await expect(p.getByRole('button', { name: `${an.dolarDelDia} $ 940,10` })).toBeVisible()
    await expect(enDolares(p)).toHaveText('US$ 100,00')
    // En junio de 2028 no está la serie de ese año: el último dólar de 2027 no sirve
    await p.getByLabel(an.fecha).fill('2028-06-01')
    await expect(p.getByRole('button', { name: `${an.sinDolar} ${an.escribirlo}` })).toBeVisible()
    await expect(enDolares(p)).toHaveCount(0)
  })
})
