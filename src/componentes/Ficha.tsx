import type { ReactNode } from 'react'
import { Icono, type NombreIcono } from './Icono.tsx'
import estilos from './Ficha.module.css'

type Props = {
  children: ReactNode
  icono?: NombreIcono
  // Lo que dice el lector de pantalla si el texto va abreviado
  etiqueta?: string
  // Un filtro puesto va lleno
  puesta?: boolean
  // Abre una lista: lleva la flecha hacia abajo (y dice si está abierta)
  menu?: boolean
  // Abre una hoja
  hoja?: boolean
  onClick: () => void
}

// Una ficha chica para filtrar o abrir algo, bajo los controles de una pantalla. Se ve de 36 px y se toca en 44.
export function Ficha({ children, icono, etiqueta, puesta, menu, hoja, onClick }: Props) {
  return (
    <button
      type="button"
      className={estilos.ficha}
      aria-label={etiqueta}
      aria-haspopup={menu !== undefined || hoja ? 'dialog' : undefined}
      aria-expanded={menu}
      data-puesta={puesta || undefined}
      onClick={onClick}
    >
      {icono && <Icono nombre={icono} medida={17} trazo={2} />}
      <span className={estilos.texto}>{children}</span>
      {menu !== undefined && <Icono nombre="abajo" medida={16} trazo={2} />}
    </button>
  )
}
