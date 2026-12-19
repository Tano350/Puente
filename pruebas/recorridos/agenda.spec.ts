import { expect, test, type Page } from '@playwright/test'
import { abrir, arrastrar, centroDe, es, esCelular } from './ayuda.ts'

const a = es.agenda
const ev = a.evento

const AGENDA = '/agenda?maqueta=lista&hoy=2027-01-12'

// El botón de un evento en cualquiera de las vistas ("Plug and Play" en el día, "10:30, Plug and Play, Vas" en la semana)
function evento(page: Page, titulo: string) {
  return page.getByRole('button', { name: new RegExp(`(^|, |\\d\\d:\\d\\d )${titulo}(,| |$)`) }).first()
}

// El detalle del evento abierto: pantalla entera en el celular, columna del lado en el computador
function detalle(page: Page) {
  return esCelular(page) ? page.getByRole('main') : page.getByRole('complementary')
}

test.describe('Agenda', () => {
  test('vistas: día, semana y mes, y filtrar a los que voy', async ({ page }) => {
    await abrir(page, AGENDA)
    await expect(page.getByRole('heading', { name: a.titulo, level: 1 })).toBeVisible()
    const vistas = page.getByRole('tablist', { name: a.vista.vistas })
    for (const nombre of [a.vista.nombres.personas, a.vista.nombres.mes, a.vista.nombres.semana, a.vista.nombres.dia]) {
      await vistas.getByRole('tab', { name: nombre }).click()
      await expect(vistas.getByRole('tab', { name: nombre })).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('tabpanel', { name: nombre })).toBeVisible()
    }
    // El día de hoy: una reunión cerrada a la que Josefa no va
    await expect(evento(page, 'Reunión con Sequoia')).toBeVisible()
    const filtro = page.getByRole('group', { name: a.vista.queVer })
    await filtro.getByRole('button', { name: a.vista.aLosQueVoy }).click()
    await expect(evento(page, 'Reunión con Sequoia')).toHaveCount(0)
    await expect(evento(page, 'Plug and Play')).toBeVisible()
    await filtro.getByRole('button', { name: a.vista.todo }).click()
    await expect(evento(page, 'Reunión con Sequoia')).toBeVisible()
    // En la semana, ir a la siguiente
    if (!esCelular(page)) {
      await vistas.getByRole('tab', { name: a.vista.nombres.semana }).click()
      await page.getByRole('button', { name: a.vista.siguiente.semana }).click()
      await expect(page.getByText('Semana del 18 al 24 de enero')).toBeVisible()
      await expect(evento(page, 'Visita a Tesla')).toHaveCount(0)
    }
  })

  test('las pestañas se recorren con las flechas, también Personas', async ({ page }) => {
    await abrir(page, AGENDA)
    const vistas = page.getByRole('tablist', { name: a.vista.vistas })
    await vistas.getByRole('tab', { name: a.vista.nombres.mes }).click()
    await page.keyboard.press('ArrowRight')
    await expect(vistas.getByRole('tab', { name: a.vista.nombres.personas })).toHaveAttribute('aria-selected', 'true')
    await expect(vistas.getByRole('tab', { name: a.vista.nombres.personas })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(vistas.getByRole('tab', { name: a.vista.nombres.dia })).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('End')
    await expect(vistas.getByRole('tab', { name: a.vista.nombres.personas })).toHaveAttribute('aria-selected', 'true')
  })

  test('Personas: lo de cada uno en el día y el día de una persona', async ({ page }) => {
    await abrir(page, AGENDA)
    await page.getByRole('tab', { name: a.vista.nombres.personas }).click()
    const p = a.personas
    // "Tú" primero; quien no ha entrado dice «Sin entrar»
    const filas = page.getByRole('tabpanel', { name: a.vista.nombres.personas }).getByRole('listitem')
    await expect(filas.first().getByRole('button')).toHaveAccessibleName(new RegExp(`^${p.tu}, `))
    await expect(page.getByRole('button', { name: new RegExp(`, ${p.sinEntrar}$`) })).toHaveCount(2)
    // Diego: 5 eventos de Puente a los que va (uno pasa de las 20) y 2 ocupados
    await expect(page.getByRole('button', { name: `Diego, ${p.resumen(5, 2)}` })).toBeVisible()
    await expect(page.getByText(p.evento, { exact: true })).toBeVisible()

    // Vicente no ha tocado «Entendido»: lo suyo sale «Ocupado»
    await page.getByRole('button', { name: /^Vicente, / }).click()
    const suDia = esCelular(page) ? page.getByRole('region', { name: 'Vicente Morales' }) : page.getByRole('complementary', { name: p.agendaDe('Vicente Morales') })
    await expect(suDia.getByRole('heading', { name: 'Vicente Morales' })).toBeVisible()
    await expect(suDia.getByText(p.ocupado, { exact: true })).toBeVisible()
    await expect(suDia.getByText('Llamada con mi mamá')).toHaveCount(0)
    // Un evento al que va, con tu estado
    await expect(suDia.getByText('Charla en Stripe')).toBeVisible()
    // Lo de los demás no tiene candado
    await expect(suDia.getByRole('switch', { name: a.privado.privado })).toHaveCount(0)

    if (esCelular(page)) {
      // «< Todos» vuelve a la rejilla
      await page.getByRole('button', { name: p.todos }).click()
      await expect(page.getByRole('button', { name: /^Diego, / })).toBeVisible()
      await page.getByRole('button', { name: /^Diego, / }).click()
    } else {
      // En el computador la fila elegida se marca
      await expect(page.getByRole('button', { name: /^Vicente, / })).toHaveAttribute('aria-pressed', 'true')
      await page.getByRole('button', { name: /^Diego, / }).click()
    }
    // Diego ya tocó «Entendido»: se ve el título de lo suyo, salvo lo privado
    await expect(page.getByText('Llamada con mi socio')).toBeVisible()
    await expect(page.getByText('Revisar contrato')).toHaveCount(0)

    // Al día siguiente, de a un día
    if (!esCelular(page)) {
      await page.getByRole('button', { name: a.vista.siguiente.personas }).click()
      await expect(page.getByText('Miércoles 13 de enero')).toBeVisible()
      await expect(page.getByText('Llamada con Bodega Viva')).toBeVisible()
    }
  })

  test('el candado «Privado» en lo tuyo, en el Día', async ({ page }) => {
    await abrir(page, AGENDA)
    await page.getByRole('tab', { name: a.vista.nombres.dia }).click()
    // Lo de tu Google Calendar: «Llamar al banco» se ve; «Llamada con mi familia» es privado y se ve «Ocupado»
    await expect(page.getByText('Llamar al banco')).toBeVisible()
    const candados = page.getByRole('switch', { name: a.privado.privado })
    await expect(candados).toHaveCount(2)
    await expect(candados.nth(0)).toHaveAttribute('aria-checked', 'false')
    await expect(candados.nth(1)).toHaveAttribute('aria-checked', 'true')
    // Lo de Google no se abre: no hay hoja
    await expect(page.getByRole('button', { name: /^Llamar al banco, ocupado/ })).toHaveCount(0)

    await candados.nth(0).click()
    await expect(page.getByRole('status').filter({ hasText: a.privado.grupoSoloVe })).toBeVisible()
    await expect(candados.nth(0)).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByText('Llamar al banco')).toHaveCount(0)

    await candados.nth(1).click()
    await expect(page.getByRole('status').filter({ hasText: a.privado.grupoVe })).toBeVisible()
    await expect(page.getByText('Llamada con mi familia')).toBeVisible()
  })

  test('la hoja del rato: «Privado» y borrar con deshacer', async ({ page }) => {
    await abrir(page, AGENDA)
    await page.getByRole('tab', { name: a.vista.nombres.dia }).click()
    await page.getByRole('button', { name: /^Viernes 15 de enero/ }).click()
    const rato = page.getByRole('button', { name: /^Clase online, ocupado/ })
    await rato.click()
    const hoja = page.getByRole('dialog', { name: 'Clase online' })
    const interruptor = hoja.getByRole('switch', { name: a.privado.privado })
    // Es privado: el grupo solo ve «Ocupado»
    await expect(interruptor).toHaveAttribute('aria-checked', 'true')
    await expect(hoja.getByText(a.privado.grupoSoloVe)).toBeVisible()
    await interruptor.click()
    await expect(interruptor).toHaveAttribute('aria-checked', 'false')
    await expect(hoja.getByText(a.privado.grupoVeTitulo('Clase online'))).toBeVisible()

    // Borrar y deshacer: vuelve como estaba, sin privado
    await hoja.getByRole('button', { name: a.rato.borrar }).click()
    const aviso = page.getByRole('status').filter({ hasText: a.rato.borraste('Clase online') })
    await expect(aviso).toBeVisible()
    await expect(rato).toHaveCount(0)
    await aviso.getByRole('button', { name: es.deshacer }).click()
    await expect(rato).toBeVisible()
    await rato.click()
    await expect(page.getByRole('dialog', { name: 'Clase online' }).getByRole('switch', { name: a.privado.privado })).toHaveAttribute('aria-checked', 'false')
  })

  test('la agenda no se limita a enero y febrero', async ({ page }) => {
    await abrir(page, AGENDA)
    const vistas = page.getByRole('tablist', { name: a.vista.vistas })
    await vistas.getByRole('tab', { name: a.vista.nombres.mes }).click()
    // Antes del viaje: diciembre se abre y sus días se pueden tocar
    await page.getByRole('button', { name: a.vista.anterior.mes }).click()
    await expect(page.getByText('Diciembre de 2026')).toBeVisible()
    await expect(page.getByRole('button', { name: /15 de diciembre/ })).toBeEnabled()
    // Después del viaje: marzo y abril también
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: a.vista.siguiente.mes }).click()
    await expect(page.getByText('Abril de 2027')).toBeVisible()
    await expect(page.getByRole('button', { name: /20 de abril/ })).toBeEnabled()
  })

  test('crear un evento antes del viaje', async ({ page }) => {
    await abrir(page, AGENDA)
    await page.getByRole('button', { name: /^Nuevo/ }).first().click()
    const panel = detalle(page)
    await panel.getByLabel(a.crear.nombreEvento).fill('Reunión de preparación')
    await panel.getByLabel(a.crear.dia, { exact: true }).fill('2026-12-15')
    await panel.getByLabel(a.crear.empieza).fill('18:00')
    await panel.getByLabel(a.crear.termina).fill('19:00')
    await panel.getByRole('button', { name: a.crear.crearEvento }).click()
    await expect(page.getByRole('status').filter({ hasText: a.vista.creaste('Reunión de preparación') })).toBeVisible()
    await expect(detalle(page).getByRole('heading', { name: 'Reunión de preparación' })).toBeVisible()
  })

  test('el boleto de un evento al que voy', async ({ page }) => {
    await abrir(page, AGENDA)
    await evento(page, 'Plug and Play').click()
    const d = detalle(page)
    await expect(d.getByRole('heading', { name: 'Plug and Play' })).toBeVisible()
    await expect(d.getByText(ev.tuCupo)).toBeVisible()
    await expect(d.getByText(ev.cupos(3, 8))).toBeVisible()
    await expect(d.getByText(ev.tienesCupo)).toBeVisible()
    await expect(d.getByRole('link', { name: ev.comoLlegar })).toBeVisible()
    await expect(d.getByRole('button', { name: ev.soltarCupo })).toBeVisible()
  })

  test('el boleto se agarra y vuelve a su lugar al soltarlo', async ({ page }) => {
    await abrir(page, AGENDA)
    await evento(page, 'Plug and Play').click()
    const d = detalle(page)
    const boleto = d.locator('[data-carta]').filter({ hasText: 'Plug and Play' })
    await expect(boleto).toBeVisible()
    const antes = await boleto.boundingBox()
    const c = await centroDe(boleto)
    await arrastrar(page, c, { x: c.x - 60, y: c.y + 50 }, { mantener: 420 })
    await expect.poll(async () => Math.round((await boleto.boundingBox())?.x ?? -1)).toBe(Math.round(antes?.x ?? -2))
    await expect.poll(async () => Math.round((await boleto.boundingBox())?.y ?? -1)).toBe(Math.round(antes?.y ?? -2))
    // Sigue entero: el estado del talón no cambió
    await expect(d.getByText(ev.tuCupo)).toBeVisible()
  })

  test('tomar un cupo y deshacer', async ({ page }) => {
    await abrir(page, AGENDA)
    await evento(page, 'Charla en Stripe').click()
    const d = detalle(page)
    await expect(d.getByRole('heading', { name: 'Charla en Stripe' })).toBeVisible()
    await d.getByRole('button', { name: ev.tomarCupo }).click()
    const aviso = page.getByRole('status').filter({ hasText: ev.tomaste })
    await expect(aviso).toBeVisible()
    await expect(d.getByText(ev.tienesCupo)).toBeVisible()
    await aviso.getByRole('button', { name: es.deshacer }).click()
    await expect(d.getByRole('button', { name: ev.tomarCupo })).toBeVisible()
    await expect(d.getByText(ev.tienesCupo)).toHaveCount(0)
  })

  test('anotarse en la lista de espera de un evento lleno', async ({ page }) => {
    await abrir(page, AGENDA)
    // Visita a Google es el 13 de enero y está llena, con dos en espera
    await page.getByRole('tab', { name: a.vista.nombres.semana }).click()
    await evento(page, 'Visita a Google').click()
    const d = detalle(page)
    await expect(d.getByRole('button', { name: ev.anotarme })).toBeVisible()
    await d.getByRole('button', { name: ev.anotarme }).click()
    await expect(page.getByRole('status').filter({ hasText: ev.quedaste(3) })).toBeVisible()
    await expect(d.getByText(ev.enLaListaDeEspera, { exact: true })).toBeVisible()
  })

  test('al crear sin lo necesario, cada error sale bajo su línea', async ({ page }) => {
    await abrir(page, AGENDA)
    await page.getByRole('button', { name: /^Nuevo/ }).first().click()
    const panel = detalle(page)
    await panel.getByRole('button', { name: a.crear.crearEvento }).click()
    const nombre = panel.getByText(a.crear.faltaNombre)
    const hora = panel.getByText(a.crear.faltaInicio)
    await expect(nombre).toBeVisible()
    await expect(hora).toBeVisible()
    // El del nombre queda arriba de la hora, los dos dentro del boleto
    const [y1, y2] = [(await nombre.boundingBox())?.y ?? 0, (await hora.boundingBox())?.y ?? 0]
    expect(y1).toBeLessThan(y2)
    await expect(panel.getByLabel(a.crear.nombreEvento)).toHaveAttribute('aria-invalid', 'true')
  })

  test('crear un evento, editarlo, cancelarlo y deshacer', async ({ page }) => {
    await abrir(page, AGENDA)
    await page.getByRole('button', { name: /^Nuevo/ }).first().click()
    const panel = detalle(page)
    await panel.getByLabel(a.crear.tipo).selectOption('visita')
    await panel.getByLabel(a.crear.nombreEvento).fill('Visita de prueba')
    await panel.getByLabel(a.crear.dia, { exact: true }).fill('2027-01-13')
    await panel.getByLabel(a.crear.empieza).fill('15:00')
    await panel.getByLabel(a.crear.termina).fill('16:00')
    await panel.getByRole('button', { name: a.crear.agregaLugar }).click()
    await page.getByRole('dialog', { name: a.crear.lugar }).getByLabel(a.crear.nombreLugar).fill('Oficina de prueba')
    await page.getByRole('dialog', { name: a.crear.lugar }).getByRole('button', { name: a.crear.listo }).click()
    // Con la máquina cargada, la hoja del lugar tarda en cerrarse y devuelve el foco: se espera antes de seguir
    await expect(page.getByRole('dialog', { name: a.crear.lugar })).toBeHidden()
    const conCupo = panel.getByRole('radio', { name: a.crear.modos.con_cupo })
    await expect(async () => {
      await conCupo.check({ force: true })
      await expect(conCupo).toBeChecked({ timeout: 1000 })
    }).toPass()
    await panel.getByRole('button', { name: a.crear.crearEvento }).click()

    // Queda abierto el evento nuevo, con el aviso
    await expect(page.getByRole('status').filter({ hasText: a.vista.creaste('Visita de prueba') })).toBeVisible()
    await expect(detalle(page).getByRole('heading', { name: 'Visita de prueba' })).toBeVisible()
    await expect(detalle(page).getByText(ev.organizasTu)).toBeVisible()

    // Editarlo
    await detalle(page).getByRole('button', { name: a.editar.editar }).click()
    await detalle(page).getByLabel(a.crear.nombreEvento).fill('Visita cambiada')
    await detalle(page).getByRole('button', { name: a.editar.guardar }).click()
    await expect(page.getByRole('status').filter({ hasText: a.editar.guardaste })).toBeVisible()
    await expect(detalle(page).getByRole('heading', { name: 'Visita cambiada' })).toBeVisible()

    // Cancelarlo y deshacer
    await detalle(page).getByRole('button', { name: a.editar.editar }).click()
    await detalle(page).getByRole('button', { name: a.editar.cancelarEvento }).click()
    const pregunta = page.getByRole('alertdialog')
    await expect(pregunta).toContainText(a.editar.cancelarPregunta('Visita cambiada'))
    await pregunta.getByRole('button', { name: a.editar.cancelarEvento }).click()
    const aviso = page.getByRole('status').filter({ hasText: a.editar.cancelaste('Visita cambiada') })
    await expect(aviso).toBeVisible()
    await aviso.getByRole('button', { name: es.deshacer }).click()
    await expect(detalle(page).getByRole('heading', { name: 'Visita cambiada' })).toBeVisible()
  })
})

