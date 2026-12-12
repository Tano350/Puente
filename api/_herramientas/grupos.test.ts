// node --test api/_herramientas/grupos.test.ts
// Las herramientas de grupos con una base de mentira: qué le piden a la base y qué le cuentan a la persona.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Tables } from '../../src/datos/base.ts'
import { baseFalsa, contextoFalso, personaDePrueba, type Responder } from '../_puente/falso.ts'
import { Problema } from '../_puente/problema.ts'
import { grupos } from './grupos.ts'

const yo = personaDePrueba()
const diego = personaDePrueba({ id: 'p-diego', usuario: 'u-diego', nombre: 'Diego Soto', correo: 'diego@example.com' })
const admin = personaDePrueba({ id: 'p-admin', usuario: 'u-admin', nombre: 'Marta Admin', correo: 'marta@example.com', administra: true })

function tema(cambios: Partial<Tables<'temas'>> = {}): Tables<'temas'> {
  return { id: 'm1', nombre: 'Fintech', de_que_trata: 'Pagos, bancos y créditos', creado_por: 'p-diego', creado_en: '2027-01-05T12:00:00Z', borrado_en: null, ...cambios }
}

function interesado(tema: string, persona: string, desde: string, sumado_por: string | null = null): Tables<'interesados'> {
  return { tema, persona, desde, sumado_por }
}

async function correr(nombre: string, args: Record<string, unknown>, responder: Responder = () => [], opciones: { yo?: typeof yo } = {}) {
  const h = grupos.find((x) => x.nombre === nombre)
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

// Una base con estos grupos y quiénes están; las funciones devuelven lo que se les diga
function conTemas(filas: Tables<'temas'>[], interesados: Tables<'interesados'>[], deLaFuncion: unknown = null): Responder {
  return (l) => (l.tipo === 'rpc' ? deLaFuncion : l.nombre === 'temas' ? filas : l.nombre === 'interesados' ? interesados : [])
}

// Una base que lee primero «antes» y después «despues» de quiénes están (para lo que cambia quiénes están)
function antesYDespues(antes: Tables<'interesados'>[], despues: Tables<'interesados'>[], deLaFuncion: unknown): Responder {
  let leidas = 0
  return (l) => {
    if (l.tipo === 'rpc') return deLaFuncion
    if (l.nombre === 'temas') return [tema()]
    if (l.nombre === 'interesados') return leidas++ === 0 ? antes : despues
    return []
  }
}

// Si se llama a una función de la base, la prueba falla (con un error que no es un Problema)
const sinFuncion =
  (filas: Tables<'temas'>[], interesados: Tables<'interesados'>[]): Responder =>
  (l) => {
    if (l.tipo === 'rpc') throw new Error(`no tenía que llamar a ${l.nombre}`)
    return l.nombre === 'temas' ? filas : l.nombre === 'interesados' ? interesados : []
  }

const LISTA = [tema(), tema({ id: 'm2', nombre: 'inteligencia artificial', de_que_trata: null, creado_por: 'p-yo' }), tema({ id: 'm3', nombre: 'Álgebra', creado_por: 'p-yo' })]
const INTERESADOS = [
  interesado('m1', 'p-diego', '2027-01-05T12:00:00Z'),
  // A mí me sumó Diego
  interesado('m1', 'p-yo', '2027-01-06T12:00:00Z', 'p-diego'),
  // Alguien que ya no está en Puente no cuenta
  interesado('m1', 'p-fuera', '2027-01-05T13:00:00Z'),
  interesado('m2', 'p-yo', '2027-01-05T12:00:00Z'),
]

test('hay nueve herramientas de grupos, con su tipo', () => {
  assert.deepEqual(
    grupos.map((h) => [h.nombre, h.tipo]),
    [
      ['ver_grupos', 'leer'],
      ['crear_grupo', 'cambiar'],
      ['cambiar_grupo', 'cambiar'],
      ['borrar_grupo', 'borrar'],
      ['devolver_grupo', 'cambiar'],
      ['sumarme_a_grupo', 'cambiar'],
      ['sumar_a_grupo', 'cambiar'],
      ['deshacer_sumar_a_grupo', 'borrar'],
      ['salir_de_grupo', 'borrar'],
    ],
  )
})

test('ver_grupos: lee los grupos vigentes y quiénes están, como la app; primero en los que estás', async () => {
  const { valor, llamadas } = await correr('ver_grupos', {}, conTemas(LISTA, INTERESADOS))
  assert.deepEqual(
    llamadas.map((l) => [l.tipo, l.nombre, l.pasos]),
    [
      ['tabla', 'temas', [['select', ['*']], ['is', ['borrado_en', null]]]],
      ['tabla', 'interesados', [['select', ['*']], ['order', ['desde']]]],
    ],
  )
  assert.equal(valor.total, 3)
  assert.deepEqual(
    valor.grupos.map((t: any) => t.nombre),
    ['Fintech', 'inteligencia artificial', 'Álgebra'],
  )
  assert.deepEqual(valor.grupos[0], {
    id: 'm1',
    nombre: 'Fintech',
    de_que_trata: 'Pagos, bancos y créditos',
    estas_dentro: true,
    cuantos: 2,
    personas: [
      { id: 'p-diego', nombre: 'Diego Soto' },
      { id: 'p-yo', nombre: 'Josefa Pérez', sumado_por: { id: 'p-diego', nombre: 'Diego Soto' } },
    ],
    creado_por: { id: 'p-diego', nombre: 'Diego Soto' },
    puedes_cambiarlo: false,
    puedes_sumar_a_otros: true,
  })
  const algebra = valor.grupos[2]
  assert.equal(algebra.estas_dentro, false)
  assert.equal(algebra.cuantos, 0)
  assert.equal(algebra.puedes_cambiarlo, true)
  assert.equal(algebra.puedes_sumar_a_otros, false)
  sinPrivado(valor)
})

test('ver_grupos: solo en los que estoy; desde aquí, quien administra no cambia ni suma en grupos ajenos', async () => {
  const mios = await correr('ver_grupos', { solo_mios: true }, conTemas(LISTA, INTERESADOS))
  assert.deepEqual(
    mios.valor.grupos.map((t: any) => t.id),
    ['m1', 'm2'],
  )
  const comoAdmin = await correr('ver_grupos', {}, conTemas(LISTA, INTERESADOS), { yo: admin })
  assert.deepEqual(
    comoAdmin.valor.grupos.map((t: any) => [t.puedes_cambiarlo, t.puedes_sumar_a_otros]),
    [
      [false, false],
      [false, false],
      [false, false],
    ],
  )
})

test('crear_grupo: llama a crear_tema con los mismos argumentos que la app y cuenta cómo quedó', async () => {
  const creado = tema({ id: 'm9', nombre: 'Casa Palo Alto', de_que_trata: 'Los que viven en la casa', creado_por: 'p-yo' })
  const { valor, llamadas } = await correr(
    'crear_grupo',
    { nombre: '  Casa Palo Alto ', de_que_trata: ' Los que viven en la casa ' },
    conTemas([tema()], [interesado('m9', 'p-yo', '2027-01-12T18:00:00Z')], creado),
  )
  assert.deepEqual(llamadas[0].pasos, [['select', ['*']], ['is', ['borrado_en', null]]])
  assert.equal(llamadas[1].tipo, 'rpc')
  assert.equal(llamadas[1].nombre, 'crear_tema')
  const { id, ...resto } = llamadas[1].args as Record<string, unknown>
  assert.match(String(id), /^[0-9a-f-]{36}$/)
  assert.deepEqual(resto, { nombre: 'Casa Palo Alto', de_que_trata: 'Los que viven en la casa' })
  assert.deepEqual(llamadas[2].pasos, [['select', ['*']], ['eq', ['tema', 'm9']], ['order', ['desde']]])
  assert.equal(valor.listo, true)
  assert.equal(valor.grupo.nombre, 'Casa Palo Alto')
  assert.equal(valor.grupo.estas_dentro, true)
  assert.equal(valor.grupo.cuantos, 1)
  sinPrivado(valor)
})

test('crear_grupo: sin «de qué trata» no lo manda', async () => {
  const { llamadas } = await correr('crear_grupo', { nombre: 'Salud', de_que_trata: '  ' }, conTemas([], [], tema({ id: 'm9' })))
  assert.deepEqual({ ...(llamadas[1].args as object), id: undefined }, { id: undefined, nombre: 'Salud' })
})

test('crear_grupo: revisa nombre y largo antes de tocar la base, y si ya hay uno igual', async () => {
  const sinBase = async (args: Record<string, unknown>, patron: RegExp, vigentes: Tables<'temas'>[] = []) => {
    const h = grupos.find((x) => x.nombre === 'crear_grupo')!
    const { base, llamadas } = baseFalsa(() => vigentes)
    await falla(h.correr(args as never, contextoFalso(base, { yo, personas: [yo, diego] })), patron)
    // Lo más que toca es la lista de grupos, para ver si el nombre está repetido
    assert.ok(llamadas.every((l) => l.tipo === 'tabla' && l.nombre === 'temas'))
  }
  await sinBase({ nombre: '   ' }, /Ponle un nombre al grupo/)
  await sinBase({ nombre: 'x'.repeat(41) }, /muy largo: tiene que tener 40 letras o menos/)
  await sinBase({ nombre: 'Salud', de_que_trata: 'x'.repeat(161) }, /muy largo: una línea de 160/)
  await sinBase({ nombre: '  FINTECH ' }, /Ya hay un grupo que se llama FINTECH/, [tema()])
  // Si la base lo descubre antes (otra persona lo creó a la vez), se cuenta igual
  const h = grupos.find((x) => x.nombre === 'crear_grupo')!
  const { base } = baseFalsa((l) => (l.tipo === 'rpc' ? { error: { code: '23505', message: 'Ya hay un grupo que se llama Salud.', hint: 'repetido' } } : []))
  await falla(h.correr({ nombre: 'Salud' } as never, contextoFalso(base, { yo, personas: [yo, diego] })), /Ya hay un grupo que se llama Salud/)
})

test('cambiar_grupo: junta lo que ya tenía con lo nuevo y manda los dos, como la app', async () => {
  const { valor, llamadas } = await correr(
    'cambiar_grupo',
    { grupo: 'm1', nombre: ' Finanzas ' },
    conTemas([tema()], [interesado('m1', 'p-yo', '2027-01-06T12:00:00Z')], tema({ nombre: 'Finanzas' })),
  )
  assert.equal(llamadas[1].nombre, 'cambiar_tema')
  assert.deepEqual(llamadas[1].args, { tema: 'm1', nombre: 'Finanzas', de_que_trata: 'Pagos, bancos y créditos' })
  assert.equal(valor.listo, true)
  assert.equal(valor.grupo.nombre, 'Finanzas')
  assert.equal(valor.grupo.estas_dentro, true)

  // «De qué trata» vacío lo borra
  const sinTrata = await correr('cambiar_grupo', { grupo: 'm1', de_que_trata: '' }, conTemas([tema()], [], tema({ de_que_trata: null })))
  assert.deepEqual(sinTrata.llamadas[1].args, { tema: 'm1', nombre: 'Fintech' })
})

test('cambiar_grupo: errores claros', async () => {
  const hay = conTemas([tema(), tema({ id: 'm2', nombre: 'IA' })], [], tema())
  await falla(correr('cambiar_grupo', { grupo: 'm1' }, hay), /No llegó nada que cambiar/)
  await falla(correr('cambiar_grupo', { grupo: 'nada', nombre: 'x' }, hay), /Ese grupo ya no está.*ver_grupos/)
  await falla(correr('cambiar_grupo', { grupo: 'm1', nombre: ' ' }, hay), /Ponle un nombre al grupo/)
  await falla(correr('cambiar_grupo', { grupo: 'm1', nombre: 'x'.repeat(41) }, hay), /muy largo/)
  await falla(correr('cambiar_grupo', { grupo: 'm1', nombre: 'ia' }, hay), /Ya hay un grupo que se llama ia/)
  // Quedarse con su propio nombre (aunque cambien las mayúsculas) no es repetir
  const mismo = await correr('cambiar_grupo', { grupo: 'm1', nombre: 'FINTECH' }, hay)
  assert.equal(mismo.llamadas[1].nombre, 'cambiar_tema')
})

test('borrar_grupo: llama a borrar_tema y cuenta cuántos eventos se abrieron', async () => {
  const { valor, llamadas } = await correr('borrar_grupo', { grupo: 'm1' }, () => 2)
  assert.deepEqual(
    llamadas.map((l) => [l.tipo, l.nombre, l.args]),
    [['rpc', 'borrar_tema', { tema: 'm1' }]],
  )
  assert.equal(valor.listo, true)
  assert.equal(valor.eventos_abiertos, 2)
  assert.match(valor.para_deshacer, /devolver_grupo/)
})

test('devolver_grupo: llama a devolver_tema y cuenta cómo quedó; si el nombre se repite, lo dice', async () => {
  const { valor, llamadas } = await correr('devolver_grupo', { grupo: 'm1' }, conTemas([tema()], [interesado('m1', 'p-diego', '2027-01-05T12:00:00Z')]))
  assert.deepEqual([llamadas[0].tipo, llamadas[0].nombre, llamadas[0].args], ['rpc', 'devolver_tema', { tema: 'm1' }])
  assert.equal(valor.grupo.nombre, 'Fintech')
  assert.equal(valor.grupo.estas_dentro, false)

  const h = grupos.find((x) => x.nombre === 'devolver_grupo')!
  const { base } = baseFalsa(() => ({ error: { code: '23505', message: 'Ya hay un grupo que se llama Fintech.', hint: 'repetido' } }))
  await falla(h.correr({ grupo: 'm1' } as never, contextoFalso(base, { yo, personas: [yo, diego] })), /Ya hay otro grupo con el mismo nombre/)
})

test('sumarme_a_grupo y salir_de_grupo: llaman a me_interesa y a ya_no_me_interesa', async () => {
  const dentro = await correr('sumarme_a_grupo', { grupo: 'm1' }, conTemas([tema()], [interesado('m1', 'p-diego', '2027-01-05T12:00:00Z'), interesado('m1', 'p-yo', '2027-01-12T18:00:00Z')]))
  assert.deepEqual([dentro.llamadas[0].tipo, dentro.llamadas[0].nombre, dentro.llamadas[0].args], ['rpc', 'me_interesa', { tema: 'm1' }])
  assert.equal(dentro.valor.grupo.estas_dentro, true)
  assert.equal(dentro.valor.grupo.cuantos, 2)

  const fuera = await correr('salir_de_grupo', { grupo: 'm1' }, conTemas([tema()], [interesado('m1', 'p-diego', '2027-01-05T12:00:00Z')]))
  assert.deepEqual([fuera.llamadas[0].tipo, fuera.llamadas[0].nombre, fuera.llamadas[0].args], ['rpc', 'ya_no_me_interesa', { tema: 'm1' }])
  assert.equal(fuera.valor.grupo.estas_dentro, false)
  assert.equal(fuera.valor.grupo.cuantos, 1)
  sinPrivado(fuera.valor)

  // Si el grupo ya no está, salir no falla ni inventa un grupo
  const sinGrupo = await correr('salir_de_grupo', { grupo: 'm7' }, conTemas([], []))
  assert.deepEqual(sinGrupo.valor, { listo: true, grupo: undefined })
})

// ---------- «Sumar a alguien» y su «Deshacer» ----------

const DIEGO_Y_YO = [interesado('m1', 'p-diego', '2027-01-05T12:00:00Z'), interesado('m1', 'p-yo', '2027-01-06T12:00:00Z')]

test('sumar_a_grupo: llama a sumar_a_tema con quienes siguen en Puente (sin mí) y cuenta a quiénes sumó', async () => {
  const despues = [...DIEGO_Y_YO, interesado('m1', 'p-admin', '2027-01-12T18:00:00Z', 'p-yo')]
  // La base suma solo a Marta: Diego ya estaba
  const { valor, llamadas } = await correr('sumar_a_grupo', { grupo: 'm1', personas: ['p-admin', 'p-diego', 'p-admin', 'p-yo'] }, antesYDespues(DIEGO_Y_YO, despues, ['p-admin']))
  const funcion = llamadas.find((l) => l.tipo === 'rpc')!
  assert.deepEqual([funcion.nombre, funcion.args], ['sumar_a_tema', { tema: 'm1', personas: ['p-admin', 'p-diego'] }])
  assert.deepEqual(valor.sumaste, [{ id: 'p-admin', nombre: 'Marta Admin' }])
  assert.deepEqual(valor.ya_estaban, [{ id: 'p-diego', nombre: 'Diego Soto' }])
  assert.match(valor.para_deshacer, /deshacer_sumar_a_grupo/)
  assert.equal(valor.grupo.cuantos, 3)
  assert.deepEqual(valor.grupo.personas[2], { id: 'p-admin', nombre: 'Marta Admin', sumado_por: { id: 'p-yo', nombre: 'Josefa Pérez' } })
  sinPrivado(valor)
})

test('sumar_a_grupo: errores claros, sin llamar a la función', async () => {
  // Sin estar en el grupo no se suma a otros (desde aquí nadie administra)
  await falla(correr('sumar_a_grupo', { grupo: 'm1', personas: ['p-admin'] }, sinFuncion([tema()], [DIEGO_Y_YO[0]])), /Solo los del grupo pueden sumar a otros.*sumarme_a_grupo/)
  const conmigo = sinFuncion([tema()], DIEGO_Y_YO)
  await falla(correr('sumar_a_grupo', { grupo: 'm9', personas: ['p-admin'] }, conmigo), /Ese grupo ya no está.*ver_grupos/)
  await falla(correr('sumar_a_grupo', { grupo: 'm1', personas: ['p-nadie'] }, conmigo), /no está en Puente.*ver_personas/)
  await falla(correr('sumar_a_grupo', { grupo: 'm1', personas: ['p-yo'] }, conmigo), /que no seas tú.*sumarme_a_grupo/)
})

test('deshacer_sumar_a_grupo: llama a deshacer_sumar y cuenta a quiénes sacó; si pasó el minuto, lo dice', async () => {
  const sumados = [...DIEGO_Y_YO.slice(1), interesado('m1', 'p-admin', '2027-01-12T18:00:00Z', 'p-yo'), interesado('m1', 'p-diego', '2027-01-12T18:00:00Z', 'p-yo')]
  const { valor, llamadas } = await correr('deshacer_sumar_a_grupo', { grupo: 'm1', personas: ['p-admin', 'p-diego', 'p-admin'] }, antesYDespues(sumados, sumados.slice(0, 1), null))
  const funcion = llamadas.find((l) => l.tipo === 'rpc')!
  assert.deepEqual([funcion.nombre, funcion.args], ['deshacer_sumar', { tema: 'm1', personas: ['p-admin', 'p-diego'] }])
  assert.deepEqual(valor.sacaste, [
    { id: 'p-admin', nombre: 'Marta Admin' },
    { id: 'p-diego', nombre: 'Diego Soto' },
  ])
  assert.equal(valor.siguen, undefined)
  assert.equal(valor.grupo.cuantos, 1)

  // Pasado el minuto, la base no saca a nadie y no dice que no: se cuenta igual
  await falla(correr('deshacer_sumar_a_grupo', { grupo: 'm1', personas: ['p-admin'] }, antesYDespues(sumados, sumados, null)), /No se sacó a nadie.*salir_de_grupo/)
})
