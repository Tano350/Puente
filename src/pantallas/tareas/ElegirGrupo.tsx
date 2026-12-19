import { ElegirUno } from '../../componentes/ElegirUno.tsx'
import { gruposParaElegir, useInteresados, useTemas } from '../../datos/intereses.ts'
import { useTextos } from '../../textos.ts'

type Props = {
  // En el computador es un menú debajo de la fila «Grupo»; en el celular, una hoja desde abajo
  computador: boolean
  abierta: boolean
  yo: string
  // El id del grupo elegido; null = sin grupo
  elegido: string | null
  onElegir: (grupo: string | null) => void
  onCerrar: () => void
}

// «Grupo»: «Sin grupo» y todos los grupos vigentes (los tuyos primero)
export function ElegirGrupo({ yo, elegido, ...resto }: Props) {
  const t = useTextos().tareas.nueva
  const { data: temas } = useTemas()
  const { data: interesados } = useInteresados()
  const grupos = gruposParaElegir(temas ?? [], interesados ?? [], yo)
  return (
    <ElegirUno
      {...resto}
      etiqueta={t.grupo}
      opciones={[{ valor: null, texto: t.sinGrupo, icono: 'cerrar' }, ...grupos.map((g) => ({ valor: g.id, texto: g.nombre, icono: 'grupo' as const }))]}
      elegida={elegido}
    />
  )
}
