import { useLayoutEffect, useRef, useState } from 'react'
import { Avatar } from '../../componentes/Avatar.tsx'
import { Atras, BotonPrincipal, CampoTexto, Etiqueta, Hoja, TituloHoja } from '../../componentes/Controles.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import { SinConexion } from '../../componentes/SinConexion.tsx'
import { useConectado } from '../../datos/conexion.ts'
import { usePersonas, type Persona } from '../../datos/consultas.ts'
import { asistentesDe, enlaceMapa, useAsistentes, useEventos, type Evento } from '../../datos/eventos.ts'
import { conMayuscula, diaEn, diaLargo, hora } from '../../datos/fechas.ts'
import { teTocaElTema, useInteresados } from '../../datos/intereses.ts'
import { guardarSede, useSedes, type Sede } from '../../datos/mapaEventos.ts'
import { nombreCompleto } from '../../datos/nombres.ts'
import { sinMovimiento } from '../../movimiento/index.ts'
import { useTextos } from '../../textos.ts'
import { lugarYCiudad, mover, semanaDe } from './AgendaDatos.ts'
import { ANCHO, leerPunto, proyectar, ubicar, type Alfiler, type Cuadro, type Punto } from './MapaDatos.ts'
import { tierraBahia } from './tierraBahia.ts'
import { VistaFranja } from './VistaFranja.tsx'
import marco from './Agenda.module.css'
import estilos from './MapaDelDia.module.css'

// Con el mapa entero van las ciudades grandes; al acercarse aparecen las demás ("desde" cuántas veces más cerca)
const CIUDADES: (Punto & { nombre: string; desde: number })[] = [
  { nombre: 'San Francisco', latitud: 37.775, longitud: -122.42, desde: 1 },
  { nombre: 'Oakland', latitud: 37.804, longitud: -122.27, desde: 1 },
  { nombre: 'San Mateo', latitud: 37.56, longitud: -122.32, desde: 1 },
  { nombre: 'Fremont', latitud: 37.55, longitud: -121.97, desde: 1 },
  { nombre: 'Palo Alto', latitud: 37.444, longitud: -122.15, desde: 1 },
  { nombre: 'San José', latitud: 37.34, longitud: -121.88, desde: 1 },
  { nombre: 'Berkeley', latitud: 37.872, longitud: -122.27, desde: 1.4 },
  { nombre: 'Mountain View', latitud: 37.387, longitud: -122.083, desde: 1.8 },
  { nombre: 'Cupertino', latitud: 37.323, longitud: -122.032, desde: 1.8 },
]
// Desde este ancho, en píxeles, los alfileres llevan las fotos de quienes van
const CON_FOTOS = 480
// Cuántas fotos caben en un alfiler y en una fila; las demás, "+3"
const EN_ALFILER = 3
const EN_FILA = 7

type Entrada = { evento: Evento; van: Persona[]; sede?: Sede }
type Props = { dia: string; hoy: string; yo: Persona; computador: boolean; onDia: (dia: string) => void; onAbrir: (evento: Evento) => void; onVolver: () => void }

// El mapa del día: dónde es cada evento y quiénes van. Cada lugar lleva un número, el mismo de su evento en la lista;
// al tocarlo se marca el evento. No dice dónde está nadie en ese momento ni muestra calendarios de Google.
// Quien organiza (o administra) ubica el evento con las coordenadas que copia de Google Maps.
export function MapaDelDia({ dia, hoy, yo, computador, onDia, onAbrir, onVolver }: Props) {
  const textos = useTextos()
  const t = textos.mapaDia
  const tv = textos.agenda.vista
  const eventos = useEventos()
  const { data: asistentes } = useAsistentes()
  const { data: personas } = usePersonas()
  const { data: interesados } = useInteresados()
  const sedes = useSedes(yo.id)
  // Los eventos del alfiler tocado
  const [marcados, setMarcados] = useState<string[]>([])
  const [ubicando, setUbicando] = useState<Entrada | null>(null)
  // De qué ancho se ve el mapa: con eso se juntan los alfileres y se miden las letras
  const caja = useRef<HTMLElement>(null)
  const [px, setPx] = useState(350)
  useLayoutEffect(() => {
    const elemento = caja.current
    if (!elemento) return
    const medir = () => {
      if (elemento.clientWidth > 0) setPx(elemento.clientWidth)
    }
    medir()
    const observador = new ResizeObserver(medir)
    observador.observe(elemento)
    return () => observador.disconnect()
  }, [computador])

  const puedeUbicar = (evento: Evento) => evento.organizador === yo.id || yo.administra
  const porId = new Map((personas ?? []).map((p) => [p.id, p]))
  const suSede = new Map((sedes.data ?? []).map((s) => [s.evento, s]))
  const entradas: Entrada[] = (eventos.data ?? [])
    .filter((evento) => diaEn(evento.inicio) === dia)
    .sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio))
    .map((evento) => ({
      evento,
      van: asistentesDe(evento.id, asistentes ?? []).van.flatMap((a) => porId.get(a.persona) ?? []),
      sede: suSede.get(evento.id),
    }))
    // Como en la base: dónde es un evento cerrado, o que todavía es solo para un grupo, lo ven los que van y quien lo ubica
    .filter(({ evento, van }) => puedeUbicar(evento) || van.some((p) => p.id === yo.id) || (evento.modo !== 'cerrado' && teTocaElTema(evento, interesados ?? [], yo.id)))

  const { cuadro, alfileres } = ubicar(entradas.flatMap(({ sede }) => sede ?? []), px)
  const numeros = new Map(alfileres.flatMap((a, i) => a.eventos.map((id) => [id, i + 1] as const)))
  const marcar = (ids: string[]) => {
    const otros = ids.some((id) => marcados.includes(id)) ? [] : ids
    setMarcados(otros)
    if (otros.length > 0) document.getElementById(`mapa-evento-${otros[0]}`)?.scrollIntoView({ block: 'nearest', behavior: sinMovimiento() ? 'auto' : 'smooth' })
  }
  const irA = (otro: string) => {
    setMarcados([])
    onDia(otro)
  }

  const mapa = (
    <section ref={caja} aria-label={t.mapa} className={estilos.mapa}>
      <Bahia cuadro={cuadro} alfileres={alfileres} px={cuadro.ancho / px} />
      {alfileres.map(({ x, y, eventos: ids }, i) => {
        const suyas = entradas.filter(({ evento }) => ids.includes(evento.id))
        const van = [...new Map(suyas.flatMap((e) => e.van).map((p) => [p.id, p])).values()]
        return (
          <button
            key={ids.join()}
            type="button"
            className={estilos.alfiler}
            style={{ left: `${((x - cuadro.x) / cuadro.ancho) * 100}%`, top: `${((y - cuadro.y) / cuadro.alto) * 100}%` }}
            aria-label={`${i + 1}. ${textos.y(suyas.map(({ evento }) => evento.titulo))}`}
            aria-pressed={ids.some((id) => marcados.includes(id))}
            onClick={() => marcar(ids)}
          >
            <Numero n={i + 1} />
            {px >= CON_FOTOS && van.length > 0 && (
              <span className={estilos.fotosAlfiler} aria-hidden="true">
                <Fotos personas={van} caben={EN_ALFILER} medida={22} />
              </span>
            )}
          </button>
        )
      })}
    </section>
  )

  const fallo = (texto: string, reintentar: () => unknown) => (
    <div className={marco.fallo}>
      <p>{texto}</p>
      <button type="button" className={marco.reintentar} onClick={() => void reintentar()}>
        {tv.reintentar}
      </button>
    </div>
  )
  const lista =
    eventos.isError && !eventos.data ? (
      fallo(tv.noSeCargo, eventos.refetch)
    ) : !eventos.data ? null : (
      <>
        {sedes.isError && !sedes.data && fallo(t.noSeCargo, sedes.refetch)}
        {entradas.length === 0 && <p className={estilos.vacio}>{tv.sinEventos.dia}</p>}
        <ul className={estilos.lista}>
          {entradas.map((entrada) => {
            const { evento, van, sede } = entrada
            const n = numeros.get(evento.id)
            const donde = lugarYCiudad(evento)
            return (
              <li key={evento.id} id={`mapa-evento-${evento.id}`} className={estilos.fila} data-marcado={marcados.includes(evento.id) || undefined}>
                <button type="button" className={estilos.evento} onClick={() => onAbrir(evento)}>
                  <Numero n={n} />
                  <span className={estilos.texto}>
                    <span className={estilos.nombre}>{evento.titulo}</span>
                    <span className={estilos.detalle}>{donde ? `${hora(evento.inicio)}, ${donde}` : hora(evento.inicio)}</span>
                    {van.length > 0 && (
                      <span className={estilos.fotos} role="img" aria-label={textos.agenda.evento.vanLista(textos.y(van.map(nombreCompleto)), van.length)}>
                        <Fotos personas={van} caben={EN_FILA} medida={26} />
                      </span>
                    )}
                  </span>
                </button>
                {/* Hasta que llegan las ubicaciones no se dice que falta la suya */}
                {sedes.data && !n && (sede || !puedeUbicar(evento)) && <p className={estilos.sinLugar}>{sede ? t.fuera : t.sinUbicar}</p>}
                {sedes.data && puedeUbicar(evento) && (
                  <button type="button" className={estilos.ubicar} data-falta={!sede || undefined} aria-haspopup="dialog" onClick={() => setUbicando(entrada)}>
                    {sede ? t.cambiar : t.ubicar}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </>
    )

  const hoja = <HojaUbicar entrada={ubicando} yo={yo.id} computador={computador} onCerrar={() => setUbicando(null)} />
  const semana = semanaDe(dia)
  const atras = <Atras texto={textos.agenda.titulo} onClick={onVolver} />

  if (computador) {
    const flecha = (paso: number) => (
      <button type="button" className={marco.flecha} aria-label={paso < 0 ? tv.anterior.dia : tv.siguiente.dia} onClick={() => irA(mover('dia', dia, paso))}>
        <Icono nombre={paso < 0 ? 'izquierda' : 'derecha'} medida={20} trazo={2} />
      </button>
    )
    return (
      <div className={marco.pc}>
        <header className={`${marco.cabeceraPc} ${estilos.cabeceraPc}`}>
          {atras}
          <div className={marco.titularPc}>
            <h1 className={marco.titulo}>{t.titulo}</h1>
            <div className={marco.navegarPc}>
              {flecha(-1)}
              {flecha(1)}
              <span className={marco.periodoPc} aria-live="polite">
                {conMayuscula(diaLargo(dia))}
              </span>
            </div>
            <SinConexion sobrePanel />
          </div>
        </header>
        <div className={marco.cuerpoPc}>
          <div className={marco.columnasPc}>
            <div className={marco.vistaPc}>
              <VistaFranja dias={semana} elegido={dia} hoy={hoy} computador onElegir={irA} />
              {mapa}
            </div>
            <div className={marco.lado}>{lista}</div>
          </div>
        </div>
        {hoja}
      </div>
    )
  }
  return (
    <div className={marco.celular}>
      <div className={`${marco.cabecera} ${estilos.cabecera}`}>
        <div className={estilos.arriba}>
          {atras}
          <SinConexion sobrePanel />
        </div>
        <h1 className={marco.titulo}>{t.titulo}</h1>
        <VistaFranja dias={semana} elegido={dia} hoy={hoy} computador={false} onElegir={irA} onSemana={(paso) => irA(mover('semana', dia, paso))} />
      </div>
      {mapa}
      {lista}
      {hoja}
    </div>
  )
}

// El número de un lugar, en una tuerca; sin ubicación, la tuerca va vacía
function Numero({ n }: { n?: number }) {
  return (
    <span className={estilos.numero} data-vacio={!n || undefined}>
      <svg viewBox="-4 -4 112 98" aria-hidden="true">
        <path d="M26 0H78L104 45L78 90H26L0 45Z" />
      </svg>
      {n}
    </span>
  )
}

function Fotos({ personas, caben, medida }: { personas: Persona[]; caben: number; medida: number }) {
  return (
    <>
      {personas.slice(0, caben).map((p) => (
        <Avatar key={p.id} persona={p} medida={medida} />
      ))}
      {personas.length > caben && <span className={estilos.mas}>+{personas.length - caben}</span>}
    </>
  )
}

// La costa y las ciudades. "px" es cuánto mide un píxel en el dibujo: al acercarse, letras y puntos se ven del mismo porte.
function Bahia({ cuadro, alfileres, px }: { cuadro: Cuadro; alfileres: Alfiler[]; px: number }) {
  const { x, y, ancho, alto } = cuadro
  return (
    <svg className={estilos.bahia} viewBox={`${x} ${y} ${ancho} ${alto}`} aria-hidden="true">
      {tierraBahia.map((d) => (
        <path key={d} d={d} fillRule="evenodd" className={estilos.tierra} strokeWidth={1.5 * px} />
      ))}
      {CIUDADES.filter((c) => c.desde <= ANCHO / ancho).map((c) => {
        const p = proyectar(c)
        if (p.x < x || p.x > x + ancho || p.y < y || p.y > y + alto) return null
        // Con un alfiler encima, el nombre va sobre el alfiler; cerca de la orilla derecha, al otro lado del punto
        const tapa = alfileres.find((a) => Math.abs(a.y - p.y) < 22 * px && a.x - p.x < 90 * px && p.x - a.x < 22 * px)
        const alReves = p.x > x + ancho * 0.78
        return (
          <g key={c.nombre} className={estilos.ciudad}>
            <circle cx={p.x} cy={p.y} r={2.5 * px} />
            <text x={tapa ? tapa.x : p.x + (alReves ? -6 : 6) * px} y={tapa ? tapa.y - 22 * px : p.y + 4 * px} textAnchor={tapa ? 'middle' : alReves ? 'end' : 'start'} fontSize={12 * px} strokeWidth={3 * px}>
              {c.nombre}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

// Ubicar un evento: se busca en Google Maps, se copian las coordenadas y se pegan aquí (también sirve el enlace largo)
function HojaUbicar({ entrada, yo, computador, onCerrar }: { entrada: Entrada | null; yo: string; computador: boolean; onCerrar: () => void }) {
  const textos = useTextos()
  const t = textos.mapaDia
  const sinRed = !useConectado()
  const [texto, setTexto] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  // Al abrirse parte con lo que tiene ese evento
  const [abierta, setAbierta] = useState<string | null>(null)
  const id = entrada?.evento.id ?? null
  if (id !== abierta) {
    setAbierta(id)
    if (entrada) {
      setTexto(entrada.sede ? `${entrada.sede.latitud}, ${entrada.sede.longitud}` : '')
      setError(null)
    }
  }
  const titulo = entrada?.sede ? t.cambiar : t.ubicar
  const guardar = async (punto: Punto | null) => {
    if (!entrada || ocupado || sinRed) return
    setOcupado(true)
    try {
      await guardarSede(yo, entrada.evento.id, punto)
      onCerrar()
    } catch {
      setError(textos.noSeGuardo)
    }
    setOcupado(false)
  }
  const enviar = () => {
    const punto = leerPunto(texto)
    if (punto === 'corto') setError(t.enlaceCorto)
    else if (!punto) setError(t.sinCoordenadas)
    else void guardar(punto)
  }
  return (
    <Hoja abierta={entrada !== null} etiqueta={titulo} onCerrar={onCerrar}>
      <TituloHoja>{titulo}</TituloHoja>
      {entrada && (
        <form
          className={estilos.formulario}
          onSubmit={(e) => {
            e.preventDefault()
            enviar()
          }}
        >
          <a className={estilos.buscar} href={enlaceMapa([entrada.evento.lugar, entrada.evento.direccion].filter(Boolean).join(', ') || entrada.evento.titulo)} target="_blank" rel="noopener noreferrer">
            <Icono nombre="compartir" medida={20} trazo={2.25} />
            {t.buscar}
          </a>
          <p className={estilos.como}>{computador ? t.comoComputador : t.comoCelular}</p>
          <Etiqueta texto={t.punto} para="mapa-punto" />
          <CampoTexto
            id="mapa-punto"
            valor={texto}
            onCambio={(valor) => {
              setTexto(valor)
              setError(null)
            }}
            error={error}
            placeholder="37.422, -122.084"
            autoComplete="off"
          />
          <div className={estilos.guardar}>
            <BotonPrincipal apagado={sinRed} ocupado={ocupado} onClick={enviar}>
              {textos.guardar}
            </BotonPrincipal>
          </div>
          {entrada.sede && (
            <button type="button" className={estilos.quitar} aria-disabled={ocupado || sinRed} onClick={() => void guardar(null)}>
              {t.quitar}
            </button>
          )}
        </form>
      )}
    </Hoja>
  )
}
