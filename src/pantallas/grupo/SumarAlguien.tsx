import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../../componentes/Avatar.tsx'
import { Buscador } from '../../componentes/Buscador.tsx'
import { BotonPrincipal, Hoja, TituloHoja } from '../../componentes/Controles.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import type { Persona } from '../../datos/consultas.ts'
import { coincide } from '../../datos/grupo.ts'
import { nombreCompleto, primerNombre } from '../../datos/nombres.ts'
import { useTextos } from '../../textos.ts'
import estilosMenu from '../tareas/ElegirPersonas.module.css'
import estilos from './SumarAlguien.module.css'

type Props = {
  nombreDelGrupo: string
  // Quienes todavía no están en el grupo, por nombre
  candidatos: readonly Persona[]
  // En el computador es un menú que se abre junto a la fila; en el celular, una hoja desde abajo
  computador: boolean
  onSumar: (ids: string[]) => void
}

// La fila «Sumar a alguien» del final de «Quiénes están», con la hoja (celular) o el menú (computador) para elegir.
// Al sumar se cierra; el aviso con «Deshacer» lo pone la pantalla.
export function SumarAlguien({ nombreDelGrupo, candidatos, computador, onSumar }: Props) {
  const textos = useTextos()
  const t = textos.grupos.sumar
  const [abierta, setAbierta] = useState(false)
  const [elegidas, setElegidas] = useState<string[]>([])
  const [busqueda, setBusqueda] = useState('')
  const caja = useRef<HTMLDivElement>(null)

  const cerrar = () => {
    setAbierta(false)
    setElegidas([])
    setBusqueda('')
  }
  const sumar = () => {
    if (elegidas.length === 0) return
    onSumar(elegidas)
    cerrar()
  }

  // En el computador se cierra con Escape y al tocar fuera (la fila que lo abre no cuenta como fuera)
  useEffect(() => {
    if (!abierta || !computador) return
    caja.current?.querySelector('input')?.focus({ preventScroll: true })
    caja.current?.querySelector('[role="dialog"]')?.scrollIntoView({ block: 'nearest' })
    const fuera = (e: PointerEvent) => {
      if (e.target instanceof Node && caja.current && !caja.current.contains(e.target)) {
        setAbierta(false)
        setElegidas([])
        setBusqueda('')
      }
    }
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setAbierta(false)
      setElegidas([])
      setBusqueda('')
    }
    document.addEventListener('pointerdown', fuera)
    document.addEventListener('keydown', tecla, true)
    return () => {
      document.removeEventListener('pointerdown', fuera)
      document.removeEventListener('keydown', tecla, true)
    }
  }, [abierta, computador])

  const visibles = candidatos.filter((p) => coincide(p, busqueda))
  const marcadas = new Set(elegidas)
  const alternar = (id: string, si: boolean) => setElegidas((antes) => (si ? [...antes.filter((x) => x !== id), id] : antes.filter((x) => x !== id)))
  const primero = candidatos.find((p) => p.id === elegidas[0])
  const textoBoton = elegidas.length === 0 || !primero ? t.boton : elegidas.length === 1 ? t.botonUno(primerNombre(primero)) : t.botonVarios(elegidas.length)

  const contenido = (
    <div className={estilosMenu.contenido}>
      <Buscador valor={busqueda} onCambio={setBusqueda} clase={estilosMenu.buscador} />
      <div className={estilosMenu.lista}>
        {visibles.map((p) => (
          <label key={p.id} className={estilosMenu.fila}>
            <input type="checkbox" className={estilosMenu.nativa} checked={marcadas.has(p.id)} onChange={(e) => alternar(p.id, e.target.checked)} />
            <Avatar persona={p} medida={32} />
            <span className={estilosMenu.textos}>
              <span className={estilosMenu.nombre}>{nombreCompleto(p)}</span>
            </span>
            <span className={estilosMenu.casilla} aria-hidden="true">
              <Icono nombre="check" medida={16} trazo={3} />
            </span>
          </label>
        ))}
        {busqueda.trim() !== '' && visibles.length === 0 && <div className={estilosMenu.nadie}>{textos.nadieCoincide(busqueda.trim())}</div>}
      </div>
      <div className={estilosMenu.pie}>
        <BotonPrincipal apagado={elegidas.length === 0} onClick={sumar}>
          {textoBoton}
        </BotonPrincipal>
      </div>
    </div>
  )

  return (
    <div ref={caja} className={estilos.caja}>
      <button type="button" className={estilos.fila} aria-expanded={abierta} onClick={() => (abierta ? cerrar() : setAbierta(true))}>
        <span className={estilos.mas} aria-hidden="true">
          <Icono nombre="mas" medida={18} trazo={2.25} />
        </span>
        <span className={estilos.texto}>{t.fila}</span>
      </button>
      {computador ? (
        abierta && (
          <div role="dialog" aria-label={t.titulo(nombreDelGrupo)} className={estilosMenu.menu}>
            {contenido}
          </div>
        )
      ) : (
        <Hoja abierta={abierta} etiqueta={t.titulo(nombreDelGrupo)} onCerrar={cerrar}>
          <TituloHoja>{t.titulo(nombreDelGrupo)}</TituloHoja>
          {contenido}
        </Hoja>
      )}
    </div>
  )
}
