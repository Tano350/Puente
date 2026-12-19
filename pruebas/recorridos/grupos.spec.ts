import { expect, test, type Page } from '@playwright/test'
import { en } from '../../src/textos.en.ts'
import { abrir, es, esCelular } from './ayuda.ts'

const g = es.grupos
const tt = es.tareas

// Miércoles 12 de enero de 2027: Josefa administra Puente y está en Casa Palo Alto, IA, Impacto y Los Ángeles; no está en
// Fintech ni en Hardware
const GRUPOS = '/grupo/grupos?maqueta=lista&hoy=2027-01-12'
const CASA = '/grupo/grupos/casa?maqueta=lista&hoy=2027-01-12'
const HARDWARE = '/grupo/grupos/hardware?maqueta=lista&hoy=2027-01-12'
const HARDWARE_MIEMBRO = '/grupo/grupos/hardware?maqueta=miembro&hoy=2027-01-12'
const TAREAS = '/tareas?maqueta=lista&hoy=2027-01-12'

// El aviso de abajo, por su texto
const aviso = (page: Page, texto: string) => page.getByRole('status').filter({ hasText: texto })
// El botón que abre un grupo en la lista (su nombre empieza por el del grupo)
const abre = (page: Page, grupo: string) => page.getByRole('button', { name: new RegExp(`^${grupo}\\b`) })
// El grupo abierto: pantalla entera en el celular, tarjeta a la derecha en el computador
const abierto = (page: Page, grupo: string) => (esCelular(page) ? page.getByRole('main') : page.getByRole('region', { name: grupo }))
// El rótulo de una sección del grupo abierto con su número: «Quiénes están 4»
const rotulo = (page: Page, grupo: string, titulo: string) => abierto(page, grupo).getByRole('heading', { name: titulo, exact: true }).locator('..')
// La hoja (celular) o el menú (computador) para sumar a alguien
const hojaSumar = (page: Page, grupo: string) => page.getByRole('dialog', { name: g.sumar.titulo(grupo) })
// A otra sección con la barra de secciones
const irA = (page: Page, seccion: string, navegacion: string = es.navegacion) => page.getByRole('navigation', { name: navegacion }).getByRole('link', { name: seccion }).click()
// La tarea abierta: pantalla entera en el celular, tarjeta a la derecha en el computador
const tareaAbierta = (page: Page, titulo: string) => (esCelular(page) ? page.getByRole('main') : page.getByRole('region', { name: titulo }))
// La fila de una tarea en la lista de Tareas (el <li> que la contiene)
const fila = (page: Page, titulo: string) => page.getByRole('listitem').filter({ has: page.getByText(titulo, { exact: true }) })
// Las fichas de la lista de Tareas
const fichas = (page: Page) => page.getByRole('group', { name: tt.lista.queVer })
const nuevaTarea = (page: Page) => page.getByRole('button', { name: tt.lista.nuevaTarea, exact: true }).first()
// Las filas «Grupo» y «Para quién» de una tarea nueva (su nombre es el rótulo y su valor)
const filaGrupo = (page: Page) => page.getByRole('button', { name: new RegExp(`^${tt.nueva.grupo}\\b`) })
const filaPara = (page: Page) => page.getByRole('button', { name: new RegExp(`^${tt.nueva.paraQuien}\\b`) })

test.describe('Grupos: direcciones viejas', () => {
  test('/grupo/intereses y /grupo/intereses/casa llevan a /grupo/grupos', async ({ page }) => {
    await abrir(page, '/grupo/intereses?maqueta=lista&hoy=2027-01-12')
    await expect(page).toHaveURL(/\/grupo\/grupos\?maqueta=lista&hoy=2027-01-12$/)
    await expect(abre(page, 'Fintech')).toBeVisible()
    // Con el id, la misma búsqueda y el grupo abierto
    await abrir(page, '/grupo/intereses/casa?maqueta=lista&hoy=2027-01-12')
    await expect(page).toHaveURL(/\/grupo\/grupos\/casa\?maqueta=lista&hoy=2027-01-12$/)
    await expect(abierto(page, 'Casa Palo Alto').getByRole('heading', { name: 'Casa Palo Alto', exact: true })).toBeVisible()
  })
})

test.describe('Grupos: lista', () => {
  test('«Me sumo» en Fintech te suma al tiro y «Deshacer» lo deja como estaba', async ({ page }) => {
    await abrir(page, GRUPOS)
    const tarjeta = page.getByRole('listitem').filter({ has: abre(page, 'Fintech') })
    await expect(tarjeta.getByRole('button', { name: g.comun.meInteresa })).toBeVisible()
    await tarjeta.getByRole('button', { name: g.comun.meInteresa }).click()
    await expect(aviso(page, g.grupo.teSumaste('Fintech'))).toBeVisible()
    await expect(tarjeta.getByRole('button', { name: g.comun.meInteresa })).toHaveCount(0)
    await expect(tarjeta.getByText(/(^|, )Tú(,| y |$)/)).toBeVisible()
    await aviso(page, g.grupo.teSumaste('Fintech')).getByRole('button', { name: es.deshacer }).click()
    await expect(tarjeta.getByRole('button', { name: g.comun.meInteresa })).toBeVisible()
    await expect(tarjeta.getByText(/(^|, )Tú(,| y |$)/)).toHaveCount(0)
  })

  test('crear un grupo abre el grupo nuevo con «Creaste…»', async ({ page }) => {
    await abrir(page, GRUPOS)
    await page.getByRole('button', { name: /^Nuevo/ }).first().click()
    await page.getByRole('textbox', { name: g.editar.nombre }).fill('Taller de pitch')
    await page.getByRole('button', { name: g.editar.crear, exact: true }).click()
    await expect(aviso(page, g.grupo.creaste('Taller de pitch'))).toBeVisible()
    const nuevo = abierto(page, 'Taller de pitch')
    await expect(nuevo.getByRole('heading', { name: 'Taller de pitch', exact: true })).toBeVisible()
    // Queda con quien lo creó adentro
    await expect(rotulo(page, 'Taller de pitch', g.tema.aQuienes)).toContainText('1')
    await expect(nuevo.getByRole('button', { name: g.comun.yaNoMeInteresa })).toBeVisible()
  })
})

test.describe('Grupos: un grupo abierto', () => {
  test('«Sumar a alguien»: elegir a dos, el botón cuenta, y «Deshacer» los saca', async ({ page }) => {
    await abrir(page, CASA)
    const d = abierto(page, 'Casa Palo Alto')
    await expect(rotulo(page, 'Casa Palo Alto', g.tema.aQuienes)).toContainText('4')
    await d.getByRole('button', { name: g.sumar.fila }).click()
    const hoja = hojaSumar(page, 'Casa Palo Alto')
    await expect(hoja).toBeVisible()
    // Sin nadie elegido el botón dice «Sumar»; con uno, su primer nombre; con dos, cuántos
    await expect(hoja.getByRole('button', { name: g.sumar.boton, exact: true })).toBeVisible()
    await hoja.getByRole('checkbox', { name: /^Andrés/ }).check({ force: true })
    await expect(hoja.getByRole('button', { name: g.sumar.botonUno('Andrés'), exact: true })).toBeVisible()
    await hoja.getByRole('checkbox', { name: /^Benjamín/ }).check({ force: true })
    await expect(hoja.getByRole('button', { name: g.sumar.botonVarios(2), exact: true })).toBeVisible()
    await hoja.getByRole('button', { name: g.sumar.botonVarios(2), exact: true }).click()
    await expect(aviso(page, g.sumar.sumaste('Andrés y Benjamín'))).toBeVisible()
    await expect(rotulo(page, 'Casa Palo Alto', g.tema.aQuienes)).toContainText('6')
    await expect(d.getByRole('button', { name: /^Andrés Cifuentes/ })).toBeVisible()
    await aviso(page, g.sumar.sumaste('Andrés y Benjamín')).getByRole('button', { name: es.deshacer }).click()
    await expect(rotulo(page, 'Casa Palo Alto', g.tema.aQuienes)).toContainText('4')
    await expect(d.getByRole('button', { name: /^Andrés Cifuentes/ })).toHaveCount(0)
  })

  test('quien administra sin estar: «Sumar a alguien» no la ofrece a ella y abajo está «Me sumo»', async ({ page }) => {
    await abrir(page, HARDWARE)
    const d = abierto(page, 'Hardware')
    await expect(rotulo(page, 'Hardware', g.tema.aQuienes)).toContainText('3')
    await expect(d.getByRole('button', { name: g.comun.meInteresa })).toBeVisible()
    await expect(d.getByRole('button', { name: g.comun.yaNoMeInteresa })).toHaveCount(0)
    await d.getByRole('button', { name: g.sumar.fila }).click()
    const hoja = hojaSumar(page, 'Hardware')
    await expect(hoja.getByRole('checkbox', { name: /^Benjamín/ })).toBeVisible()
    await expect(hoja.getByRole('checkbox', { name: /^Josefa/ })).toHaveCount(0)
  })

  test('sin administrar y sin estar, «Sumar a alguien» no aparece', async ({ page }) => {
    await abrir(page, HARDWARE_MIEMBRO)
    const d = abierto(page, 'Hardware')
    await expect(d.getByRole('button', { name: g.comun.meInteresa })).toBeVisible()
    await expect(d.getByRole('button', { name: g.sumar.fila })).toHaveCount(0)
  })

  test('«Tareas pendientes» de Casa Palo Alto muestra 3 y una se marca ahí mismo', async ({ page }) => {
    await abrir(page, CASA)
    const d = abierto(page, 'Casa Palo Alto')
    await expect(rotulo(page, 'Casa Palo Alto', g.tema.tareas)).toContainText('3')
    for (const titulo of ['Cotizar el Airbnb de Palo Alto', 'Comprar cosas de aseo', 'Transferir la garantía']) await expect(d.getByRole('button', { name: new RegExp(titulo) })).toBeVisible()
    await expect(d.getByRole('button', { name: /Reservar el auto/ })).toHaveCount(0)
    // Marcar «Comprar cosas de aseo»: se tacha, avisa y se deshace
    const casilla = d.getByRole('checkbox', { name: 'Comprar cosas de aseo', exact: true })
    await casilla.click()
    await expect(casilla).toBeChecked()
    await expect(aviso(page, tt.lista.marcaste('Comprar cosas de aseo'))).toBeVisible()
    await aviso(page, tt.lista.marcaste('Comprar cosas de aseo')).getByRole('button', { name: es.deshacer }).click()
    await expect(casilla).not.toBeChecked()
    await expect(rotulo(page, 'Casa Palo Alto', g.tema.tareas)).toContainText('3')
  })

  test('tocar una tarea del grupo abre /tareas/<id>', async ({ page }) => {
    await abrir(page, CASA)
    await abierto(page, 'Casa Palo Alto').getByRole('button', { name: /Cotizar el Airbnb de Palo Alto/ }).click()
    await expect(page).toHaveURL(/\/tareas\/airbnb\b/)
    await expect(page.getByRole('heading', { name: 'Cotizar el Airbnb de Palo Alto', exact: true })).toBeVisible()
  })

  test('«Salir del grupo» avisa y abajo pasa a «Me sumo»', async ({ page }) => {
    await abrir(page, CASA)
    const d = abierto(page, 'Casa Palo Alto')
    await d.getByRole('button', { name: g.comun.yaNoMeInteresa }).click()
    await expect(aviso(page, g.tema.saliste('Casa Palo Alto'))).toBeVisible()
    await expect(d.getByRole('button', { name: g.comun.meInteresa })).toBeVisible()
    await expect(d.getByRole('button', { name: g.comun.yaNoMeInteresa })).toHaveCount(0)
    await expect(rotulo(page, 'Casa Palo Alto', g.tema.aQuienes)).toContainText('3')
  })
})

test.describe('Grupos: en Tareas', () => {
  test('las fichas van Todas, Mías y un grupo por cada uno con tareas, los tuyos primero', async ({ page }) => {
    await abrir(page, TAREAS)
    const botones = fichas(page).getByRole('button')
    await expect(botones).toHaveText([tt.lista.todas, tt.lista.mias, 'Casa Palo Alto', 'Los Ángeles', tt.lista.porGrupo])
    // Una sola elegida
    await expect(botones.nth(0)).toHaveAttribute('aria-pressed', 'true')
    await botones.nth(2).click()
    await expect(botones.nth(2)).toHaveAttribute('aria-pressed', 'true')
    await expect(fichas(page).getByRole('button', { pressed: true })).toHaveCount(1)
  })

  test('«Por grupo» muestra también grupos vacíos y conserva el filtro al recargar', async ({ page }) => {
    await abrir(page, TAREAS)
    await fichas(page).getByRole('button', { name: tt.lista.porGrupo, exact: true }).click()
    const resumen = page.getByRole('region', { name: tt.lista.porGrupo, exact: true })
    await expect(resumen.getByRole('link', { name: tt.lista.gestionarGrupos })).toBeVisible()
    const hardware = resumen.getByRole('button', { name: /Hardware/ })
    await expect(hardware).toContainText(tt.lista.cuentaGrupo(0, 0))
    await hardware.click()
    await expect(page).toHaveURL(/ver=grupo&grupo=hardware$/)
    await expect(page.getByText(tt.lista.sinGrupo('Hardware'), { exact: true })).toBeVisible()
    await page.reload()
    await expect(fichas(page).getByRole('button', { name: 'Hardware', pressed: true })).toBeVisible()
    await nuevaTarea(page).click()
    await expect(filaGrupo(page)).toContainText('Hardware')
    await expect(page.getByRole('switch', { name: tt.nueva.personal })).toHaveCount(0)
  })

  test('la ficha «Casa Palo Alto» muestra solo sus 3 tareas, sin el nombre del grupo en la línea', async ({ page }) => {
    await abrir(page, TAREAS)
    await fichas(page).getByRole('button', { name: 'Casa Palo Alto', exact: true }).click()
    for (const titulo of ['Cotizar el Airbnb de Palo Alto', 'Comprar cosas de aseo', 'Transferir la garantía']) await expect(fila(page, titulo)).toBeVisible()
    for (const titulo of ['Reservar el auto', 'Entradas para Universal', 'Mandar la carta a la Escuela']) await expect(fila(page, titulo)).toHaveCount(0)
    await expect(fila(page, 'Comprar cosas de aseo')).toContainText('Tú o Martina')
    await expect(fila(page, 'Comprar cosas de aseo')).not.toContainText('Casa Palo Alto')
  })

  test('en Todas la línea dice el grupo y quién; una sin asignar tiene «Me la tomo» y no «Sin asignar»', async ({ page }) => {
    await abrir(page, TAREAS)
    const aseo = fila(page, 'Comprar cosas de aseo')
    await expect(aseo).toContainText('Casa Palo Alto')
    await expect(aseo).toContainText('Tú o Martina')
    const universal = fila(page, 'Entradas para Universal')
    await universal.scrollIntoViewIfNeeded()
    await expect(universal).toContainText('Los Ángeles')
    await expect(universal.getByRole('button', { name: tt.lista.meLaTomo, exact: true })).toBeVisible()
    await expect(universal).not.toContainText(tt.comun.sinAsignar)
  })

  test('«Nueva» con la ficha Casa Palo Alto elegida parte con ese grupo y sus integrantes, sin «Personal»', async ({ page }) => {
    await abrir(page, TAREAS)
    await fichas(page).getByRole('button', { name: 'Casa Palo Alto', exact: true }).click()
    await nuevaTarea(page).click()
    await expect(filaGrupo(page)).toContainText('Casa Palo Alto')
    await expect(filaPara(page)).toContainText('Tú, Catalina, Diego y Martina')
    await expect(page.getByRole('switch', { name: tt.nueva.personal })).toHaveCount(0)
  })

  test('«Nueva» sin ficha: elegir Los Ángeles llena «Para quién» y «Sin grupo» lo suelta', async ({ page }) => {
    await abrir(page, TAREAS)
    await nuevaTarea(page).click()
    await expect(filaGrupo(page)).toContainText(es.elegir)
    await expect(filaPara(page)).toContainText(tt.comun.tu)
    await expect(page.getByRole('switch', { name: tt.nueva.personal })).toBeVisible()
    // La lista: «Sin grupo» primero
    await filaGrupo(page).click()
    const lista = page.getByRole('dialog', { name: tt.nueva.grupo })
    await expect(lista.getByRole('radio').first()).toHaveAccessibleName(tt.nueva.sinGrupo)
    await expect(lista.getByRole('radio', { name: tt.nueva.sinGrupo })).toHaveAttribute('aria-checked', 'true')
    await lista.getByRole('radio', { name: 'Los Ángeles' }).click()
    await expect(filaGrupo(page)).toContainText('Los Ángeles')
    for (const nombre of ['Tú', 'Diego', 'Andrés', 'Benjamín', 'Ignacio', 'Joaquín']) await expect(filaPara(page)).toContainText(nombre)
    await expect(page.getByRole('switch', { name: tt.nueva.personal })).toHaveCount(0)
    // «Sin grupo»: vuelve a «Elegir» y a poder ser personal
    await filaGrupo(page).click()
    await page.getByRole('dialog', { name: tt.nueva.grupo }).getByRole('radio', { name: tt.nueva.sinGrupo }).click()
    await expect(filaGrupo(page)).toContainText(es.elegir)
    await expect(page.getByRole('switch', { name: tt.nueva.personal })).toBeVisible()
  })

  test('cambiar de grupo una tarea existente no cambia sus responsables', async ({ page }) => {
    await abrir(page, '/tareas/aseo?maqueta=lista&hoy=2027-01-12')
    await tareaAbierta(page, 'Comprar cosas de aseo').getByRole('button', { name: tt.detalle.editar, exact: true }).click()
    await expect(filaPara(page)).toContainText('Tú y Martina')
    await filaGrupo(page).click()
    await page.getByRole('dialog', { name: tt.nueva.grupo }).getByRole('radio', { name: 'Los Ángeles' }).click()
    await expect(filaGrupo(page)).toContainText('Los Ángeles')
    await expect(filaPara(page)).toContainText('Tú y Martina')
  })

  test('la tarea abierta muestra su grupo y no repite lo que ya dice la pantalla', async ({ page }) => {
    await abrir(page, '/tareas/aseo?maqueta=lista&hoy=2027-01-12')
    const d = tareaAbierta(page, 'Comprar cosas de aseo')
    await expect(d.getByText('Casa Palo Alto', { exact: true })).toBeVisible()
    await expect(d.getByText('Tú o Martina')).toBeVisible()
    for (const texto of ['Basta con que uno la haga', 'Cada uno hace la suya', 'Sin asignar: cualquiera se la toma', 'Personal: solo tú la ves']) await expect(d.getByText(texto)).toHaveCount(0)
  })

  test('una tarea de «cada uno» dice cuántos la hicieron', async ({ page }) => {
    await abrir(page, '/tareas/garantia?maqueta=lista&hoy=2027-01-12')
    const d = tareaAbierta(page, 'Transferir la garantía')
    await expect(d.getByText('Casa Palo Alto', { exact: true })).toBeVisible()
    await expect(d.getByText(tt.comun.yaLaHicieron(1, 4))).toBeVisible()
  })

  test('una tarea atrasada dice solo «Atrasada»', async ({ page }) => {
    await abrir(page, '/tareas/carta?maqueta=lista&hoy=2026-11-10')
    const carta = tareaAbierta(page, 'Mandar la carta a la Escuela')
    await expect(carta.getByText(tt.detalle.atrasada, { exact: true })).toBeVisible()
    await expect(carta.getByText(/venció el/i)).toHaveCount(0)
  })
})

// El idioma se cambia en Tu perfil; para seguir en inglés hay que moverse con la barra de secciones (recargar la página
// reinicia la maqueta y vuelve a español)
test.describe('Grupos en inglés', () => {
  test('lista, grupo abierto y Tareas hablan inglés', async ({ page }) => {
    await abrir(page, GRUPOS)
    // Tu perfil: en el celular con la foto de Grupo; en el computador, por la barra lateral
    if (esCelular(page)) await page.getByRole('main').getByRole('link', { name: es.perfil.titulo }).click()
    else await irA(page, es.secciones.perfil)
    await page.getByRole('button', { name: new RegExp(`^${es.perfil.idioma}`) }).click()
    await page.getByRole(esCelular(page) ? 'radio' : 'menuitemradio', { name: 'English' }).click()
    await expect(page.getByRole('status').filter({ hasText: es.perfil.idiomaCambiado.en })).toBeVisible()

    // Grupo › Groups
    await irA(page, en.secciones.grupo, en.navegacion)
    await page.getByRole('group', { name: en.grupos.grupo.queVer }).getByRole('button', { name: en.grupos.comun.titulo }).click()
    const casa = page.getByRole('button', { name: /^Casa Palo Alto\b/ })
    await expect(page.getByRole('button', { name: en.grupos.comun.meInteresa }).first()).toBeVisible()
    await casa.click()
    const d = abierto(page, 'Casa Palo Alto')
    await expect(d.getByRole('heading', { name: en.grupos.tema.aQuienes })).toBeVisible()
    await expect(d.getByRole('heading', { name: en.grupos.tema.tareas })).toBeVisible()
    await expect(d.getByRole('button', { name: en.grupos.sumar.fila })).toBeVisible()
    await expect(d.getByRole('button', { name: en.grupos.comun.yaNoMeInteresa })).toBeVisible()
    await d.getByRole('button', { name: en.grupos.sumar.fila }).click()
    await expect(page.getByRole('dialog', { name: en.grupos.sumar.titulo('Casa Palo Alto') })).toBeVisible()
    await page.getByRole('dialog', { name: en.grupos.sumar.titulo('Casa Palo Alto') }).getByRole('checkbox', { name: /^Andrés/ }).check({ force: true })
    await page.getByRole('button', { name: en.grupos.sumar.botonUno('Andrés'), exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: en.grupos.sumar.sumaste('Andrés') })).toBeVisible()

    // Tasks: fichas y línea de cada tarea
    await irA(page, en.secciones.tareas, en.navegacion)
    const botones = page.getByRole('group', { name: en.tareas.lista.queVer }).getByRole('button')
    await expect(botones).toHaveText([en.tareas.lista.todas, en.tareas.lista.mias, 'Casa Palo Alto', 'Los Ángeles', en.tareas.lista.porGrupo])
    await botones.nth(2).click()
    await expect(page.getByRole('checkbox', { name: 'Comprar cosas de aseo', exact: true })).toBeVisible()
  })
})
