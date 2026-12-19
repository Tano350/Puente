import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { ConPastilla } from '../../componentes/ConPastilla.tsx'
import { Aviso } from '../../componentes/Controles.tsx'
import { FiltroUno, type Opcion } from '../../componentes/ElegirUno.tsx'
import { Ficha } from '../../componentes/Ficha.tsx'
import { InterruptorHoraDeChile, useHoraDeChile } from '../../componentes/HoraDeChile.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import { SinConexion } from '../../componentes/SinConexion.tsx'
import { useAviso } from '../../componentes/useAviso.ts'
import { useEsComputador } from '../../componentes/useEsComputador.ts'
import { marcarPrivadoGoogle, useAgendas } from '../../datos/agendas.ts'
import type { TablesUpdate } from '../../datos/base.ts'
import { consultas, usePersonas } from '../../datos/consultas.ts'
import { cambiarContacto, useContactos, type Contacto } from '../../datos/contactos.ts'
import { borrarEvento, cambiarEvento, ErrorDeEvento, ir as irAlEvento, marcarRatoPrivado, noIr, useAsistentes, useEventos, useOcupados, type Evento } from '../../datos/eventos.ts'
import { conMayuscula, diaEn, diaLargo, rango } from '../../datos/fechas.ts'
import { useViaje } from '../../datos/grupo.ts'
import { useInteresados, useTemas } from '../../datos/intereses.ts'
import { motivoDe, useBloquesMios, useMisCalendarios } from '../../datos/misCalendarios.ts'
import { nombreCompleto, primerNombre } from '../../datos/nombres.ts'
import { useSesion } from '../../datos/sesion.tsx'
import { useTextos } from '../../textos.ts'
import { armarPiezas, deLosQueVoy, diaInicial, diasDe, mover, ordenar, piezasDe, piezaSoloTuya, porDia, rangoAgendas, semanaDe, tituloMes, useAhora, type Pieza, type PiezaEvento, type PiezaOcupado, type Vista } from './AgendaDatos.ts'
import { AgendaDia } from './AgendaDia.tsx'
import { AgendaMes } from './AgendaMes.tsx'
import { AgendaPersona } from './AgendaPersona.tsx'
import { AgendaPersonas } from './AgendaPersonas.tsx'
import { AgendaSemana } from './AgendaSemana.tsx'
import { AvisoAgenda } from './AvisoAgenda.tsx'
import { AvisoCalendario } from './AvisoCalendario.tsx'
import { CrearEvento } from './CrearEvento.tsx'
import { DetalleEvento } from './DetalleEvento.tsx'
import { MapaDelDia } from './MapaDelDia.tsx'
import { MisCalendarios } from './MisCalendarios.tsx'
import { VistaFranja } from './VistaFranja.tsx'
import estilos from './Agenda.module.css'

const VISTAS: Vista[] = ['dia', 'semana', 'mes', 'personas']
// «Organiza»: los de todos menos los tuyos
const LOS_DEMAS = 'los demas'

// Calendario (en el código y en la dirección, agenda): Día, Semana, Mes y Personas (lo de cada uno en el día), con
// "Todo" o "A los que voy", «Organiza» (los de alguien), el mapa del día y «Mis calendarios».
// Rutas: /agenda, /agenda/nuevo (con { contacto } en el estado si sale de un contacto), /agenda/mapa (el día en el mapa),
// /agenda/:id y /agenda/:id/editar (solo quien organiza o administra).
// En el celular el evento, "Nuevo" y "Editar evento" ocupan la pantalla; en el computador van en la columna al lado de la vista.
export function Agenda() {
  const textos = useTextos()
  const tv = textos.agenda.vista
  const te = textos.agenda.editar
  const sesion = useSesion()
  const navigate = useNavigate()
  const location = useLocation()
  const { id, accion } = useParams()
  const esComputador = useEsComputador()
  const eventos = useEventos()
  const { data: asistentes } = useAsistentes()
  const { data: ocupados } = useOcupados()
  const { data: personas } = usePersonas()
  const { data: contactos } = useContactos()
  const { data: temas } = useTemas()
  const { data: interesados } = useInteresados()
  const aviso = useAviso()
  const [chile, setChile] = useHoraDeChile()
  const ahora = useAhora()
  const viaje = useViaje()
  // Sin elegir, el celular abre en Día y el computador en Semana
  const [vistaElegida, setVista] = useState<Vista | null>(null)
  const [soloVoy, setSoloVoy] = useState(false)
  // «Organiza»: el id de alguien, LOS_DEMAS o null (cualquiera)
  const [organizador, setOrganizador] = useState<string | null>(null)
  // El día que se mira: la semana y el mes son los que lo contienen
  const [ancla, setAncla] = useState<string | null>(null)
  const [siguiendo, setSiguiendo] = useState<string | null>(null)
  const [contactoAntes, setContactoAntes] = useState<Contacto | null>(null)
  const [pendiente, setPendiente] = useState<string | null>(null)
  // «Privado» en algo tuyo: el cambio que va en camino, para que el candado lo muestre ya
  const [privando, setPrivando] = useState<{ ref: string; privado: boolean } | null>(null)
  // En la vista Personas, de quién es el día que se mira (en el computador parte en "Tú"; en el celular, en la rejilla)
  const [quien, setQuien] = useState<string | null>(null)
  const pestanas = useRef<(HTMLButtonElement | null)[]>([])
  // Un evento abierto desde Hoy, desde un contacto o desde el mapa vuelve allá ("abrir: 'nota'" viene de "Escribir nota")
  const estado = location.state as { desdeAqui?: boolean; contacto?: string; desde?: 'hoy' | 'contactos' | 'mapa'; abrir?: 'nota' } | null
  const desdeAqui = estado?.desdeAqui === true || estado?.desde !== undefined
  // Dónde está la pantalla al tocar "Deshacer" (el aviso dura más que la pantalla en que apareció)
  const actual = useRef({ id, desdeAqui })
  useEffect(() => {
    actual.current = { id, desdeAqui }
  })
  const yo = sesion.tipo === 'dentro' ? sesion.persona : null
  const hoy = diaEn(ahora)
  const vista = vistaElegida ?? (esComputador ? 'semana' : 'dia')
  const dia = ancla ?? (yo ? diaInicial(yo, hoy, viaje) : hoy)
  // Lo de la agenda de cada uno (su Google Calendar y sus ratos) y lo de «Mis calendarios»: la semana entera, o el mes en
  // la vista Mes, para no pedirlo de nuevo a cada día. Va aquí porque los hooks van antes de cualquier return.
  const periodo = rangoAgendas(vista, dia)
  const agendas = useAgendas(periodo.desde, periodo.hasta, yo !== null)
  const misCalendarios = useMisCalendarios(yo?.id).data
  const mios = useBloquesMios(yo?.id, Boolean(misCalendarios?.conectado && misCalendarios.elegidos.length > 0), periodo.primero, periodo.ultimo)
  if (!yo) return null
  const lista = eventos.data
  const enMapa = id === 'mapa'
  const abierto = id && id !== 'nuevo' && !enMapa ? lista?.find((e) => e.id === id) : undefined
  const desdeContacto = contactos?.find((c) => c.id === estado?.contacto)
  // Editan quien organiza y quien administra
  const puedeEditar = (evento: Evento) => evento.organizador === yo.id || yo.administra
  const editando = abierto && accion === 'editar' && puedeEditar(abierto) ? abierto : undefined

  // Un evento que se abre fuera de lo que se ve (o que se cambió a otro día) lleva la agenda a su día
  if (abierto && `${abierto.id} ${abierto.inicio}` !== siguiendo) {
    setSiguiendo(`${abierto.id} ${abierto.inicio}`)
    const suDia = diaEn(abierto.inicio)
    if (!diasDe(vista, dia).includes(suDia)) setAncla(suDia)
  }
  // El contacto como estaba al abrir "Nuevo": si se deshace la reunión, vuelve a ese estado
  const nuevoDesde = id === 'nuevo' ? (desdeContacto ?? null) : null
  if (nuevoDesde?.id !== contactoAntes?.id) setContactoAntes(nuevoDesde)

  // Un evento que ya no está (deshecho o cancelado) lleva a la agenda
  if (lista && id && id !== 'nuevo' && !enMapa && !abierto) return <Navigate to="/agenda" replace />
  // Quien no puede editarlo vuelve al evento
  if (abierto && accion && !editando) return <Navigate to={`/agenda/${abierto.id}`} replace state={estado} />

  // ---------- Navegación ----------
  // Abrir agrega una entrada al historial; cerrar vuelve atrás si se abrió desde aquí, así el "atrás" del teléfono hace lo mismo
  const ir = (ruta: string, reemplazar = false) => navigate(ruta, { replace: reemplazar, state: { desdeAqui: reemplazar ? desdeAqui : true } })
  const volver = (atras: boolean) => (atras ? navigate(-1) : navigate('/agenda', { replace: true }))
  const cerrar = () => volver(desdeAqui)
  // "Nuevo" que salió de un contacto vuelve al contacto
  const cerrarNuevo = () => volver(desdeAqui || Boolean(estado?.contacto))
  // En el computador, elegir otro evento reemplaza al que estaba al lado
  const abrir = (evento: Evento) => {
    if (id !== evento.id) ir(`/agenda/${evento.id}`, esComputador && Boolean(id))
  }
  // Editar vuelve al evento: atrás si estaba abierto; si era el boleto sugerido del computador, lo deja abierto
  const editar = (evento: Evento) => navigate(`/agenda/${evento.id}/editar`, { state: { desdeAqui: id === evento.id } })
  const cerrarEdicion = () => (desdeAqui ? navigate(-1) : navigate(`/agenda/${id}`, { replace: true }))
  const elegirDia = (otro: string) => {
    setAncla(otro)
    setVista('dia')
  }

  // El mapa es del día que se mira: si allá se cambia de día, el calendario queda en ese
  if (enMapa)
    return <MapaDelDia dia={dia} hoy={hoy} yo={yo} computador={esComputador} onDia={setAncla} onAbrir={(evento) => navigate(`/agenda/${evento.id}`, { state: { desde: 'mapa' } })} onVolver={cerrar} />

  const deshacer = async (cambio: () => Promise<unknown>) => {
    try {
      await cambio()
      aviso.cerrar()
    } catch {
      aviso.mostrar(textos.noSeGuardo)
    }
  }
  // Deshacer un evento recién creado lo borra; si era la reunión con un contacto, el contacto vuelve a su estado
  const deshacerCreado = async (evento: Evento, antes: Contacto | null) => {
    if (actual.current.id === evento.id) volver(actual.current.desdeAqui)
    await deshacer(async () => {
      await borrarEvento(evento.id)
      const despues = antes && consultas.getQueryData<Contacto[]>(['contactos'])?.find((c) => c.id === antes.id)
      if (antes && despues && despues.etapa !== antes.etapa) await cambiarContacto(antes.id, { etapa: antes.etapa, etapa_en: antes.etapa_en })
    })
  }
  // Después de crear queda abierto el evento nuevo, con "Deshacer"
  // (si salió de un contacto, volver o deshacer regresan al contacto)
  const alCrear = (evento: Evento) => {
    const antes = contactoAntes
    navigate(`/agenda/${evento.id}`, { replace: true, state: antes ? { desde: 'contactos' } : { desdeAqui } })
    aviso.mostrar(tv.creaste(evento.titulo), () => void deshacerCreado(evento, antes))
  }
  // Después de guardar se vuelve al evento; "Deshacer" le devuelve lo que tenía (si se puede)
  const alGuardar = (evento: Evento, antes: TablesUpdate<'eventos'> | null) => {
    cerrarEdicion()
    aviso.mostrar(te.guardaste, antes ? () => void deshacer(() => cambiarEvento(evento.id, antes)) : undefined)
  }
  // Cancelado, el evento desaparece de la agenda; "Deshacer" lo trae de vuelta y, si no hay otro abierto, lo abre
  const alCancelar = (evento: Evento) => {
    navigate('/agenda', { replace: true })
    aviso.mostrar(te.cancelaste(evento.titulo), () =>
      void deshacer(async () => {
        await cambiarEvento(evento.id, { cancelado_en: null })
        if (!actual.current.id) ir(`/agenda/${evento.id}`)
      }),
    )
  }
  // "Tomar cupo" y "Voy" desde la lista del día (celular)
  const irAl = async (pieza: PiezaEvento) => {
    if (pendiente) return
    setPendiente(pieza.id)
    try {
      await irAlEvento(pieza.id)
      aviso.mostrar(pieza.estado === 'tomar' ? tv.tomaste : tv.vasA(pieza.titulo), () => void deshacer(() => noIr(pieza.id)))
    } catch (error) {
      const tema = temas?.find((x) => x.id === pieza.evento.tema)
      aviso.mostrar(error instanceof ErrorDeEvento && error.motivo === 'solo_tema' && tema ? textos.agenda.evento.soloTema(tema.nombre) : error instanceof ErrorDeEvento && error.motivo !== 'otro' ? tv.motivos[error.motivo] : textos.noSeGuardo)
    }
    setPendiente(null)
  }

  // El candado de lo tuyo: «Privado» o no. Lo privado en Google que Puente no puede cambiar se cambia allá.
  const tp = textos.agenda.privado
  const cambiarPrivado = async (pieza: PiezaOcupado) => {
    if (!pieza.ref || privando) return
    if (!pieza.cambiable) {
      aviso.mostrar(tp.soloEnGoogle)
      return
    }
    const privado = !pieza.privado
    setPrivando({ ref: pieza.ref, privado })
    try {
      await (pieza.origen === 'rato' ? marcarRatoPrivado(pieza.ref, privado) : marcarPrivadoGoogle(pieza.ref, privado))
      aviso.mostrar(privado ? tp.grupoSoloVe : tp.grupoVe)
    } catch {
      aviso.mostrar(tp.noSeCambio)
    }
    setPrivando(null)
  }

  // ---------- Qué se ve ----------
  const cargando = !lista || !asistentes || !ocupados
  const filas = agendas.data ?? []
  const sinTitulo = textos.agenda.personas.ocupado
  // Lo tuyo de Google va con tus ratos; tus ratos salen de useOcupados
  const deTuGoogle = filas.filter((f) => f.persona === yo.id && f.origen === 'google')
  const piezas = armarPiezas(lista ?? [], asistentes ?? [], ocupados ?? [], yo, ahora, interesados, deTuGoogle, sinTitulo)
  const ahoraMs = Date.parse(ahora)
  // Lo de «Mis calendarios» lo ves solo tú: va en Día, Semana y Mes, pero no en Personas, que es lo que ve el grupo
  const bloques = misCalendarios?.conectado && misCalendarios.elegidos.length > 0 ? (mios.data?.bloques ?? []) : []
  const conLoMio = bloques.length === 0 ? piezas : ordenar([...piezas, ...bloques.map((b) => piezaSoloTuya(b, textos.agenda.misCalendarios.sinTitulo, ahoraMs))])
  const seVe = (p: Pieza) =>
    (!soloVoy || deLosQueVoy(p)) &&
    (organizador === null || (p.tipo === 'evento' && (organizador === LOS_DEMAS ? p.evento.organizador !== yo.id : p.evento.organizador === organizador)))
  const porDias = porDia(conLoMio.filter(seVe))
  const nombres = new Map((personas ?? []).map((p) => [p.id, primerNombre(p)]))
  const nombresDeTemas = new Map((temas ?? []).map((x) => [x.id, x.nombre]))
  const semana = semanaDe(dia)
  const titulo = vista === 'dia' || vista === 'personas' ? conMayuscula(diaLargo(dia)) : vista === 'semana' ? tv.semanaDel(rango(semana[0], semana[6])) : tituloMes(dia)

  // En el computador siempre hay un boleto al lado: el elegido o, si no, lo siguiente a lo que vas en lo que se ve
  const delPeriodo = diasDe(vista, dia)
    .flatMap((d) => porDias.get(d) ?? [])
    .filter((p): p is PiezaEvento => p.tipo === 'evento')
  const sugerido = delPeriodo.find((p) => p.proxima) ?? delPeriodo.find((p) => !p.pasada) ?? delPeriodo[0]
  const elegido = id === 'nuevo' ? undefined : (abierto ?? (esComputador && vista !== 'personas' ? sugerido?.evento : undefined))

  // ---------- Personas: los que siguen en Puente, "Tú" primero y los demás por nombre ----------
  const activas = (personas ?? []).filter((p) => p.sacada_en === null && p.id !== yo.id).sort((a, b) => primerNombre(a).localeCompare(primerNombre(b), 'es'))
  const todas = [personas?.find((p) => p.id === yo.id) ?? yo, ...activas]
  const deAlguien = (persona: string) => piezasDe(persona, yo.id, dia, piezas, filas, sinTitulo, ahoraMs)
  // En el computador el panel parte en "Tú"; en el celular, sin nadie elegido se ve la rejilla
  const mirada = quien ?? (esComputador ? yo.id : null)
  const personaMirada = mirada ? todas.find((p) => p.id === mirada) : undefined
  const diaDe = (persona: string) => (
    <AgendaDia
      dia={dia}
      piezas={deAlguien(persona)}
      computador={esComputador}
      chile={chile}
      hoy={hoy}
      ahora={ahora}
      soloVoy={false}
      nombres={nombres}
      temas={nombresDeTemas}
      pendiente={pendiente}
      vacio={textos.agenda.personas.nada}
      onAbrir={abrir}
      onIr={(pieza) => void irAl(pieza)}
      onPrivado={(pieza) => void cambiarPrivado(pieza)}
      privando={privando}
    />
  )
  const panelPersona = personaMirada && (
    <AgendaPersona nombre={personaMirada.id === yo.id ? textos.agenda.personas.tu : nombreCompleto(personaMirada)} computador={esComputador} onTodos={esComputador ? undefined : () => setQuien(null)}>
      {diaDe(personaMirada.id)}
    </AgendaPersona>
  )

  // Mirando un día, "Nuevo" parte en ese día
  const nuevo = id === 'nuevo' && (
    <CrearEvento computador={esComputador} desdeContacto={desdeContacto} dia={!estado?.contacto && (vista === 'dia' || vista === 'personas') ? dia : undefined} onCerrar={cerrarNuevo} onCreado={alCrear} />
  )
  const edicion = editando && <CrearEvento computador={esComputador} editando={editando} onCerrar={cerrarEdicion} onGuardado={alGuardar} onCancelado={alCancelar} />

  // ---------- Celular: el evento, "Nuevo" y "Editar evento" ocupan la pantalla ----------
  if (!esComputador) {
    if (nuevo) return nuevo
    if (edicion) return edicion
    if (abierto)
      return (
        <>
          <DetalleEvento
            evento={abierto}
            computador={false}
            atras={estado?.desde === 'hoy' ? textos.hoy.titulo : estado?.desde === 'contactos' ? textos.contactos.titulo : estado?.desde === 'mapa' ? textos.mapaDia.titulo : undefined}
            conNota={estado?.abrir === 'nota'}
            onCerrar={cerrar}
            onEditar={puedeEditar(abierto) ? () => editar(abierto) : undefined}
          />
          <Aviso texto={aviso.texto} onDeshacer={aviso.deshacer} sobrePie />
        </>
      )
    if (id && !lista) return null
  }

  // ---------- Piezas de las dos formas ----------
  // Las pestañas se recorren con las flechas, como pide el patrón de pestañas
  const moverPestana = (e: KeyboardEvent, i: number) => {
    const n = VISTAS.length
    const teclas: Record<string, number> = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }
    const destino = teclas[e.key]
    if (destino === undefined) return
    e.preventDefault()
    setVista(VISTAS[destino])
    pestanas.current[destino]?.focus()
  }
  const pestanasVista = (
    <ConPastilla role="tablist" aria-label={tv.vistas} className={esComputador ? estilos.segmentoPc : estilos.pestanas}>
      {VISTAS.map((v, i) => (
        <button
          key={v}
          ref={(boton) => {
            pestanas.current[i] = boton
          }}
          type="button"
          role="tab"
          id={`agenda-${v}`}
          aria-selected={vista === v}
          aria-controls="agenda-vista"
          tabIndex={vista === v ? 0 : -1}
          onClick={() => setVista(v)}
          onKeyDown={(e) => moverPestana(e, i)}
        >
          {tv.nombres[v]}
        </button>
      ))}
    </ConPastilla>
  )
  const filtro = (
    <ConPastilla role="group" aria-label={tv.queVer} className={esComputador ? estilos.segmentoPc : estilos.segmento}>
      <button type="button" aria-pressed={!soloVoy} onClick={() => setSoloVoy(false)}>
        {tv.todo}
      </button>
      <button type="button" aria-pressed={soloVoy} onClick={() => setSoloVoy(true)}>
        {tv.aLosQueVoy}
      </button>
    </ConPastilla>
  )
  // «Organiza»: quienes tienen algún evento, "Tú" primero
  const organizan = new Set((lista ?? []).map((e) => e.organizador))
  const opcionesOrganiza: Opcion[] = [
    { valor: null, texto: tv.cualquiera },
    { valor: LOS_DEMAS, texto: tv.losDemas },
    ...todas.filter((p) => organizan.has(p.id) || p.id === organizador).map((p) => ({ valor: p.id, texto: p.id === yo.id ? textos.agenda.personas.tu : nombreCompleto(p), persona: p })),
  ]
  const suNombre = organizador !== null && nombres.get(organizador)
  const textoOrganiza = organizador === null ? tv.organiza : organizador === LOS_DEMAS ? tv.organizanLosDemas : organizador === yo.id ? textos.agenda.evento.organizasTu : suNombre ? textos.agenda.evento.organiza(suNombre) : tv.organiza
  // En el celular, solo quién: así las tres fichas caben en una línea
  const quienOrganiza = organizador === null ? tv.organiza : organizador === LOS_DEMAS ? tv.losDemas : organizador === yo.id ? textos.agenda.personas.tu : suNombre || tv.organiza
  const fichas = (
    <>
      <FiltroUno
        computador={esComputador}
        etiqueta={tv.organiza}
        texto={esComputador ? textoOrganiza : quienOrganiza}
        completo={organizador === null ? undefined : textoOrganiza}
        opciones={opcionesOrganiza}
        elegida={organizador}
        onElegir={setOrganizador}
      />
      <Ficha icono="lugar" onClick={() => ir('/agenda/mapa')}>
        {tv.mapa}
      </Ficha>
      <MisCalendarios yo={yo.id} alTraer={mios.isError ? motivoDe(mios.error) : mios.data?.faltan ? 'parcial' : null} />
    </>
  )
  // Las flechas van a cualquier día, semana o mes: antes, durante o después del viaje
  const flecha = (paso: number) => (
    <button type="button" className={estilos.flecha} aria-label={paso < 0 ? tv.anterior[vista] : tv.siguiente[vista]} onClick={() => setAncla(mover(vista, dia, paso))}>
      <Icono nombre={paso < 0 ? 'izquierda' : 'derecha'} medida={20} trazo={2} />
    </button>
  )
  const flechas = (
    <>
      {flecha(-1)}
      {flecha(1)}
    </>
  )
  const contenido =
    eventos.isError && !lista ? (
      <div className={estilos.fallo}>
        <p>{tv.noSeCargo}</p>
        <button type="button" className={estilos.reintentar} onClick={() => void eventos.refetch()}>
          {tv.reintentar}
        </button>
      </div>
    ) : cargando ? null : vista === 'personas' ? (
      agendas.isError && !agendas.data ? (
        <div className={estilos.fallo}>
          <p>{textos.agenda.personas.noSeCargo}</p>
          <button type="button" className={estilos.reintentar} onClick={() => void agendas.refetch()}>
            {tv.reintentar}
          </button>
        </div>
      ) : !agendas.data ? null : !esComputador && panelPersona ? (
        panelPersona
      ) : (
        <AgendaPersonas
          dia={dia}
          hoy={hoy}
          ahora={ahora}
          chile={chile}
          computador={esComputador}
          yo={yo.id}
          personas={todas}
          piezasDe={deAlguien}
          elegida={mirada ?? undefined}
          onElegir={setQuien}
        />
      )
    ) : vista === 'dia' ? (
      <AgendaDia
        dia={dia}
        piezas={porDias.get(dia) ?? []}
        computador={esComputador}
        chile={chile}
        hoy={hoy}
        ahora={ahora}
        soloVoy={soloVoy}
        nombres={nombres}
        temas={nombresDeTemas}
        elegido={elegido?.id}
        pendiente={pendiente}
        vacio={organizador === null ? undefined : tv.sinOrganizados}
        onAbrir={abrir}
        onIr={(pieza) => void irAl(pieza)}
        onNuevo={organizador === null ? () => ir('/agenda/nuevo') : undefined}
        onPrivado={(pieza) => void cambiarPrivado(pieza)}
        privando={privando}
      />
    ) : vista === 'semana' ? (
      <AgendaSemana dias={semana} piezas={porDias} computador={esComputador} chile={chile} hoy={hoy} ahora={ahora} soloVoy={soloVoy} elegido={elegido?.id} onAbrir={abrir} onDia={elegirDia} />
    ) : (
      <AgendaMes dia={dia} piezas={porDias} computador={esComputador} hoy={hoy} yo={yo} soloVoy={soloVoy} onDia={elegirDia} />
    )

  // ---------- Computador: la vista y, al lado, el boleto o "Nuevo" ----------
  if (esComputador) {
    return (
      <div className={estilos.pc}>
        <header className={estilos.cabeceraPc}>
          <div className={estilos.titularPc}>
            <h1 className={estilos.titulo}>{textos.agenda.titulo}</h1>
            <div className={estilos.navegarPc}>
              {flechas}
              <span className={estilos.periodoPc} aria-live="polite">
                {titulo}
              </span>
            </div>
            <SinConexion sobrePanel />
            <InterruptorHoraDeChile activo={chile} onCambio={setChile} />
            <button type="button" className={estilos.nuevo} aria-pressed={id === 'nuevo'} onClick={() => (id === 'nuevo' ? cerrarNuevo() : ir('/agenda/nuevo'))}>
              <Icono nombre="mas" medida={18} trazo={2.25} />
              {tv.nuevoEvento}
            </button>
          </div>
          <div className={estilos.controlesPc}>
            {pestanasVista}
            {vista !== 'personas' && filtro}
            {vista !== 'personas' && <div className={estilos.fichasPc}>{fichas}</div>}
          </div>
          <AvisoCalendario />
        </header>
        <div className={estilos.cuerpoPc}>
          <div className={estilos.columnasPc}>
            <div id="agenda-vista" role="tabpanel" aria-labelledby={`agenda-${vista}`} className={estilos.vistaPc}>
              {(vista === 'dia' || vista === 'personas') && <VistaFranja dias={semana} elegido={dia} hoy={hoy} computador onElegir={setAncla} />}
              {contenido}
            </div>
            <aside
              key={nuevo ? 'nuevo' : edicion ? 'editar' : (elegido?.id ?? (vista === 'personas' ? `persona-${mirada}` : undefined))}
              aria-label={nuevo ? tv.nuevo : edicion ? te.titulo : elegido ? elegido.titulo : vista === 'personas' && personaMirada ? (personaMirada.id === yo.id ? textos.agenda.personas.tuAgenda : textos.agenda.personas.agendaDe(nombreCompleto(personaMirada))) : undefined}
              className={estilos.lado}
            >
              {nuevo ||
                edicion ||
                (!elegido && vista === 'personas' && !cargando && agendas.data ? panelPersona : null) ||
                (elegido ? (
                  <DetalleEvento
                    evento={elegido}
                    computador
                    conNota={estado?.abrir === 'nota' && elegido.id === id}
                    onCerrar={cerrar}
                    onEditar={puedeEditar(elegido) ? () => editar(elegido) : undefined}
                  />
                ) : (
                  !cargando && <p className={estilos.ladoVacio}>{organizador !== null && vista !== 'personas' ? tv.sinOrganizados : (soloVoy ? tv.sinLosTuyos : tv.sinEventos)[vista]}</p>
                ))}
            </aside>
          </div>
        </div>
        <Aviso texto={aviso.texto} onDeshacer={aviso.deshacer} conPanel />
        <AvisoAgenda />
      </div>
    )
  }

  return (
    <div className={estilos.celular}>
      <div className={estilos.cabecera}>
        <div className={estilos.fichaCel}>
          <SinConexion sobrePanel />
        </div>
        <div className={estilos.titular}>
          <h1 className={estilos.titulo}>{textos.agenda.titulo}</h1>
          <button type="button" className={estilos.nuevo} aria-label={tv.nuevoEventoORato} onClick={() => ir('/agenda/nuevo')}>
            <Icono nombre="mas" medida={18} trazo={2.25} />
            {tv.nuevo}
          </button>
        </div>
        {pestanasVista}
        {vista === 'dia' || vista === 'personas' ? (
          <VistaFranja
            dias={semana}
            elegido={dia}
            hoy={hoy}
            computador={false}
            onElegir={setAncla}
            onSemana={(paso) => setAncla(mover('semana', dia, paso))}
          />
        ) : (
          <div className={estilos.periodo}>
            <span className={estilos.periodoTexto} aria-live="polite">
              {titulo}
            </span>
            <span className={estilos.flechas}>{flechas}</span>
          </div>
        )}
      </div>
      {/* En Personas no hay qué filtrar: cada fila ya dice lo de cada uno */}
      {vista !== 'personas' && (
        <>
          <div className={estilos.controles}>
            {filtro}
            {vista === 'dia' && <InterruptorHoraDeChile activo={chile} onCambio={setChile} />}
          </div>
          <div className={estilos.fichas}>{fichas}</div>
        </>
      )}
      <AvisoCalendario />
      <div id="agenda-vista" role="tabpanel" aria-labelledby={`agenda-${vista}`}>
        {contenido}
      </div>
      <Aviso texto={aviso.texto} onDeshacer={aviso.deshacer} />
      <AvisoAgenda />
    </div>
  )
}
