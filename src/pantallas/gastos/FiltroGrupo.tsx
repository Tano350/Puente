import { FiltroUno, type Opcion } from '../../componentes/ElegirUno.tsx'
import type { Gasto } from '../../datos/gastos.ts'
import { useTemas } from '../../datos/intereses.ts'
import { useTextos } from '../../textos.ts'
import { SIN_GRUPO } from './FiltroDatos.ts'
import estilos from './FiltroGrupo.module.css'

type Props = { computador: boolean; gastos: Gasto[]; elegido: string | null; onElegir: (grupo: string | null) => void }

// Ver los gastos de un solo grupo, o los que no tienen. Salen los grupos que tienen gastos; si ninguno tiene, no hay
// qué filtrar y la ficha no aparece.
export function FiltroGrupo({ computador, gastos, elegido, onElegir }: Props) {
  const t = useTextos().gastos.grupo
  const { data: temas = [] } = useTemas()
  const grupos = temas.filter((g) => g.id === elegido || gastos.some((x) => x.tema === g.id))
  if (!grupos.length) return null
  const sinGrupo = elegido === SIN_GRUPO || gastos.some((x) => !temas.some((g) => g.id === x.tema))
  const opciones: Opcion[] = [
    { valor: null, texto: t.todos, icono: 'gastos' },
    ...grupos.map((g): Opcion => ({ valor: g.id, texto: g.nombre, icono: 'grupo' })),
    ...(sinGrupo ? [{ valor: SIN_GRUPO, texto: t.sinGrupo, icono: 'cerrar' } satisfies Opcion] : []),
  ]
  const suyo = elegido === null ? undefined : opciones.find((o) => o.valor === elegido)?.texto
  return (
    <div className={estilos.filtro}>
      <FiltroUno computador={computador} etiqueta={t.titulo} texto={suyo ?? t.titulo} completo={suyo && t.es(suyo)} opciones={opciones} elegida={elegido} onElegir={onElegir} />
    </div>
  )
}
