import { useEffect, useRef } from 'react'
import { Hoja, TituloHoja } from '../../componentes/Controles.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import { gruposParaElegir, useInteresados, useTemas } from '../../datos/intereses.ts'
import { useTextos } from '../../textos.ts'
import estilos from './ElegirGrupo.module.css'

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

// «Grupo»: «Sin grupo» y todos los grupos vigentes (los tuyos primero). Elegir uno cierra. En el computador debe ir
// dentro de un contenedor con position: relative, justo bajo la fila.
export function ElegirGrupo({ computador, abierta, yo, elegido, onElegir, onCerrar }: Props) {
  const textos = useTextos()
  const etiqueta = textos.tareas.nueva.grupo
  const lista = <Opciones yo={yo} elegido={elegido} onElegir={onElegir} />
  if (!computador)
    return (
      <Hoja abierta={abierta} etiqueta={etiqueta} onCerrar={onCerrar}>
        <TituloHoja>{etiqueta}</TituloHoja>
        {lista}
      </Hoja>
    )
  return (
    <Menu abierta={abierta} etiqueta={etiqueta} onCerrar={onCerrar}>
      {lista}
    </Menu>
  )
}

// El menú del computador: se cierra con Escape y al tocar fuera (la fila que lo abre no cuenta como fuera)
function Menu({ abierta, etiqueta, onCerrar, children }: { abierta: boolean; etiqueta: string; onCerrar: () => void; children: React.ReactNode }) {
  const caja = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!abierta) return
    caja.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
    caja.current?.scrollIntoView({ block: 'nearest' })
    const fuera = (e: PointerEvent) => {
      const contenedor = caja.current?.parentElement
      if (e.target instanceof Node && contenedor && !contenedor.contains(e.target)) onCerrar()
    }
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onCerrar()
    }
    document.addEventListener('pointerdown', fuera)
    document.addEventListener('keydown', tecla, true)
    return () => {
      document.removeEventListener('pointerdown', fuera)
      document.removeEventListener('keydown', tecla, true)
    }
  }, [abierta, onCerrar])
  if (!abierta) return null
  return (
    <div ref={caja} role="dialog" aria-label={etiqueta} className={estilos.menu}>
      {children}
    </div>
  )
}

function Opciones({ yo, elegido, onElegir }: { yo: string; elegido: string | null; onElegir: (grupo: string | null) => void }) {
  const textos = useTextos()
  const { data: temas } = useTemas()
  const { data: interesados } = useInteresados()
  const grupos = gruposParaElegir(temas ?? [], interesados ?? [], yo)
  return (
    <div role="radiogroup" aria-label={textos.tareas.nueva.grupo} className={estilos.lista}>
      <Opcion nombre={textos.tareas.nueva.sinGrupo} marcada={elegido === null} onTocar={() => onElegir(null)} />
      {grupos.map((g) => (
        <Opcion key={g.id} icono nombre={g.nombre} marcada={elegido === g.id} onTocar={() => onElegir(g.id)} />
      ))}
    </div>
  )
}

function Opcion({ icono = false, nombre, marcada, onTocar }: { icono?: boolean; nombre: string; marcada: boolean; onTocar: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={marcada} className={estilos.fila} onClick={onTocar}>
      <span className={estilos.circulo} aria-hidden="true">
        <Icono nombre={icono ? 'grupo' : 'cerrar'} medida={17} />
      </span>
      <span className={estilos.nombre}>{nombre}</span>
      <span className={estilos.marca} aria-hidden="true">
        <Icono nombre="check" medida={18} trazo={3} />
      </span>
    </button>
  )
}
