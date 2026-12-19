import { useEffect, useRef, useState, type KeyboardEvent as TeclaReact, type ReactNode } from 'react'
import type { Persona } from '../datos/consultas.ts'
import { Avatar } from './Avatar.tsx'
import { Hoja, TituloHoja } from './Controles.tsx'
import { Ficha } from './Ficha.tsx'
import { Icono, type NombreIcono } from './Icono.tsx'
import estilos from './ElegirUno.module.css'

// Elegir una sola opción de una lista: en el celular, una hoja desde abajo; en el computador, un menú debajo de lo que
// lo abre (que va con él en un contenedor con position: relative).

// valor null: la opción de no elegir nada («Sin grupo», «Todos»). Con "persona" lleva su foto; con "icono", el ícono.
export type Opcion = { valor: string | null; texto: string; icono?: NombreIcono; persona?: Persona }

type PropsLista = { etiqueta: string; opciones: Opcion[]; elegida: string | null; onElegir: (valor: string | null) => void }
type Props = PropsLista & { computador: boolean; abierta: boolean; onCerrar: () => void }

// Solo la lista, para ponerla dentro de otra hoja
export function ListaUno({ etiqueta, opciones, elegida, onElegir }: PropsLista) {
  // Las flechas recorren las opciones
  const flechas = (e: TeclaReact<HTMLDivElement>) => {
    const paso = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!paso) return
    e.preventDefault()
    const filas = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')]
    filas[filas.indexOf(document.activeElement as HTMLElement) + paso]?.focus()
  }
  return (
    <div role="radiogroup" aria-label={etiqueta} className={estilos.lista} onKeyDown={flechas}>
      {opciones.map((o) => (
        <button key={o.valor ?? ''} type="button" role="radio" aria-checked={o.valor === elegida} className={estilos.fila} onClick={() => onElegir(o.valor)}>
          {o.persona ? (
            <Avatar persona={o.persona} medida={32} />
          ) : (
            o.icono && (
              <span className={estilos.circulo} aria-hidden="true">
                <Icono nombre={o.icono} medida={17} />
              </span>
            )
          )}
          <span className={estilos.nombre}>{o.texto}</span>
          <span className={estilos.marca} aria-hidden="true">
            <Icono nombre="check" medida={18} trazo={3} />
          </span>
        </button>
      ))}
    </div>
  )
}

export function ElegirUno({ computador, abierta, onCerrar, ...lista }: Props) {
  const { etiqueta } = lista
  if (!computador)
    return (
      <Hoja abierta={abierta} etiqueta={etiqueta} onCerrar={onCerrar}>
        <TituloHoja>{etiqueta}</TituloHoja>
        <ListaUno {...lista} />
      </Hoja>
    )
  return (
    <Menu abierta={abierta} etiqueta={etiqueta} onCerrar={onCerrar}>
      <ListaUno {...lista} />
    </Menu>
  )
}

// El menú del computador: se cierra con Escape y al tocar fuera (lo que lo abre no cuenta como fuera)
function Menu({ abierta, etiqueta, onCerrar, children }: { abierta: boolean; etiqueta: string; onCerrar: () => void; children: ReactNode }) {
  const caja = useRef<HTMLDivElement>(null)
  const cerrar = useRef(onCerrar)
  useEffect(() => {
    cerrar.current = onCerrar
  })
  useEffect(() => {
    if (!abierta) return
    const antes = document.activeElement instanceof HTMLElement ? document.activeElement : null
    caja.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
    caja.current?.scrollIntoView({ block: 'nearest' })
    const fuera = (e: PointerEvent) => {
      const contenedor = caja.current?.parentElement
      if (e.target instanceof Node && contenedor && !contenedor.contains(e.target)) cerrar.current()
    }
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      cerrar.current()
    }
    document.addEventListener('pointerdown', fuera)
    document.addEventListener('keydown', tecla, true)
    return () => {
      document.removeEventListener('pointerdown', fuera)
      document.removeEventListener('keydown', tecla, true)
      // Al elegir o con Escape el foco vuelve a lo que abrió el menú; si se tocó otra cosa, se queda ahí
      if (document.activeElement === document.body && antes?.isConnected) antes.focus({ preventScroll: true })
    }
  }, [abierta])
  if (!abierta) return null
  return (
    <div ref={caja} role="dialog" aria-label={etiqueta} className={estilos.menu}>
      {children}
    </div>
  )
}

// Un filtro de una sola opción: la ficha dice qué se ve («Grupo» o el elegido) y tocarla abre la lista. Con algo
// elegido va llena. "completo": lo que dice el lector de pantalla si el texto va abreviado.
export function FiltroUno({ texto, completo, ...resto }: { texto: string; completo?: string } & Omit<Props, 'abierta' | 'onCerrar'>) {
  const [abierta, setAbierta] = useState(false)
  return (
    <div className={estilos.filtro}>
      <Ficha etiqueta={completo} puesta={resto.elegida !== null} menu={abierta} onClick={() => setAbierta(!abierta)}>
        {texto}
      </Ficha>
      <ElegirUno
        {...resto}
        abierta={abierta}
        onElegir={(valor) => {
          setAbierta(false)
          resto.onElegir(valor)
        }}
        onCerrar={() => setAbierta(false)}
      />
    </div>
  )
}
