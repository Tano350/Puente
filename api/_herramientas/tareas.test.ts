// node --test api/_herramientas/tareas.test.ts
// Las herramientas de tareas con una base de mentira: qué le piden a la base y qué le cuentan a la persona.
// «Hoy» es martes 2027-01-12 en California; la semana termina el domingo 2027-01-17.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Tables } from '../../src/datos/base.ts'
import { baseFalsa, contextoFalso, personaDePrueba, type Responder } from '../_puente/falso.ts'
import { mensajeDeError } from '../_puente/herramienta.ts'
import { Problema } from '../_puente/problema.ts'
import { tareas } from './tareas.ts'

const yo = personaDePrueba()
const diego = personaDePrueba({ id: 'p-diego', usuario: 'u-diego', nombre: 'Diego Soto', correo: 'diego@example.com' })
const admin = personaDePrueba({ id: 'p-admin', usuario: 'u-admin', nombre: 'Marta Admin', correo: 'marta@example.com', administra: true })

function tarea(cambios: Partial<Tables<'tareas'>> = {}): Tables<'tareas'> {
  return { id: 't1', titulo: 'Reservar el Airbnb', notas: null, para: null, cada_uno: false, personal: false, creada_por: 'p-yo', creada_en: '2027-01-05T12:00:00Z', borrada_en: null, tema: null, ...cambios }
}

function asignado(tarea: string, persona: string, cambios: Partial<Tables<'asignados'>> = {}): Tables<'asignados'> {
  return { tarea, persona, tomada: false, hecha_en: null, asignado_en: '2027-01-05T12:00:00Z', ...cambios }
}

async function correr(nombre: string, args: Record<string, unknown>, responder: Responder = () => [], opciones: { yo?: typeof yo } = {}) {
  const h = tareas.find((x) => x.nombre === nombre)
  assert.ok(h, `no existe ${nombre}`)
  const { base, llamadas } = baseFalsa(responder)
  const valor = await h.correr(args as never, contextoFalso(base, { yo: opciones.yo ?? yo, personas: [yo, diego, admin] }))
  return { valor: valor as any, llamadas }
}

// Ni correos ni fotos de las personas salen jamás
function sinPrivado(valor: unknown) {
  assert.doesNotMatch(JSON.stringify(valor), /@|correo|foto/i)
}

async function falla(promesa: Promise<unknown>, patron: RegExp) {
  await assert.rejects(promesa, (e) => e instanceof Problema && patron.test(e.message), `tenía que fallar con ${patron}`)
}

// Los grupos vigentes y quiénes están en «Casa Palo Alto» (p-fuera ya no está en Puente)
const GRUPOS = [{ id: 'g1', nombre: 'Casa Palo Alto' }]
const DEL_GRUPO = [{ persona: 'p-diego' }, { persona: 'p-fuera' }, { persona: 'p-yo' }]

// Una base con estas tareas y asignados (y esos grupos); lo que vuelve de una función es la tarea con su id
function conTareas(filas: Tables<'tareas'>[], asignados: Tables<'asignados'>[], deLaFuncion?: Tables<'tareas'>): Responder {
  return (l) => {
    if (l.tipo === 'rpc') return deLaFuncion ?? null
    if (l.nombre === 'tareas') return filas
    if (l.nombre === 'asignados') return asignados
    if (l.nombre === 'temas') return GRUPOS
    if (l.nombre === 'interesados') return DEL_GRUPO
    return []
  }
}

const MUCHAS = [
  tarea({ id: 't1', titulo: 'Reservar el Airbnb', para: '2027-01-10', creada_por: 'p-diego' }),
  tarea({ id: 't2', titulo: 'Pasar la boleta', para: '2027-01-15', cada_uno: true, notas: 'Con el recibo a mano' }),
  tarea({ id: 't3', titulo: 'Comprar café', creada_en: '2027-01-06T12:00:00Z' }),
  tarea({ id: 't4', titulo: 'Imprimir los pases', para: '2027-01-20' }),
  tarea({ id: 't5', titulo: 'Mi lista personal', personal: true }),
]
const ASIGNADOS = [
  asignado('t1', 'p-yo'),
  asignado('t1', 'p-diego', { asignado_en: '2027-01-05T12:05:00Z' }),
  asignado('t2', 'p-yo', { hecha_en: '2027-01-11T18:00:00Z' }),
  asignado('t2', 'p-diego', { asignado_en: '2027-01-05T12:05:00Z' }),
  asignado('t4', 'p-diego', { hecha_en: '2027-01-11T20:00:00Z', tomada: true }),
  asignado('t5', 'p-yo', { hecha_en: '2027-01-08T18:00:00Z' }),
]

test('hay ocho herramientas de tareas, con su tipo', () => {
  assert.deepEqual(
    tareas.map((h) => [h.nombre, h.tipo]),
    [
      ['ver_tareas', 'leer'],
      ['crear_tarea', 'cambiar'],
      ['cambiar_tarea', 'cambiar'],
      ['borrar_tarea', 'borrar'],
      ['devolver_tarea', 'cambiar'],
      ['tomar_tarea', 'cambiar'],
      ['soltar_tarea', 'borrar'],
      ['marcar_tarea', 'cambiar'],
    ],
  )
})

test('ver_tareas: lee tareas sin borrar y asignados como la app, y cuenta cómo va cada una', async () => {
  const { valor, llamadas } = await correr('ver_tareas', {}, conTareas(MUCHAS, ASIGNADOS))
  assert.deepEqual(
    llamadas.map((l) => [l.nombre, l.pasos]),
    [
      ['tareas', [['select', ['*']], ['is', ['borrada_en', null]], ['order', ['para', { nullsFirst: false }]], ['order', ['creada_en']]]],
      ['asignados', [['select', ['*']]]],
      ['temas', [['select', ['id, nombre']], ['is', ['borrado_en', null]]]],
    ],
  )
  // Por hacer, de la que vence antes a la que no tiene fecha (la de Diego ya está hecha)
  assert.deepEqual(
    valor.tareas.map((t: any) => t.id),
    ['t1', 't2', 't3'],
  )
  assert.equal(valor.hoy, 'martes, 12 de enero de 2027')
  assert.deepEqual(valor.tareas[0], {
    id: 't1',
    titulo: 'Reservar el Airbnb',
    grupo: undefined,
    notas: null,
    para: '2027-01-10',
    para_dia: 'domingo, 10 de enero de 2027',
    cuando: 'atrasada',
    modo: 'basta_con_uno',
    personas: [
      { id: 'p-yo', nombre: 'Josefa Pérez', hecha: false },
      { id: 'p-diego', nombre: 'Diego Soto', hecha: false },
    ],
    hecha: false,
    avance: undefined,
    hecha_por: undefined,
    atrasada: true,
    mia: true,
    me_la_tome: false,
    mi_parte_hecha: false,
    creada_por: { id: 'p-diego', nombre: 'Diego Soto' },
    puedes_cambiarla: false,
  })
  const cada = valor.tareas[1]
  assert.equal(cada.modo, 'cada_uno')
  assert.equal(cada.cuando, 'esta_semana')
  assert.equal(cada.avance, '1 de 2')
  assert.equal(cada.mi_parte_hecha, true)
  assert.equal(cada.hecha, false)
  assert.equal(cada.notas, 'Con el recibo a mano')
  const sin = valor.tareas[2]
  assert.equal(sin.modo, 'sin_asignar')
  assert.equal(sin.cuando, 'sin_fecha')
  assert.deepEqual(sin.personas, [])
  assert.equal(sin.mia, false)
  sinPrivado(valor)
})

test('ver_tareas: hechas, todas y solo las mías', async () => {
  const ids = async (args: Record<string, unknown>) => (await correr('ver_tareas', args, conTareas(MUCHAS, ASIGNADOS))).valor.tareas.map((t: any) => t.id)
  // t4 la hizo Diego («basta con uno»); t5 es personal y la marqué yo
  assert.deepEqual(await ids({ estado: 'hechas' }), ['t4', 't5'])
  assert.deepEqual(await ids({ estado: 'todas' }), ['t1', 't2', 't4', 't5', 't3'])
  // En «mías» cuenta mi parte: la de cada uno que ya hice pasa a hechas
  assert.deepEqual(await ids({ solo_mias: true }), ['t1'])
  assert.deepEqual(await ids({ solo_mias: true, estado: 'hechas' }), ['t2', 't5'])
  const { valor } = await correr('ver_tareas', { estado: 'hechas' }, conTareas(MUCHAS, ASIGNADOS))
  assert.deepEqual(valor.tareas[0].hecha_por, { id: 'p-diego', nombre: 'Diego Soto', dia: '2027-01-11' })
  assert.equal(valor.tareas[0].hecha, true)
  assert.equal(valor.tareas[0].me_la_tome, false)
  assert.equal(valor.tareas[0].puedes_cambiarla, true)
})

test('ver_tareas: desde aquí, quien administra solo cambia las que creó (la base no la deja administrar)', async () => {
  const { valor } = await correr('ver_tareas', { estado: 'todas' }, conTareas(MUCHAS, ASIGNADOS), { yo: admin })
  const puede = Object.fromEntries(valor.tareas.map((t: any) => [t.id, t.puedes_cambiarla]))
  assert.deepEqual(puede, { t1: false, t2: false, t3: false, t4: false, t5: false })
})

test('crear_tarea: llama a crear_tarea con los mismos argumentos que la app y cuenta cómo quedó', async () => {
  const creada = tarea({ id: 't9', titulo: 'Llamar a Ana', notas: 'Antes del viernes', para: '2027-01-15', cada_uno: true })
  const { valor, llamadas } = await correr(
    'crear_tarea',
    { titulo: '  Llamar a Ana ', notas: ' Antes del viernes ', para: '2027-01-15', personas: ['p-diego', 'p-diego', 'p-yo'], cada_uno: true },
    conTareas([], [asignado('t9', 'p-diego'), asignado('t9', 'p-yo')], creada),
  )
  assert.equal(llamadas[0].tipo, 'rpc')
  assert.equal(llamadas[0].nombre, 'crear_tarea')
  const { id, ...resto } = llamadas[0].args as Record<string, unknown>
  assert.match(String(id), /^[0-9a-f-]{36}$/)
  assert.deepEqual(resto, { titulo: 'Llamar a Ana', cada_uno: true, personal: false, personas: ['p-diego', 'p-yo'], notas: 'Antes del viernes', para: '2027-01-15' })
  assert.deepEqual(llamadas[1].pasos, [['select', ['*']], ['eq', ['tarea', 't9']]])
  assert.equal(valor.listo, true)
  assert.equal(valor.tarea.id, 't9')
  assert.equal(valor.tarea.modo, 'cada_uno')
  assert.equal(valor.tarea.avance, '0 de 2')
})

test('crear_tarea: sin notas ni fecha no las manda; personal es solo mía; sin personas queda sin asignar', async () => {
  const sencilla = await correr('crear_tarea', { titulo: 'Comprar café' }, conTareas([], [], tarea({ id: 't9' })))
  const { id, ...resto } = sencilla.llamadas[0].args as Record<string, unknown>
  assert.ok(id)
  assert.deepEqual(resto, { titulo: 'Comprar café', cada_uno: false, personal: false, personas: [] })
  assert.equal(sencilla.valor.tarea.modo, 'sin_asignar')

  const propia = await correr('crear_tarea', { titulo: 'Pensar la charla', personal: true, personas: ['p-yo'] }, conTareas([], [asignado('t9', 'p-yo')], tarea({ id: 't9', personal: true })))
  assert.deepEqual({ ...(propia.llamadas[0].args as object), id: undefined }, { id: undefined, titulo: 'Pensar la charla', cada_uno: false, personal: true, personas: ['p-yo'] })
  assert.equal(propia.valor.tarea.modo, 'personal')
  sinPrivado(propia.valor)
})

test('crear_tarea: revisa lo que llega antes de tocar la base', async () => {
  const sinBase = async (args: Record<string, unknown>, patron: RegExp) => {
    const h = tareas.find((x) => x.nombre === 'crear_tarea')!
    const { base, llamadas } = baseFalsa()
    await falla(h.correr(args as never, contextoFalso(base, { yo, personas: [yo, diego] })), patron)
    assert.equal(llamadas.length, 0)
  }
  await sinBase({ titulo: '   ' }, /Ponle un título/)
  await sinBase({ titulo: 'x', para: '12/01/2027' }, /tiene que ser un día como 2027-01-12/)
  await sinBase({ titulo: 'x', para: '2027-02-30' }, /tiene que ser un día/)
  await sinBase({ titulo: 'x', personas: ['p-nadie'] }, /no está en Puente/)
  await sinBase({ titulo: 'x', personas: ['p-diego'], cada_uno: true }, /dos personas o más/)
  await sinBase({ titulo: 'x', personal: true, personas: ['p-diego'] }, /solo tuya/)
  await sinBase({ titulo: 'x', personal: true, grupo: 'g1' }, /personal no lleva grupo/)
})

test('cambiar_tarea: junta lo que ya tenía con lo nuevo y manda todo, como la app', async () => {
  const antes = tarea({ para: '2027-01-15', notas: 'Con la tarjeta' })
  const despues = tarea({ para: null, notas: 'Con la tarjeta', titulo: 'Reservar la casa' })
  const { valor, llamadas } = await correr(
    'cambiar_tarea',
    { tarea: 't1', titulo: ' Reservar la casa ', para: '' },
    (l) => (l.tipo === 'rpc' ? despues : l.nombre === 'tareas' ? [antes] : [asignado('t1', 'p-yo'), asignado('t1', 'p-diego', { asignado_en: '2027-01-05T12:05:00Z' })]),
  )
  assert.deepEqual(llamadas[0].pasos, [['select', ['*']], ['eq', ['id', 't1']], ['is', ['borrada_en', null]], ['maybeSingle', []]])
  assert.deepEqual(llamadas[1].pasos, [['select', ['*']], ['eq', ['tarea', 't1']]])
  assert.equal(llamadas[2].nombre, 'cambiar_tarea')
  // Sin fecha: no se manda "para"; quienes la tenían siguen
  assert.deepEqual(llamadas[2].args, { tarea: 't1', titulo: 'Reservar la casa', cada_uno: false, personal: false, personas: ['p-yo', 'p-diego'], notas: 'Con la tarjeta' })
  assert.equal(valor.listo, true)
  assert.equal(valor.tarea.titulo, 'Reservar la casa')
})

test('cambiar_tarea: cambiar las personas y la fecha, borrar las notas', async () => {
  const { llamadas } = await correr('cambiar_tarea', { tarea: 't1', personas: ['p-diego'], para: '2027-01-18', notas: '' }, (l) =>
    l.tipo === 'rpc' ? tarea() : l.nombre === 'tareas' ? [tarea({ notas: 'viejas' })] : [asignado('t1', 'p-yo')],
  )
  assert.deepEqual(llamadas[2].args, { tarea: 't1', titulo: 'Reservar el Airbnb', cada_uno: false, personal: false, personas: ['p-diego'], para: '2027-01-18' })
})

test('cambiar_tarea: errores claros', async () => {
  const hay = conTareas([tarea()], [asignado('t1', 'p-yo')], tarea())
  await falla(correr('cambiar_tarea', { tarea: 't1' }, hay), /No llegó nada que cambiar/)
  await falla(correr('cambiar_tarea', { tarea: 'nada', titulo: 'x' }, () => []), /Esa tarea ya no está/)
  await falla(correr('cambiar_tarea', { tarea: 't1', titulo: ' ' }, hay), /Ponle un título/)
  await falla(correr('cambiar_tarea', { tarea: 't1', para: 'mañana' }, hay), /tiene que ser un día/)
  await falla(correr('cambiar_tarea', { tarea: 't1', cada_uno: true }, hay), /dos personas o más/)
})

test('borrar_tarea y devolver_tarea llaman a su función con la tarea', async () => {
  const borrada = await correr('borrar_tarea', { tarea: 't1' })
  assert.deepEqual(borrada.llamadas.map((l) => [l.tipo, l.nombre, l.args]), [['rpc', 'borrar_tarea', { tarea: 't1' }]])
  assert.equal(borrada.valor.listo, true)
  assert.match(borrada.valor.para_deshacer, /devolver_tarea/)

  const devuelta = await correr('devolver_tarea', { tarea: 't1' }, conTareas([tarea()], [asignado('t1', 'p-yo')]))
  assert.deepEqual(devuelta.llamadas[0].args, { tarea: 't1' })
  assert.equal(devuelta.llamadas[0].nombre, 'devolver_tarea')
  assert.equal(devuelta.valor.tarea.titulo, 'Reservar el Airbnb')
  assert.equal(devuelta.valor.tarea.mia, true)
})

test('tomar_tarea y soltar_tarea: la tarea queda tomada por mí, o vuelve a sin asignar', async () => {
  const tomada = await correr('tomar_tarea', { tarea: 't3' }, conTareas([tarea({ id: 't3' })], [asignado('t3', 'p-yo', { tomada: true })]))
  assert.deepEqual([tomada.llamadas[0].tipo, tomada.llamadas[0].nombre, tomada.llamadas[0].args], ['rpc', 'tomar_tarea', { tarea: 't3' }])
  assert.equal(tomada.valor.tarea.me_la_tome, true)
  assert.equal(tomada.valor.tarea.mia, true)

  const suelta = await correr('soltar_tarea', { tarea: 't3' }, conTareas([tarea({ id: 't3' })], []))
  assert.deepEqual([suelta.llamadas[0].tipo, suelta.llamadas[0].nombre, suelta.llamadas[0].args], ['rpc', 'soltar_tarea', { tarea: 't3' }])
  assert.equal(suelta.valor.tarea.modo, 'sin_asignar')
  assert.equal(suelta.valor.tarea.mia, false)
})

test('marcar_tarea: marca por defecto, desmarca con hecha: false y cuenta cómo quedó', async () => {
  const marcada = await correr(
    'marcar_tarea',
    { tarea: 't2' },
    conTareas([tarea({ id: 't2', cada_uno: true })], [asignado('t2', 'p-yo', { hecha_en: '2027-01-12T18:00:00Z' }), asignado('t2', 'p-diego')]),
  )
  assert.deepEqual([marcada.llamadas[0].tipo, marcada.llamadas[0].nombre, marcada.llamadas[0].args], ['rpc', 'marcar_tarea', { tarea: 't2', hecha: true }])
  assert.equal(marcada.valor.tarea.avance, '1 de 2')
  assert.equal(marcada.valor.tarea.mi_parte_hecha, true)
  assert.equal(marcada.valor.tarea.hecha, false)

  const desmarcada = await correr('marcar_tarea', { tarea: 't1', hecha: false }, conTareas([tarea()], [asignado('t1', 'p-yo')]))
  assert.deepEqual(desmarcada.llamadas[0].args, { tarea: 't1', hecha: false })
  assert.equal(desmarcada.valor.tarea.hecha, false)

  // «Basta con uno»: si otra persona ya la marcó, queda hecha por ella
  const yaHecha = await correr('marcar_tarea', { tarea: 't1' }, conTareas([tarea()], [asignado('t1', 'p-yo'), asignado('t1', 'p-diego', { hecha_en: '2027-01-12T17:00:00Z' })]))
  assert.equal(yaHecha.valor.tarea.hecha, true)
  assert.equal(yaHecha.valor.tarea.hecha_por.nombre, 'Diego Soto')
  sinPrivado(yaHecha.valor)
})

test('si la base dice que no, la persona recibe el mensaje de la base', async () => {
  const h = tareas.find((x) => x.nombre === 'tomar_tarea')!
  const { base } = baseFalsa(() => ({ error: { code: '22023', message: 'Alguien ya se la tomó.', hint: 'tomada' } }))
  await assert.rejects(h.correr({ tarea: 't3' } as never, contextoFalso(base, { yo, personas: [yo, diego] })), (e) => mensajeDeError(e) === 'Alguien ya se la tomó.')
  const marcar = tareas.find((x) => x.nombre === 'marcar_tarea')!
  const { base: otra } = baseFalsa(() => ({ error: { code: '42501', message: 'Solo quienes tienen la tarea la pueden marcar.', hint: 'no_asignado' } }))
  await assert.rejects(marcar.correr({ tarea: 't3' } as never, contextoFalso(otra, { yo, personas: [yo, diego] })), (e) => mensajeDeError(e) === 'Solo quienes tienen la tarea la pueden marcar.')
})

// ---------- Grupos en las tareas ----------

test('ver_tareas: cada tarea con su grupo vigente, y con grupo solo las de ese grupo', async () => {
  const conGrupo = [
    tarea({ id: 't1', titulo: 'Comprar sábanas', tema: 'g1' }),
    // Su grupo se borró: se muestra sin grupo, como en la app
    tarea({ id: 't2', titulo: 'Arrendar el auto', tema: 'g-borrado' }),
    tarea({ id: 't3', titulo: 'Comprar café' }),
  ]
  const todas = await correr('ver_tareas', {}, conTareas(conGrupo, []))
  assert.deepEqual(
    todas.valor.tareas.map((t: any) => [t.id, t.grupo]),
    [
      ['t1', { id: 'g1', nombre: 'Casa Palo Alto' }],
      ['t2', undefined],
      ['t3', undefined],
    ],
  )
  const delGrupo = await correr('ver_tareas', { grupo: 'g1' }, conTareas(conGrupo, []))
  assert.deepEqual(
    delGrupo.valor.tareas.map((t: any) => t.id),
    ['t1'],
  )
  await falla(correr('ver_tareas', { grupo: 'g-borrado' }, conTareas(conGrupo, [])), /Ese grupo ya no está.*ver_grupos/)
})

test('crear_tarea con grupo: sin personas es para los del grupo que siguen en Puente, como en la app', async () => {
  const { valor, llamadas } = await correr(
    'crear_tarea',
    { titulo: 'Comprar sábanas', grupo: 'g1' },
    conTareas([], [asignado('t9', 'p-diego'), asignado('t9', 'p-yo')], tarea({ id: 't9', titulo: 'Comprar sábanas', tema: 'g1' })),
  )
  const { id, ...resto } = llamadas.find((l) => l.tipo === 'rpc')!.args as Record<string, unknown>
  assert.ok(id)
  assert.deepEqual(resto, { titulo: 'Comprar sábanas', cada_uno: false, personal: false, personas: ['p-diego', 'p-yo'], tema: 'g1' })
  assert.deepEqual(valor.tarea.grupo, { id: 'g1', nombre: 'Casa Palo Alto' })

  // Si se dice para quién, son esas personas
  const elegidas = await correr('crear_tarea', { titulo: 'Comprar sábanas', grupo: 'g1', personas: ['p-yo'] }, conTareas([], [], tarea({ id: 't9', tema: 'g1' })))
  assert.deepEqual((elegidas.llamadas.find((l) => l.tipo === 'rpc')!.args as { personas: string[] }).personas, ['p-yo'])
  await falla(correr('crear_tarea', { titulo: 'x', grupo: 'g-otro' }, conTareas([], [], tarea())), /Ese grupo ya no está.*ver_grupos/)
})

test('cambiar_tarea: el grupo cambia solo si llega (cambia_tema), vacío lo quita y no cambia para quién es', async () => {
  const conGrupo: Responder = (l) =>
    l.tipo === 'rpc' ? tarea({ tema: 'g1' }) : l.nombre === 'tareas' ? [tarea({ tema: 'g-borrado' })] : l.nombre === 'temas' ? GRUPOS : [asignado('t1', 'p-yo')]
  const argsDe = async (args: Record<string, unknown>) =>
    (await correr('cambiar_tarea', { tarea: 't1', ...args }, conGrupo)).llamadas.find((l) => l.tipo === 'rpc')!.args as Record<string, unknown>
  const igual = { tarea: 't1', titulo: 'Reservar el Airbnb', cada_uno: false, personal: false, personas: ['p-yo'] }
  assert.deepEqual(await argsDe({ grupo: 'g1' }), { ...igual, cambia_tema: true, tema: 'g1' })
  assert.deepEqual(await argsDe({ grupo: '' }), { ...igual, cambia_tema: true })
  // Sin grupo en lo que llega, la base lo deja como estaba
  assert.deepEqual(await argsDe({ titulo: 'Reservar la casa' }), { ...igual, titulo: 'Reservar la casa' })
  // El que ya tenía se conserva aunque se haya borrado
  assert.equal((await argsDe({ grupo: 'g-borrado' })).tema, 'g-borrado')
  await falla(correr('cambiar_tarea', { tarea: 't1', grupo: 'g-otro' }, conGrupo), /Ese grupo ya no está.*ver_grupos/)
  await falla(correr('cambiar_tarea', { tarea: 't1', personal: true, grupo: 'g1' }, conGrupo), /personal no lleva grupo/)
})
