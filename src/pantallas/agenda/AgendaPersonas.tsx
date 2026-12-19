import type { CSSProperties } from 'react'
import type { Persona } from '../../datos/consultas.ts'
import { CHILE, estadia, hora, momento } from '../../datos/fechas.ts'
import { primerNombre } from '../../datos/nombres.ts'
import { useTextos } from '../../textos.ts'
import type { Pieza } from './AgendaDatos.ts'
import estilos from './AgendaPersonas.module.css'

// La rejilla va de 8 a 20, con marcas cada 2 horas
const DESDE = 8 * 60
const HASTA = 20 * 60
const MARCAS = [8, 10, 12, 14, 16, 18, 20]

type Props = {
  dia: string
  hoy: string
  ahora: string
  chile: boolean
  computador: boolean
  yo: string
  // Los que siguen en Puente, con "Tú" primero
  personas: Persona[]
  // Lo de cada uno ese día (piezasDe)
  piezasDe: (persona: string) => Pieza[]
  // En el computador, la fila elegida (su día va en el panel de al lado)
  elegida?: string
  onElegir: (persona: string) => void
}

// Qué tan a la derecha va un minuto del día en la rejilla, de 0 a 1
const x = (minutos: number) => (Math.min(Math.max(minutos, DESDE), HASTA) - DESDE) / (HASTA - DESDE)

// La vista «Personas»: una fila por persona con lo de ese día. Blanco, los eventos a los que va; rayado, lo ocupado.
// Quien no ha entrado dice «Sin entrar» y quien no está allá ese día, su estadía. Cada fila abre el día de esa persona.
export function AgendaPersonas({ dia, hoy, ahora, chile, computador, yo, personas, piezasDe, elegida, onElegir }: Props) {
  const textos = useTextos()
  const tp = textos.agenda.personas
  const [ahoraH, ahoraM] = hora(ahora).split(':').map(Number)
  const ahoraMin = ahoraH * 60 + ahoraM
  const conAhora = dia === hoy && ahoraMin >= DESDE && ahoraMin <= HASTA
  // La hora de Chile de cada marca, ese día
  const enChile = (h: number) => Number(hora(momento(dia, `${String(h).padStart(2, '0')}:00`), CHILE).slice(0, 2))

  const filas = personas.map((p) => {
    const nombre = p.id === yo ? tp.tu : primerNombre(p)
    // Sin entrar o sin estar allá ese día, la fila lo dice en vez de mostrar bloques
    const fuera = !p.entro_en ? tp.sinEntrar : p.llega && p.vuelve && (dia < p.llega || dia > p.vuelve) ? estadia(p.llega, p.vuelve, dia) : null
    const aviso = fuera === null ? null : typeof fuera === 'string' ? fuera : fuera.tipo === 'sinFechas' ? null : fuera.texto
    const piezas = aviso ? [] : piezasDe(p.id).filter((q) => q.hasta > DESDE && q.desde < HASTA)
    const eventos = piezas.filter((q) => q.tipo === 'evento').length
    const etiqueta = `${nombre}, ${aviso ?? tp.resumen(eventos, piezas.length - eventos)}`
    return (
      <li key={p.id}>
        <button
          type="button"
          className={estilos.fila}
          aria-label={etiqueta}
          aria-pressed={computador ? elegida === p.id : undefined}
          data-yo={p.id === yo}
          onClick={() => onElegir(p.id)}
        >
          <span className={estilos.nombre}>{nombre}</span>
          <span className={estilos.pista} data-fuera={aviso !== null}>
            {aviso && <span className={estilos.fuera}>{aviso}</span>}
            {piezas.map((q) => {
              const lugar: CSSProperties = { left: `${x(q.desde) * 100}%`, width: `max(${(x(q.hasta) - x(q.desde)) * 100}%, 6px)` }
              return <span key={q.id} className={estilos.bloque} data-tipo={q.tipo} data-pasada={q.pasada} style={lugar} />
            })}
          </span>
        </button>
      </li>
    )
  })

  return (
    <div className={computador ? estilos.personasPc : estilos.personas}>
      <div className={estilos.rejilla}>
        <div className={estilos.marcas} aria-hidden="true">
          {MARCAS.map((h) => (
            <span key={h} className={estilos.marca} style={{ left: `${x(h * 60) * 100}%` }}>
              {h}
              {chile && <span className={estilos.marcaChile}>{enChile(h)}</span>}
            </span>
          ))}
        </div>
        <ul className={estilos.filas}>{filas}</ul>
        {conAhora && (
          <span className={estilos.ahora} aria-hidden="true" style={{ '--x': x(ahoraMin) } as CSSProperties}>
            <span className={estilos.ahoraRaya} />
          </span>
        )}
      </div>
      <div className={estilos.leyenda} aria-hidden="true">
        <span>
          <span className={estilos.marcaEvento} />
          {tp.evento}
        </span>
        <span>
          <span className={estilos.marcaOcupado} />
          {tp.ocupado}
        </span>
      </div>
    </div>
  )
}
