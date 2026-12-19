import { useRef, useState, type ReactNode } from 'react'
import { Icono } from '../../componentes/Icono.tsx'
import { useConectado } from '../../datos/conexion.ts'
import type { Evento, Ocupado } from '../../datos/eventos.ts'
import { CHILE, conMayuscula, hora } from '../../datos/fechas.ts'
import { useFlip } from '../../movimiento/index.ts'
import { useTextos } from '../../textos.ts'
import { ciudad, esDeTodoElDia, lugarYCiudad, type Pieza, type PiezaEvento, type PiezaOcupado } from './AgendaDatos.ts'
import { AgendaRato } from './AgendaRato.tsx'
import estilos from './AgendaDia.module.css'

type Props = {
  dia: string
  piezas: Pieza[]
  computador: boolean
  chile: boolean
  hoy: string
  ahora: string
  soloVoy: boolean
  nombres: Map<string, string>
  // Los nombres de los temas, para «Primero para los de IA»
  temas: Map<string, string>
  elegido?: string
  pendiente?: string | null
  onAbrir: (evento: Evento) => void
  onIr?: (pieza: PiezaEvento) => void
  onNuevo?: () => void
  // El candado de lo tuyo: cambia «Privado» (y "privando" es el cambio que va en camino, para mostrarlo ya)
  onPrivado?: (pieza: PiezaOcupado) => void
  privando?: { ref: string; privado: boolean } | null
  // Lo que dice un día sin nada (la agenda de otra persona); por omisión, «Libre»
  vacio?: string
}

// El candado: abierto con borde, el grupo ve el título; relleno y cerrado, «Privado»
function Candado({ privado, apagado, onClick }: { privado: boolean; apagado: boolean; onClick: () => void }) {
  const t = useTextos().agenda.privado
  return (
    <button type="button" role="switch" aria-checked={privado} aria-label={t.privado} aria-disabled={apagado} className={estilos.candado} onClick={onClick}>
      <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d={privado ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.75-1.4'} />
        <path d="M12 15.5v1.5" />
      </svg>
    </button>
  )
}

// Asientos chicos: los tomados llenos y los libres huecos (solo si caben)
function Asientos({ tomados, total }: { tomados: number; total: number }) {
  if (total > 12) return null
  return (
    <span aria-hidden="true" className={estilos.asientos}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={estilos.asiento} data-libre={i >= tomados} />
      ))}
    </span>
  )
}

// El día como línea de estaciones, igual que Hoy: lo que pasó en gris, "ahora" y lo que sigue.
// Un evento se abre en su boleto; un rato ocupado tuyo, en su hoja. Lo tuyo ocupado lleva el candado «Privado».
export function AgendaDia({ dia, piezas, computador, chile, hoy, ahora, soloVoy, nombres, temas, elegido, pendiente, onAbrir, onIr, onNuevo, onPrivado, privando, vacio }: Props) {
  const textos = useTextos()
  const tv = textos.agenda.vista
  const tc = textos.grupos.comun
  // Sin señal, "Tomar cupo" y "Voy" quedan apagados (la ficha de arriba dice por qué)
  const sinRed = !useConectado()
  const [rato, setRato] = useState<Ocupado | null>(null)
  // Al pasar de "Todo" a "A los que voy", lo que queda se desliza a su lugar
  const lista = useRef<HTMLOListElement>(null)
  useFlip(lista)
  // La hoja va también con el día vacío: así queda el aviso al borrar lo último del día
  const hoja = <AgendaRato rato={rato && piezas.some((p) => p.id === rato.id) ? rato : null} computador={computador} onCerrar={() => setRato(null)} />
  if (piezas.length === 0)
    return (
      <>
        <p className={computador ? estilos.vacioPc : estilos.vacio}>{vacio ?? (soloVoy ? tv.noVasNada : tv.libre)}</p>
        {!soloVoy && onNuevo && (
          <button type="button" className={computador ? estilos.crearPc : estilos.crear} onClick={onNuevo}>
            <Icono nombre="mas" medida={16} trazo={2.25} />
            {tv.crearEseDia}
          </button>
        )}
        {hoja}
      </>
    )

  const ahoraMs = Date.parse(ahora)
  // "ahora" va después de lo que ya empezó; solo hoy
  const corte = piezas.filter((p) => Date.parse(p.inicio) <= ahoraMs).length
  const conAhora = dia === hoy
  const tramo = (k: number, arriba: boolean) => {
    const hayAlgo = arriba ? k > 0 || (conAhora && corte === 0) : k < piezas.length - 1 || (conAhora && corte === piezas.length)
    if (!hayAlgo) return 'no'
    return k < corte ? 'gris' : 'tinta'
  }
  const quienes = (ids: string[]) => {
    const van = ids.map((id) => nombres.get(id)).filter((n): n is string => Boolean(n))
    return textos.y(van.length > 3 ? [...van.slice(0, 2), tv.yMas(van.length - 2)] : van)
  }

  const lugar = (p: Pieza) => {
    // Lo de «Mis calendarios» lo ves solo tú: lo dice aquí, en vez del candado
    if (p.tipo === 'ocupado' && p.origen === 'solo_tu') return esDeTodoElDia(p) ? textos.agenda.misCalendarios.soloTu : `${conMayuscula(tv.hasta(hora(p.fin)))}. ${textos.agenda.misCalendarios.soloTu}`
    const hasta = tv.hasta(hora(p.fin))
    if (computador) return (p.tipo === 'evento' && lugarYCiudad(p.evento)) || conMayuscula(hasta)
    const donde = p.tipo === 'evento' ? (ciudad(p.evento.direccion) ?? p.evento.lugar) : null
    return donde ? `${donde}, ${hasta}` : conMayuscula(hasta)
  }

  // Un evento que todavía es solo para los de un tema: si no es tuyo, no hay con qué sumarse y la línea dice por qué
  const sinTema = (p: PiezaEvento) => p.tema !== null && !p.teToca && (p.estado === 'tomar' || p.estado === 'voy' || p.estado === 'lleno')
  const delTema = (p: PiezaEvento) => (p.tema !== null && !p.pasada ? temas.get(p.tema) : undefined)
  const lineaTema = (p: PiezaEvento): ReactNode => {
    const tema = delTema(p)
    if (!tema || p.estado === 'vas' || p.estado === 'afuera') return null
    return (
      <>
        <Icono nombre="grupo" medida={15} trazo={2} />
        {sinTema(p) ? tc.soloParaLosDe(tema) : tc.primeroPara(tema)}
      </>
    )
  }

  // Lo tuyo lleva el candado; lo privado en Google (que Puente no puede cambiar) se ve cerrado
  const candado = (p: PiezaOcupado) => {
    if (!p.propio || !p.ref || !onPrivado) return null
    const privado = !p.cambiable || (privando?.ref === p.ref ? privando.privado : p.privado)
    return (
      <Candado
        privado={privado}
        apagado={sinRed}
        onClick={() => {
          if (!sinRed) onPrivado(p)
        }}
      />
    )
  }

  // Celular: el estado a la derecha; "Tomar cupo" y "Voy" se hacen ahí mismo
  const derecha = (p: Pieza) => {
    if (p.tipo === 'ocupado') return candado(p)
    if (p.pasada || p.estado === 'cerrada' || sinTema(p)) return null
    if (p.estado === 'vas')
      return (
        <span className={estilos.vas}>
          <Icono nombre="check" medida={16} trazo={2.5} />
          {tv.estados.vas}
        </span>
      )
    if (p.estado === 'tomar' || p.estado === 'voy') {
      const texto = tv.estados[p.estado]
      return (
        <button
          type="button"
          className={estilos.accion}
          aria-label={`${texto}: ${p.titulo}`}
          aria-disabled={Boolean(pendiente) || sinRed}
          onClick={() => {
            if (!pendiente && !sinRed) onIr?.(p)
          }}
        >
          {texto}
        </button>
      )
    }
    return <span className={estilos.estado}>{tv.estados[p.estado]}</span>
  }
  const extra = (p: Pieza) => {
    if (p.tipo === 'ocupado' || p.pasada || sinTema(p)) return null
    if (p.estado === 'cerrada')
      return (
        <>
          <Icono nombre="candado" medida={15} trazo={2} />
          {p.van.length > 0 ? tv.cerrada(quienes(p.van), p.van.length > 1) : tv.estados.cerrada}
        </>
      )
    if (p.estado === 'tomar' && p.evento.cupos !== null)
      return (
        <>
          <Asientos tomados={p.van.length} total={p.evento.cupos} />
          {tv.cupos(p.evento.cupos - p.van.length, p.evento.cupos)}
        </>
      )
    if (p.estado === 'voy')
      return (
        <>
          <Icono nombre="grupo" medida={15} trazo={2} />
          {tv.paraTodos(p.van.length)}
        </>
      )
    return null
  }

  // Computador: toda la fila elige el evento (o abre el rato) y el estado va como texto
  const chip = (p: Pieza) => {
    if (p.tipo === 'ocupado' || sinTema(p)) return null
    const texto = tv.estados[p.estado]
    const tipo = p.estado === 'vas' ? 'vas' : (p.estado === 'tomar' || p.estado === 'voy') && !sinRed ? 'accion' : 'apagado'
    return (
      <span className={estilos.chip} data-tipo={tipo}>
        {tipo === 'vas' && <Icono nombre="check" medida={16} trazo={2.5} />}
        {texto}
      </span>
    )
  }

  // Lo ocupado va con la tuerca rayada
  const tuerca = (p: Pieza) => (p.tipo === 'evento' && p.proxima ? 'proxima' : p.pasada ? 'pasada' : p.tipo === 'ocupado' ? 'ocupado' : p.mio ? 'mia' : 'ajena')
  // Solo tus ratos de Puente se abren (en su hoja); lo de Google y lo de los demás no
  const seAbre = (p: Pieza) => p.tipo === 'evento' || p.ocupado !== null
  const abrir = (p: Pieza) => (p.tipo === 'evento' ? onAbrir(p.evento) : p.ocupado && setRato(p.ocupado))
  const aria = (p: Pieza) => (p.tipo === 'ocupado' ? { 'aria-label': textos.agenda.rato.ocupadoDe(p.titulo, hora(p.inicio), hora(p.fin)), 'aria-haspopup': 'dialog' as const } : {})

  const filas = piezas.map((p, k) => {
    const via = (
      <span className={estilos.via} aria-hidden="true">
        <span className={estilos.arriba} data-tramo={tramo(k, true)} />
        <span className={estilos.abajo} data-tramo={tramo(k, false)} />
        <span className={estilos.tuerca}>
          <span className={estilos.hueco} />
        </span>
      </span>
    )
    const horas = (
      <span className={estilos.hora}>
        {esDeTodoElDia(p) ? <span className={estilos.todoElDia}>{tv.todoElDia}</span> : <span className={estilos.horaGrande}>{hora(p.inicio)}</span>}
        {chile && !esDeTodoElDia(p) && <span className={estilos.horaChile}>{hora(p.inicio, CHILE)}</span>}
      </span>
    )
    const comun = { 'data-tuerca': tuerca(p), 'data-pasada': p.pasada }

    if (computador) {
      const contenido = (
        <>
          {horas}
          {via}
          <span className={estilos.texto}>
            <span className={estilos.nombre}>{p.titulo}</span>
            <span className={estilos.lugar}>{lugar(p)}</span>
            {p.tipo === 'evento' && lineaTema(p) && <span className={`${estilos.lugar} ${estilos.temaPc}`}>{lineaTema(p)}</span>}
          </span>
          {chip(p)}
        </>
      )
      // El candado va al lado de la fila (un botón no puede ir dentro de otro)
      const conCandado = p.tipo === 'ocupado' ? candado(p) : null
      return (
        <li key={p.id} data-flip={p.id} className={conCandado ? estilos.conCandadoPc : undefined}>
          {seAbre(p) ? (
            <button type="button" className={estilos.filaPc} aria-pressed={p.tipo === 'evento' ? elegido === p.id : undefined} onClick={() => abrir(p)} {...aria(p)} {...comun}>
              {contenido}
            </button>
          ) : (
            <div className={estilos.filaPc} {...comun}>
              {contenido}
            </div>
          )}
          {conCandado}
        </li>
      )
    }

    const debajo = extra(p)
    const tema = p.tipo === 'evento' ? lineaTema(p) : null
    return (
      <li key={p.id} className={estilos.fila} data-flip={p.id} {...comun}>
        {horas}
        {via}
        <div className={estilos.texto}>
          <div className={estilos.renglon}>
            {seAbre(p) ? (
              <button type="button" className={estilos.nombre} onClick={() => abrir(p)} {...aria(p)}>
                {p.titulo}
              </button>
            ) : (
              <span className={estilos.nombre}>{p.titulo}</span>
            )}
            {derecha(p)}
          </div>
          {!p.pasada && <div className={estilos.lugar}>{lugar(p)}</div>}
          {tema && <div className={estilos.extra}>{tema}</div>}
          {debajo && <div className={estilos.extra}>{debajo}</div>}
        </div>
      </li>
    )
  })

  if (conAhora)
    filas.splice(
      corte,
      0,
      <li key="ahora" className={estilos.ahora}>
        <span className={estilos.ahoraHora}>{hora(ahora)}</span>
        <span className={estilos.ahoraVia} aria-hidden="true">
          {corte > 0 && <span className={estilos.mitadArriba} />}
          {corte < piezas.length && <span className={estilos.mitadAbajo} />}
          <span className={estilos.raya} />
        </span>
        <span className={estilos.ahoraTexto}>{tv.ahora}</span>
      </li>,
    )

  return (
    <>
      <ol ref={lista} className={computador ? estilos.listaPc : estilos.lista}>{filas}</ol>
      {hoja}
    </>
  )
}
