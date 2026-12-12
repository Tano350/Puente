import { useRef, useState } from 'react'
import { Icono } from '../../componentes/Icono.tsx'
import { hoyEnCalifornia } from '../../datos/fechas.ts'
import type { EstadoTarea } from '../../datos/estadoTareas.ts'
import type { Tarea } from '../../datos/tareas.ts'
import { Numero, useFlip } from '../../movimiento/index.ts'
import { useTextos } from '../../textos.ts'
import { useFilas } from './FilaTarea.tsx'
import { ordenarLista } from './ordenLista.ts'
import estilos from './ListaTareas.module.css'

type Props = {
  tareas: readonly Tarea[]
  estados: ReadonlyMap<string, EstadoTarea>
  yo: string
  mias: boolean
  // Con la ficha de un grupo elegida, las filas no repiten el nombre del grupo
  conGrupo: boolean
  // La tarea elegida en el computador
  elegida?: string
  onAbrir: (tarea: Tarea) => void
  avisar: (texto: string, deshacer?: () => void) => void
  cerrarAviso: () => void
}

// La lista "Por fecha": grupos de fechas y, al final, las hechas plegadas. Sirve al celular y al computador.
export function ListaTareas({ tareas, estados, yo, mias, conGrupo, elegida, onAbrir, avisar, cerrarAviso }: Props) {
  const textos = useTextos()
  const t = textos.tareas.comun
  const hoy = hoyEnCalifornia()
  const [verHechas, setVerHechas] = useState(false)
  const { quedan, fila } = useFilas({ estados, yo, elegida, conGrupo, onAbrir, avisar, cerrarAviso })
  const orden = ordenarLista(tareas, estados, mias, hoy, quedan)
  const abiertas = orden.grupos.length === 0 || verHechas
  // Las filas que cambian de lugar (a Hechas, por ejemplo) se deslizan hasta el nuevo
  const raiz = useRef<HTMLDivElement>(null)
  useFlip(raiz)

  return (
    <div ref={raiz} className={estilos.lista}>
      {orden.grupos.map((g) => (
        <section key={g.grupo}>
          <h2 className={estilos.grupo}>{t.grupos[g.grupo]}</h2>
          <ul className={estilos.filas}>{g.lista.map((tarea) => fila(tarea, false))}</ul>
        </section>
      ))}
      {orden.hechas.length > 0 && (
        <section className={estilos.hechas}>
          <button type="button" className={estilos.plegar} aria-expanded={abiertas} onClick={() => setVerHechas(!abiertas)}>
            <span className={estilos.flecha} data-abierta={abiertas}>
              <Icono nombre="derecha" medida={18} trazo={2} />
            </span>
            <Numero valor={orden.hechas.length} formato={(n) => t.hechas(Math.round(n))} />
          </button>
          {abiertas && <ul className={estilos.filas}>{orden.hechas.map((tarea) => fila(tarea, true))}</ul>}
        </section>
      )}
    </div>
  )
}
