// node --test api/_herramientas/contactos.test.ts
// Las herramientas de contactos con una base de mentira: qué le piden a la base y qué le cuentan a la persona.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Tables } from '../../src/datos/base.ts'
import { baseFalsa, contextoFalso, personaDePrueba, type Llamada, type Responder } from '../_puente/falso.ts'
import { Problema } from '../_puente/problema.ts'
import { contactos } from './contactos.ts'

const yo = personaDePrueba()
const diego = personaDePrueba({ id: 'p-diego', usuario: 'u-diego', nombre: 'Diego Soto', correo: 'diego@example.com' })

function contacto(cambios: Partial<Tables<'contactos'>> = {}): Tables<'contactos'> {
  return {
    id: 'c1',
    nombre: 'Ana Rojas',
    organizacion: 'Fondo Andino',
    canal: 'linkedin',
    dato: 'linkedin.com/in/ana',
    responsable: 'p-yo',
    asignado_por: null,
    personal: false,
    etapa: 'contactado',
    etapa_en: '2027-01-10T20:00:00Z',
    creado_por: 'p-yo',
    creado_en: '2027-01-09T20:00:00Z',
    siguiente_paso: null,
    siguiente_fecha: null,
    ...cambios,
  }
}

async function correr(nombre: string, args: Record<string, unknown>, responder: Responder = () => [], opciones: { yo?: typeof yo } = {}) {
  const h = contactos.find((x) => x.nombre === nombre)
  assert.ok(h, `no existe ${nombre}`)
  const { base, llamadas } = baseFalsa(responder)
  const valor = await h.correr(args as never, contextoFalso(base, { yo: opciones.yo ?? yo, personas: [yo, diego] }))
  return { valor: valor as any, llamadas }
}

// Ni correos ni fotos de las personas salen jamás
function sinPrivado(valor: unknown) {
  assert.doesNotMatch(JSON.stringify(valor), /@|correo|foto/i)
}

async function falla(promesa: Promise<unknown>, patron: RegExp) {
  await assert.rejects(promesa, (e) => e instanceof Problema && patron.test(e.message), `tenía que fallar con ${patron}`)
}

const tabla = (l: Llamada, nombre: string, primerPaso: string) => l.tipo === 'tabla' && l.nombre === nombre && l.pasos[0]?.[0] === primerPaso

test('hay siete herramientas de contactos, con su tipo', () => {
  assert.deepEqual(
    contactos.map((h) => [h.nombre, h.tipo]),
    [
      ['ver_contactos', 'leer'],
      ['ver_contacto', 'leer'],
      ['crear_contacto', 'cambiar'],
      ['cambiar_contacto', 'cambiar'],
      ['borrar_contacto', 'borrar'],
      ['escribir_nota_de_contacto', 'cambiar'],
      ['borrar_nota_de_contacto', 'borrar'],
    ],
  )
})

test('ver_contactos: lee contactos y notas como la app, y cuenta las notas', async () => {
  const filas = [
    contacto({ id: 'c2', nombre: 'Zoe Pino', organizacion: null, canal: null, dato: null, responsable: 'p-diego', asignado_por: 'p-yo', etapa: 'por_contactar', creado_por: 'p-yo' }),
    contacto(),
  ]
  const { valor, llamadas } = await correr('ver_contactos', {}, (l) => (l.nombre === 'contactos' ? filas : [{ contacto: 'c1' }, { contacto: 'c1' }, { contacto: 'c2' }]))
  assert.deepEqual(
    llamadas.map((l) => [l.tipo, l.nombre, l.pasos]),
    [
      ['tabla', 'contactos', [['select', ['*']], ['order', ['nombre']]]],
      ['tabla', 'notas', [['select', ['contacto']]]],
    ],
  )
  assert.equal(valor.total, 2)
  assert.deepEqual(valor.por_etapa, { contactado: 1, por_contactar: 1 })
  assert.deepEqual(
    valor.contactos.map((c: any) => c.nombre),
    ['Ana Rojas', 'Zoe Pino'],
  )
  assert.deepEqual(valor.contactos[0], {
    id: 'c1',
    nombre: 'Ana Rojas',
    organizacion: 'Fondo Andino',
    canal: 'linkedin',
    dato: 'linkedin.com/in/ana',
    etapa: 'contactado',
    etapa_desde: '2027-01-10',
    responsable: { id: 'p-yo', nombre: 'Josefa Pérez' },
    asignado_por: null,
    personal: false,
    creado_por: { id: 'p-yo', nombre: 'Josefa Pérez' },
    puedes_cambiarlo: true,
    notas: 2,
  })
  assert.deepEqual(valor.contactos[1].asignado_por, { id: 'p-yo', nombre: 'Josefa Pérez' })
  assert.equal(valor.contactos[1].notas, 1)
  sinPrivado(valor)
})

test('ver_contactos: filtra por etapa, responsable, los míos y una palabra (sin tildes)', async () => {
  const filas = [
    contacto(),
    contacto({ id: 'c2', nombre: 'Zoe Pino', organizacion: 'Café Océano', responsable: 'p-diego', etapa: 'respondio' }),
    contacto({ id: 'c3', nombre: 'Luis Vera', responsable: 'p-diego', etapa: 'descartado' }),
  ]
  const nombres = async (args: Record<string, unknown>) => (await correr('ver_contactos', args, (l) => (l.nombre === 'contactos' ? filas : []))).valor.contactos.map((c: any) => c.id)
  assert.deepEqual(await nombres({ etapa: 'respondio' }), ['c2'])
  assert.deepEqual(await nombres({ responsable: 'p-diego' }), ['c3', 'c2'])
  assert.deepEqual(await nombres({ solo_mios: true }), ['c1'])
  assert.deepEqual(await nombres({ buscar: 'cafe oceano' }), ['c2'])
  assert.deepEqual(await nombres({ buscar: 'nadie' }), [])
})

test('ver_contacto: el contacto con sus notas y la reunión', async () => {
  const notas = [
    { id: 'n1', contacto: 'c1', autor: 'p-yo', texto: 'Le escribí por LinkedIn', personal: false, creada_en: '2027-01-11T01:30:00Z' },
    { id: 'n2', contacto: 'c1', autor: 'p-diego', texto: 'Conoce a su socio', personal: true, creada_en: '2027-01-12T18:00:00Z' },
  ]
  const { valor, llamadas } = await correr('ver_contacto', { contacto: 'c1' }, (l) => {
    if (l.nombre === 'contactos') return [contacto({ etapa: 'reunion_agendada' })]
    if (l.nombre === 'notas') return notas
    return [
      { id: 'e0', titulo: 'Primera', inicio: '2027-01-20T18:00:00Z' },
      { id: 'e1', titulo: 'Café con Ana', inicio: '2027-01-25T18:30:00Z' },
    ]
  })
  assert.deepEqual(
    llamadas.map((l) => [l.nombre, l.pasos]),
    [
      ['contactos', [['select', ['*']], ['eq', ['id', 'c1']], ['maybeSingle', []]]],
      ['notas', [['select', ['*']], ['eq', ['contacto', 'c1']], ['order', ['creada_en']]]],
      ['eventos', [['select', ['id, titulo, inicio']], ['eq', ['contacto', 'c1']], ['is', ['cancelado_en', null]], ['order', ['inicio']]]],
    ],
  )
  assert.equal(valor.etapa, 'reunion_agendada')
  assert.deepEqual(valor.reunion, { id: 'e1', titulo: 'Café con Ana', inicio: '2027-01-25 10:30' })
  assert.deepEqual(valor.notas, [
    { id: 'n1', texto: 'Le escribí por LinkedIn', autor: { id: 'p-yo', nombre: 'Josefa Pérez' }, personal: false, mia: true, creada: '2027-01-10 17:30' },
    { id: 'n2', texto: 'Conoce a su socio', autor: { id: 'p-diego', nombre: 'Diego Soto' }, personal: true, mia: false, creada: '2027-01-12 10:00' },
  ])
  sinPrivado(valor)
})

test('ver_contacto: sin reunión no busca eventos, y si no se ve dice que no lo encontró', async () => {
  const { valor, llamadas } = await correr('ver_contacto', { contacto: 'c1' }, (l) => (l.nombre === 'contactos' ? [contacto()] : []))
  assert.deepEqual(
    llamadas.map((l) => l.nombre),
    ['contactos', 'notas'],
  )
  assert.equal(valor.reunion, undefined)
  assert.deepEqual(valor.notas, [])
  await falla(correr('ver_contacto', { contacto: 'nada' }, () => []), /No encontré ese contacto/)
})

test('crear_contacto: inserta lo mismo que la app y escribe la primera nota', async () => {
  const { valor, llamadas } = await correr(
    'crear_contacto',
    { nombre: '  Ana Rojas ', organizacion: 'Fondo Andino', dato: ' linkedin.com/in/ana ', nota: 'Me la presentó Diego' },
    (l) => {
      if (tabla(l, 'contactos', 'insert')) return [contacto({ etapa: 'por_contactar' })]
      if (tabla(l, 'notas', 'insert')) return [{ id: 'n1', contacto: 'c1', autor: 'p-yo', texto: 'Me la presentó Diego', personal: false, creada_en: '2027-01-12T18:00:00Z' }]
      return []
    },
  )
  assert.equal(llamadas.length, 3)
  assert.deepEqual(llamadas[0].pasos, [['select', ['id, nombre, responsable']]])
  assert.deepEqual(llamadas[1].pasos, [
    ['insert', [{ nombre: 'Ana Rojas', organizacion: 'Fondo Andino', canal: 'linkedin', dato: 'linkedin.com/in/ana', responsable: 'p-yo', personal: false }]],
    ['select', ['*']],
    ['single', []],
  ])
  const [, [nota]] = [llamadas[2].pasos[0][0], llamadas[2].pasos[0][1]] as [string, any[]]
  assert.match(nota.id, /^[0-9a-f-]{36}$/)
  assert.deepEqual({ ...nota, id: undefined }, { id: undefined, contacto: 'c1', texto: 'Me la presentó Diego', personal: false, creada_en: '2027-01-12T18:00:00.000Z' })
  assert.equal(valor.listo, true)
  assert.equal(valor.contacto.id, 'c1')
  assert.equal(valor.contacto.notas, 1)
  assert.equal(valor.ya_habia, undefined)
  sinPrivado(valor)
})

test('crear_contacto: deduce el canal, deja a otra persona a cargo y avisa si ya había uno igual', async () => {
  const { valor, llamadas } = await correr(
    'crear_contacto',
    { nombre: 'ÁNA rojas', dato: '+1 415 555 0100', responsable: 'p-diego' },
    (l) => (tabla(l, 'contactos', 'insert') ? [contacto({ responsable: 'p-diego', asignado_por: 'p-yo', canal: 'telefono', dato: '+1 415 555 0100' })] : l.nombre === 'contactos' ? [{ id: 'c1', nombre: 'Ana Rojas', responsable: 'p-diego' }] : []),
  )
  assert.deepEqual(llamadas[1].pasos[0], ['insert', [{ nombre: 'ÁNA rojas', organizacion: null, canal: 'telefono', dato: '+1 415 555 0100', responsable: 'p-diego', personal: false }]])
  assert.equal(llamadas.length, 2)
  assert.deepEqual(valor.ya_habia, [{ id: 'c1', nombre: 'Ana Rojas', responsable: { id: 'p-diego', nombre: 'Diego Soto' } }])
  assert.equal(valor.contacto.responsable.nombre, 'Diego Soto')
})

test('crear_contacto: lo personal queda a mi cargo; si la nota falla, el contacto queda y lo cuenta', async () => {
  const { valor, llamadas } = await correr('crear_contacto', { nombre: 'Zoe', personal: true, nota: 'ojo' }, (l) =>
    tabla(l, 'contactos', 'insert') ? [contacto({ personal: true })] : tabla(l, 'notas', 'insert') ? { error: { code: '23503', message: 'x' } } : [],
  )
  assert.deepEqual(llamadas[1].pasos[0], ['insert', [{ nombre: 'Zoe', organizacion: null, canal: null, dato: null, responsable: 'p-yo', personal: true }]])
  assert.equal((llamadas[2].pasos[0][1][0] as { personal: boolean }).personal, true)
  assert.equal(valor.listo, true)
  assert.match(valor.nota, /la nota no se pudo guardar/)
})

test('crear_contacto: revisa lo que llega antes de tocar la base', async () => {
  const sinBase = async (args: Record<string, unknown>, patron: RegExp) => {
    const h = contactos.find((x) => x.nombre === 'crear_contacto')!
    const { base, llamadas } = baseFalsa()
    await falla(h.correr(args as never, contextoFalso(base, { yo, personas: [yo, diego] })), patron)
    assert.equal(llamadas.length, 0)
  }
  await sinBase({ nombre: '   ' }, /Ponle un nombre al contacto/)
  await sinBase({ nombre: 'Ana', dato: 'ana@', canal: 'correo' }, /correo completo/)
  await sinBase({ nombre: 'Ana', dato: 'ana', canal: 'linkedin' }, /enlace completo/)
  await sinBase({ nombre: 'Ana', dato: 'cualquier cosa' }, /dime el canal/)
  await sinBase({ nombre: 'Ana', personal: true, responsable: 'p-diego' }, /personal es siempre tuyo/)
  await sinBase({ nombre: 'Ana', responsable: 'p-nadie' }, /responsable no está en Puente/)
})

test('cambiar_contacto: manda solo lo que cambió y devuelve el contacto', async () => {
  const { valor, llamadas } = await correr('cambiar_contacto', { contacto: 'c1', organizacion: '', etapa: 'respondio', responsable: 'p-diego' }, (l) =>
    tabla(l, 'contactos', 'select') ? [contacto()] : [contacto({ organizacion: null, etapa: 'respondio', responsable: 'p-diego', asignado_por: 'p-yo' })],
  )
  assert.deepEqual(llamadas[1].pasos, [
    ['update', [{ organizacion: null, responsable: 'p-diego', etapa: 'respondio' }]],
    ['eq', ['id', 'c1']],
    ['select', ['*']],
    ['single', []],
  ])
  assert.equal(valor.listo, true)
  assert.equal(valor.contacto.etapa, 'respondio')
  assert.equal(valor.contacto.responsable.nombre, 'Diego Soto')
  sinPrivado(valor)
})

test('cambiar_contacto: dato nuevo se revisa con el canal; sin dato, el canal se va', async () => {
  const responder = (l: Llamada) => (tabla(l, 'contactos', 'select') ? [contacto()] : [contacto()])
  const a = await correr('cambiar_contacto', { contacto: 'c1', dato: '+1 415 555 0100' }, responder)
  assert.deepEqual(a.llamadas[1].pasos[0], ['update', [{ canal: 'telefono', dato: '+1 415 555 0100' }]])
  const b = await correr('cambiar_contacto', { contacto: 'c1', dato: '' }, responder)
  assert.deepEqual(b.llamadas[1].pasos[0], ['update', [{ canal: null, dato: null }]])
  await falla(correr('cambiar_contacto', { contacto: 'c1', canal: 'correo' }, responder), /correo completo/)
})

test('cambiar_contacto: agendar la reunión no es cambiar la etapa; volver atrás sí', async () => {
  const responder = (etapa: Tables<'contactos'>['etapa']) => (l: Llamada) => (tabla(l, 'contactos', 'select') ? [contacto({ etapa })] : [contacto()])
  await falla(correr('cambiar_contacto', { contacto: 'c1', etapa: 'reunion_agendada' }, responder('respondio')), /créala con crear_evento y este contacto/)
  await falla(correr('cambiar_contacto', { contacto: 'c1', etapa: 'reunion_agendada' }, responder('descartado')), /créala con crear_evento y este contacto/)
  const atras = await correr('cambiar_contacto', { contacto: 'c1', etapa: 'reunion_agendada' }, responder('reunion_hecha'))
  assert.deepEqual(atras.llamadas[1].pasos[0], ['update', [{ etapa: 'reunion_agendada' }]])
})

test('cambiar_contacto: el próximo paso, con su día; sin paso no hay día', async () => {
  const con = (cambios: Partial<Tables<'contactos'>>) => (l: Llamada) => (tabla(l, 'contactos', 'select') ? [contacto(cambios)] : [contacto()])
  const manda = async (args: Record<string, unknown>, antes: Partial<Tables<'contactos'>> = {}) => (await correr('cambiar_contacto', { contacto: 'c1', ...args }, con(antes))).llamadas[1].pasos[0]
  const CON_PASO = { siguiente_paso: 'Mandarle la presentación', siguiente_fecha: '2027-01-15' }
  assert.deepEqual(await manda({ proximo_paso: ' Mandarle la presentación ', proximo_paso_para: '2027-01-15' }), ['update', [CON_PASO]])
  // Otro paso conserva el día; otro día, el paso; un día vacío lo deja sin día
  assert.deepEqual(await manda({ proximo_paso: 'Llamar' }, CON_PASO), ['update', [{ siguiente_paso: 'Llamar' }]])
  assert.deepEqual(await manda({ proximo_paso_para: '2027-01-18' }, CON_PASO), ['update', [{ siguiente_fecha: '2027-01-18' }]])
  assert.deepEqual(await manda({ proximo_paso_para: '' }, CON_PASO), ['update', [{ siguiente_fecha: null }]])
  // Sin paso se va también el día
  assert.deepEqual(await manda({ proximo_paso: '' }, CON_PASO), ['update', [{ siguiente_paso: null, siguiente_fecha: null }]])
  await falla(correr('cambiar_contacto', { contacto: 'c1', proximo_paso_para: '2027-01-15' }, con({})), /cuál es el próximo paso/)
  await falla(correr('cambiar_contacto', { contacto: 'c1', proximo_paso: 'Llamar', proximo_paso_para: '15 de enero' }, con({})), /El día del próximo paso tiene que ser un día como/)
  // Y se lee en el contacto
  const { valor } = await correr('ver_contactos', {}, (l) => (l.nombre === 'contactos' ? [contacto(CON_PASO)] : []))
  assert.equal(valor.contactos[0].proximo_paso, 'Mandarle la presentación')
  assert.equal(valor.contactos[0].proximo_paso_para, '2027-01-15')
})

test('cambiar_contacto: errores claros', async () => {
  const ya = (l: Llamada) => (tabla(l, 'contactos', 'select') ? [contacto()] : [contacto()])
  await falla(correr('cambiar_contacto', { contacto: 'c1', nombre: 'Ana Rojas', etapa: 'contactado' }, ya), /no hay nada que cambiar/)
  await falla(correr('cambiar_contacto', { contacto: 'c1', nombre: ' ' }, ya), /Ponle un nombre/)
  await falla(correr('cambiar_contacto', { contacto: 'nada' }, () => []), /No encontré ese contacto/)
  // Solo quien lo creó lo hace personal
  await falla(correr('cambiar_contacto', { contacto: 'c1', personal: true }, () => [contacto({ creado_por: 'p-diego' })]), /Solo quien creó el contacto/)
  await falla(correr('cambiar_contacto', { contacto: 'c1', responsable: 'p-nadie' }, ya), /responsable no está en Puente/)
})

test('cambiar_contacto: si la base dice que no, la persona lo lee', async () => {
  const h = contactos.find((x) => x.nombre === 'cambiar_contacto')!
  const { base } = baseFalsa((l) => (tabla(l, 'contactos', 'select') ? [contacto({ creado_por: 'p-diego', responsable: 'p-diego' })] : { error: { code: '42501', message: 'new row violates row-level security policy for table "contactos"' } }))
  await assert.rejects(h.correr({ contacto: 'c1', etapa: 'respondio' } as never, contextoFalso(base, { yo, personas: [yo, diego] })), (e: any) => e.code === '42501')
})

test('borrar_contacto: borra por id y avisa si no era suyo', async () => {
  const { valor, llamadas } = await correr('borrar_contacto', { contacto: 'c1' }, () => [{ id: 'c1' }])
  assert.deepEqual(llamadas[0].pasos, [['delete', []], ['eq', ['id', 'c1']], ['select', ['id']]])
  assert.deepEqual(valor, { listo: true })
  await falla(correr('borrar_contacto', { contacto: 'c1' }, () => []), /no lo creaste tú/)
})

test('escribir_nota_de_contacto: inserta la nota con id propio y la hora de ahora', async () => {
  const { valor, llamadas } = await correr('escribir_nota_de_contacto', { contacto: 'c1', texto: '  Quedamos en llamarnos ', personal: true }, () => [
    { id: 'n1', contacto: 'c1', autor: 'p-yo', texto: 'Quedamos en llamarnos', personal: true, creada_en: '2027-01-12T18:00:00Z' },
  ])
  assert.equal(llamadas[0].nombre, 'notas')
  const [metodo, [nota]] = llamadas[0].pasos[0] as [string, any[]]
  assert.equal(metodo, 'insert')
  assert.match(nota.id, /^[0-9a-f-]{36}$/)
  assert.deepEqual({ ...nota, id: undefined }, { id: undefined, contacto: 'c1', texto: 'Quedamos en llamarnos', personal: true, creada_en: '2027-01-12T18:00:00.000Z' })
  assert.deepEqual(llamadas[0].pasos.slice(1), [['select', ['*']], ['single', []]])
  assert.deepEqual(valor, {
    listo: true,
    nota: { id: 'n1', texto: 'Quedamos en llamarnos', autor: { id: 'p-yo', nombre: 'Josefa Pérez' }, personal: true, creada: '2027-01-12 10:00' },
  })
  await falla(correr('escribir_nota_de_contacto', { contacto: 'c1', texto: '   ' }), /nota está vacía/)
})

test('borrar_nota_de_contacto: borra por id solo si era mía', async () => {
  const { valor, llamadas } = await correr('borrar_nota_de_contacto', { nota: 'n1' }, () => [{ id: 'n1' }])
  assert.deepEqual(llamadas[0].pasos, [['delete', []], ['eq', ['id', 'n1']], ['select', ['id']]])
  assert.deepEqual(valor, { listo: true })
  await falla(correr('borrar_nota_de_contacto', { nota: 'n1' }, () => []), /no la escribiste tú/)
})
