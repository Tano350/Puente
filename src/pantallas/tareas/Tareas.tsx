import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { ConPastilla } from '../../componentes/ConPastilla.tsx'
import { Aviso } from '../../componentes/Controles.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import { SinConexion } from '../../componentes/SinConexion.tsx'
import { useAviso } from '../../componentes/useAviso.ts'
import { useEsComputador } from '../../componentes/useEsComputador.ts'
import escritorio from '../../componentes/Escritorio.module.css'
import { useConectado } from '../../datos/conexion.ts'
import { hoyEnCalifornia } from '../../datos/fechas.ts'
import { grupoVigente, gruposParaElegir, useInteresados, useTemas } from '../../datos/intereses.ts'
import { useSesion } from '../../datos/sesion.tsx'
import { devolverTarea, puedeCambiarTarea, useAsignados, useTareas, type Tarea } from '../../datos/tareas.ts'
import { useTextos } from '../../textos.ts'
import { useEstados } from './comun.ts'
import { DetalleTarea } from './DetalleTarea.tsx'
import { ListaTareas } from './ListaTareas.tsx'
import { NuevaTarea, type AvisoDeTarea } from './NuevaTarea.tsx'
import { enOrden, ordenarLista } from './ordenLista.ts'
import estilos from './Tareas.module.css'

// grupo: el grupo con que se abre una tarea nueva (el de la ficha elegida)
type EstadoDeRuta = { desdeAqui?: boolean; desde?: string; ver?: string; grupo?: string } | null

// Tareas: la lista por fecha; en el celular la tarea ocupa la pantalla, en el computador queda a la derecha.
// Rutas: /tareas, /tareas/nueva, /tareas/:id y /tareas/:id/editar.
export function Tareas() {
  const textos = useTextos()
  const sesion = useSesion()
  const navigate = useNavigate()
  const location = useLocation()
  const { id, accion } = useParams()
  const esComputador = useEsComputador()
  const { data: tareas } = useTareas()
  const { data: asignados } = useAsignados()
  const aviso = useAviso()
  const sinRed = !useConectado()
  const { data: temas } = useTemas()
  const { data: interesados } = useInteresados()
  const estadoDeRuta = location.state as EstadoDeRuta
  // Lo que se ve va en la dirección (?ver=grupo&grupo=…): se conserva al editar, al volver y al recargar
  const filtros = new URLSearchParams(location.search)
  const vista = filtros.get('ver') ?? estadoDeRuta?.ver
  const mias = vista === 'mias'
  const porGrupo = vista === 'grupos'
  const grupoId = vista === 'grupo' ? filtros.get('grupo') : null
  const estados = useEstados(tareas, asignados, sesion.tipo === 'dentro' ? sesion.persona.id : '')
  if (sesion.tipo !== 'dentro') return null
  const yo = sesion.persona
  const t = textos.tareas
  const tl = t.lista

  // ---------- Navegación ----------
  // Abrir agrega una entrada al historial; cerrar vuelve atrás si se abrió desde aquí, así el "atrás" del teléfono hace lo mismo
  const desdeAqui = estadoDeRuta?.desdeAqui === true
  const desdeHoy = estadoDeRuta?.desde === 'hoy'
  const ir = (ruta: string, reemplazar = false, grupo?: string) => navigate({ pathname: ruta, search: location.search }, { replace: reemplazar, state: { desdeAqui: reemplazar ? desdeAqui : true, desde: estadoDeRuta?.desde, grupo } })
  const volver = (ruta: string) => (desdeAqui ? navigate(-1) : navigate({ pathname: ruta, search: location.search }, { replace: true }))
  const cerrar = () => volver('/tareas')
  // En el computador, elegir otra tarea reemplaza a la que estaba abierta
  const abrir = (ruta: string, grupo?: string) => {
    if (location.pathname === ruta) return
    aviso.cerrar()
    ir(ruta, esComputador && Boolean(id), grupo)
  }
  const nuevaTarea = () => (sinRed ? aviso.mostrar(tl.sinRedNueva) : abrir('/tareas/nueva', grupoActivo?.id))

  const deshacer = async (cambio: () => Promise<unknown>) => {
    try {
      await cambio()
      aviso.cerrar()
    } catch {
      aviso.mostrar(textos.noSeGuardo)
    }
  }

  // ---------- Qué se ve ----------
  const todas = tareas ?? []
  const hoy = hoyEnCalifornia()
  // Un grupo borrado mientras estaba elegido deja de filtrar
  const grupoActivo = grupoVigente(grupoId, temas ?? [])
  const visibles = grupoActivo ? todas.filter((x) => x.tema === grupoActivo.id) : todas
  const orden = enOrden(ordenarLista(visibles, estados, mias, hoy))
  // Una ficha por grupo con tareas pendientes (y la del elegido, aunque ya no tenga); primero donde estás
  const conPendientes = new Set(todas.filter((x) => x.tema && !x.personal && !estados.get(x.id)?.completa).map((x) => x.tema))
  const grupos = gruposParaElegir(temas ?? [], interesados ?? [], yo.id)
  const gruposFicha = grupos.filter((g) => conPendientes.has(g.id) || g.id === grupoActivo?.id)
  const tareasPorGrupo = new Map(grupos.map((g) => [g.id, { pendientes: 0, hechas: 0 }]))
  for (const tarea of todas) {
    if (tarea.personal || !tarea.tema) continue
    const resumen = tareasPorGrupo.get(tarea.tema)
    if (resumen) resumen[estados.get(tarea.id)?.completa ? 'hechas' : 'pendientes']++
  }
  const abierta = id && id !== 'nueva' ? todas.find((x) => x.id === id) : undefined
  // Una tarea que ya no está (borrada, deshecha o una dirección vieja) lleva a la lista
  if (tareas && id && id !== 'nueva' && !abierta) return <Navigate to={{ pathname: '/tareas', search: location.search }} replace />
  // En el computador, sin tarea elegida queda abierta la primera de la lista
  const elegida = abierta ?? (esComputador && !id && !porGrupo ? orden[0] : undefined)

  const alBorrar = (borrada: Tarea) => {
    if (esComputador) {
      const i = orden.findIndex((x) => x.id === borrada.id)
      const otra = orden[i + 1] ?? orden[i - 1]
      navigate({ pathname: otra ? `/tareas/${otra.id}` : '/tareas', search: location.search }, { replace: true, state: { desdeAqui: false, desde: estadoDeRuta?.desde } })
    } else cerrar()
    aviso.mostrar(tl.borraste(borrada.titulo), () => void deshacer(() => devolverTarea(borrada.id)))
  }
  // Como en Contactos: después de crear, en el computador queda abierta la tarea nueva y en el celular se vuelve a la
  // lista, donde se ve el aviso con "Deshacer". Después de guardar se vuelve a la tarea; en el celular la tarea ocupa
  // la pantalla y lo guardado ya se ve en ella, así que el aviso queda solo para el computador.
  const alTerminar = (tarea: Tarea, avisoDeTarea: AvisoDeTarea) => {
    const editada = accion === 'editar'
    if (editada) volver(`/tareas/${tarea.id}`)
    else if (esComputador) ir(`/tareas/${tarea.id}`, true)
    else volver('/tareas')
    if (esComputador || !editada) aviso.mostrar(avisoDeTarea.texto, () => void deshacer(avisoDeTarea.deshacer))
  }
  const atras = desdeHoy ? { texto: textos.secciones.hoy, ir: () => navigate('/hoy') } : { texto: t.titulo, ir: cerrar }

  const panel =
    id === 'nueva' ? (
      <NuevaTarea computador={esComputador} grupoInicial={estadoDeRuta?.grupo ?? grupoActivo?.id} onCerrar={cerrar} onListo={alTerminar} />
    ) : abierta && accion === 'editar' && puedeCambiarTarea(abierta, yo) ? (
      <NuevaTarea computador={esComputador} tarea={abierta} onCerrar={() => volver(`/tareas/${abierta.id}`)} onListo={alTerminar} />
    ) : elegida ? (
      <DetalleTarea
        key={elegida.id}
        tarea={elegida}
        computador={esComputador}
        atras={atras}
        onEditar={() => ir(`/tareas/${elegida.id}/editar`)}
        onBorrada={alBorrar}
      />
    ) : null

  // Celular: la tarea, nueva o abierta, ocupa la pantalla
  if (!esComputador && panel) return panel
  if (!esComputador && id && !tareas) return null

  const vacio = tareas?.length === 0
  const sinMias = !vacio && mias && orden.length === 0
  const sinDelGrupo = grupoActivo !== null && orden.length === 0
  const elegirFicha = (vista: 'todas' | 'mias' | 'grupos' | 'grupo', grupo?: string) => {
    const siguientes = new URLSearchParams(filtros)
    siguientes.set('ver', vista)
    if (grupo) siguientes.set('grupo', grupo)
    else siguientes.delete('grupo')
    // Con otra ficha, la tarea abierta se cierra: puede no estar en la lista nueva
    navigate({ pathname: '/tareas', search: siguientes.toString() }, { state: { ...estadoDeRuta, desdeAqui: false, grupo: undefined }, replace: true })
  }
  const filtrosGrupos = new URLSearchParams(filtros)
  filtrosGrupos.delete('ver')
  filtrosGrupos.delete('grupo')
  // «Por grupo»: todos los grupos, también los que no tienen tareas; tocar uno muestra las suyas
  const verGrupos = (
    <section className={estilos.agrupadas} aria-label={tl.porGrupo}>
      {temas && grupos.length === 0 && <p className={estilos.sinGrupos}>{tl.noHayGrupos}</p>}
      <ul className={estilos.resumenGrupos}>
        {grupos.map((g) => {
          const cuenta = tareasPorGrupo.get(g.id)
          return (
            <li key={g.id}>
              <button type="button" className={estilos.resumenGrupo} onClick={() => elegirFicha('grupo', g.id)}>
                <Icono nombre="grupo" medida={19} />
                <span className={estilos.nombreGrupo}>{g.nombre}</span>
                <span className={estilos.cuentaGrupo}>{tl.cuentaGrupo(cuenta?.pendientes ?? 0, cuenta?.hechas ?? 0)}</span>
                <Icono nombre="derecha" medida={16} />
              </button>
            </li>
          )
        })}
      </ul>
      <Link className={estilos.linkGrupos} to={{ pathname: '/grupo/grupos', search: filtrosGrupos.toString() }}>
        {tl.gestionarGrupos}
      </Link>
    </section>
  )
  // Todas, Mías y un grupo por ficha: una sola elegida; al final, «Por grupo». Si son muchas, se deslizan de lado
  const segmento = (
    <div className={estilos.fichas}>
      <ConPastilla role="group" aria-label={tl.queVer} className={estilos.segmento}>
        <button type="button" aria-pressed={!mias && !grupoActivo && !porGrupo} onClick={() => elegirFicha('todas')}>
          {tl.todas}
        </button>
        <button type="button" aria-pressed={mias} onClick={() => elegirFicha('mias')}>
          {tl.mias}
        </button>
        {gruposFicha.map((g) => (
          <button key={g.id} type="button" aria-pressed={grupoActivo?.id === g.id} onClick={() => elegirFicha('grupo', g.id)}>
            {g.nombre}
          </button>
        ))}
        <button type="button" aria-pressed={porGrupo} onClick={() => elegirFicha('grupos')}>
          {tl.porGrupo}
        </button>
      </ConPastilla>
    </div>
  )
  const lista = (
    <ListaTareas
      tareas={visibles}
      estados={estados}
      yo={yo.id}
      mias={mias}
      conGrupo={!grupoActivo}
      elegida={esComputador ? elegida?.id : undefined}
      onAbrir={(tarea) => abrir(`/tareas/${tarea.id}`)}
      avisar={aviso.mostrar}
      cerrarAviso={aviso.cerrar}
    />
  )
  const sinTareas = (
    <div className={estilos.vacio}>
      <span className={estilos.tuercaVacia} aria-hidden="true" />
      <div className={estilos.vacioTexto}>{tl.vacio}</div>
      <button type="button" className={estilos.agregar} aria-disabled={sinRed} onClick={nuevaTarea}>
        {tl.nuevaTarea}
      </button>
    </div>
  )
  const sinTareasMias = (
    <div className={estilos.sinMias}>
      <div>{grupoActivo ? tl.sinGrupo(grupoActivo.nombre) : tl.sinMias}</div>
      {grupoActivo && (
        <button type="button" className={estilos.agregar} aria-disabled={sinRed} onClick={nuevaTarea}>
          {tl.nuevaTarea}
        </button>
      )}
    </div>
  )
  const contenido = porGrupo ? verGrupos : sinMias || sinDelGrupo ? sinTareasMias : vacio ? sinTareas : lista

  // ---------- Computador ----------
  if (esComputador) {
    return (
      <div className={escritorio.pantalla}>
        <div className={estilos.cabeceraPc}>
          <h1 className={escritorio.titulo}>{t.titulo}</h1>
          <div className={estilos.derechaPc}>
            <SinConexion />
            <button type="button" className={estilos.nuevo} aria-pressed={id === 'nueva'} aria-disabled={sinRed && id !== 'nueva'} onClick={() => (id === 'nueva' ? cerrar() : nuevaTarea())}>
              <Icono nombre="mas" medida={18} trazo={2.25} />
              {tl.nuevaTarea}
            </button>
          </div>
        </div>
        <div className={estilos.fichasPc}>{segmento}</div>
        <div className={escritorio.cuerpo}>
          <div className={estilos.columnas}>
            <div className={estilos.columna}>{contenido}</div>
            <div className={estilos.lado}>{panel}</div>
          </div>
        </div>
        <Aviso texto={aviso.texto} onDeshacer={aviso.deshacer} conPanel />
      </div>
    )
  }

  // ---------- Celular ----------
  return (
    <div className={estilos.celular}>
      <div className={estilos.cabecera}>
        <div className={estilos.fichaCel}>
          <SinConexion sobrePanel />
        </div>
        <div className={estilos.titular}>
          <h1 className={estilos.titulo}>{t.titulo}</h1>
          <button type="button" className={estilos.nuevo} aria-label={tl.nuevaTarea} aria-disabled={sinRed} onClick={nuevaTarea}>
            <Icono nombre="mas" medida={18} trazo={2.25} />
            {tl.nueva}
          </button>
        </div>
        <div className={estilos.controles}>{segmento}</div>
      </div>
      {contenido}
      <Aviso texto={aviso.texto} onDeshacer={aviso.deshacer} />
    </div>
  )
}
