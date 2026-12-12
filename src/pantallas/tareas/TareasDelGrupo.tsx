import { useRef } from 'react'
import { porFecha, type Tarea } from '../../datos/estadoTareas.ts'
import { useSesion } from '../../datos/sesion.tsx'
import { useAsignados, useTareas } from '../../datos/tareas.ts'
import { useFlip } from '../../movimiento/index.ts'
import { useEstados } from './comun.ts'
import { useFilas } from './FilaTarea.tsx'
import estilosFila from './FilaTarea.module.css'
import estilos from './ListaTareas.module.css'

// Las tareas de un grupo en su pantalla de Grupo. Grupo pone el título «Tareas pendientes» con cuántas son (y lo
// esconde si no hay); las filas son las de Tareas.

// Las tareas pendientes de un grupo (las que no están hechas del todo), en el orden de la lista de Tareas
export function useTareasDelGrupo(tema: string): Tarea[] {
  const sesion = useSesion()
  const { data: tareas } = useTareas()
  const { data: asignados } = useAsignados()
  const estados = useEstados(tareas, asignados, sesion.tipo === 'dentro' ? sesion.persona.id : '')
  return (tareas ?? []).filter((t) => t.tema === tema && !t.personal && !estados.get(t.id)?.completa).sort(porFecha)
}

type Props = {
  tareas: readonly Tarea[]
  // Al tocar una tarea: Grupo la abre en Tareas
  onAbrir: (tarea: Tarea) => void
  avisar: (texto: string, deshacer?: () => void) => void
  cerrarAviso: () => void
}

// Las filas, como en la lista de Tareas pero sin el nombre del grupo: se marcan o se toman ahí mismo
export function FilasDeTareas({ tareas, onAbrir, avisar, cerrarAviso }: Props) {
  const sesion = useSesion()
  const { data: todas } = useTareas()
  const { data: asignados } = useAsignados()
  const yo = sesion.tipo === 'dentro' ? sesion.persona.id : ''
  const estados = useEstados(todas, asignados, yo)
  const { quedan, fila } = useFilas({ estados, yo, conGrupo: false, onAbrir, avisar, cerrarAviso })
  // Lo que acabas de marcar sale de las pendientes al instante; aquí sigue en su lugar y tachado un momento
  const vistas = useRef(new Map<string, Tarea>())
  for (const t of tareas) vistas.current.set(t.id, t)
  const ids = new Set(tareas.map((t) => t.id))
  const siguen = [...quedan].filter((id) => !ids.has(id)).flatMap((id) => vistas.current.get(id) ?? [])
  const filas = [...tareas, ...siguen].sort(porFecha)
  const raiz = useRef<HTMLUListElement>(null)
  useFlip(raiz)
  return (
    <ul ref={raiz} className={`${estilos.filas} ${estilosFila.alRas}`}>
      {filas.map((t) => fila(t, false))}
    </ul>
  )
}
