import { useState } from 'react'
import type { Gasto } from '../../datos/gastos.ts'
import { useTemas } from '../../datos/intereses.ts'

// El filtro por grupo de la lista de gastos y de la rendición. "grupo": null son todos, y SIN_GRUPO, los que no tienen
// (también aquellos cuyo grupo se borró). Si se borra el grupo elegido, se vuelve a ver todo.
export const SIN_GRUPO = 'sin-grupo'

export function useFiltroGrupo() {
  const { data: temas = [] } = useTemas()
  const [elegido, elegirGrupo] = useState<string | null>(null)
  const vigente = (id: string | null | undefined) => temas.some((t) => t.id === id)
  const grupo = elegido === SIN_GRUPO || vigente(elegido) ? elegido : null
  const esDelGrupo = ({ tema }: Gasto) => grupo === null || (vigente(tema) ? tema : SIN_GRUPO) === grupo
  return { grupo, elegirGrupo, esDelGrupo }
}
