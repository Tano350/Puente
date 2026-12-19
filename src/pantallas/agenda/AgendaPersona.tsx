import { useEffect, useRef, type ReactNode } from 'react'
import { Icono } from '../../componentes/Icono.tsx'
import { useTextos } from '../../textos.ts'
import estilos from './AgendaPersona.module.css'

type Props = { nombre: string; computador: boolean; onTodos?: () => void; children: ReactNode }

// El día de una persona en la vista «Personas»: en el celular, con «< Todos» y su nombre arriba; en el computador, en
// el panel de al lado. Abajo va su día, como en la vista Día.
export function AgendaPersona({ nombre, computador, onTodos, children }: Props) {
  const textos = useTextos()
  const titulo = useRef<HTMLHeadingElement>(null)
  // En el celular el foco pasa al nombre al abrir, para que el lector de pantalla sepa dónde está
  useEffect(() => {
    if (!computador) titulo.current?.focus({ preventScroll: true })
  }, [computador])
  return (
    <section aria-labelledby="agenda-persona" className={computador ? estilos.personaPc : estilos.persona}>
      <div className={estilos.cabeza}>
        {onTodos && (
          <button type="button" className={estilos.todos} onClick={onTodos}>
            <Icono nombre="izquierda" medida={18} trazo={2.25} />
            {textos.agenda.personas.todos}
          </button>
        )}
        <h2 id="agenda-persona" ref={titulo} tabIndex={-1} className={estilos.nombre}>
          {nombre}
        </h2>
      </div>
      {children}
    </section>
  )
}
