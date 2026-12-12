import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icono } from '../../componentes/Icono.tsx'
import { useEsComputador } from '../../componentes/useEsComputador.ts'
import { useTextos } from '../../textos.ts'
import estilos from './ClaudeYChatgpt.module.css'

// Los textos vienen en partes: las impares van en negrita (las rutas por los menús y el botón)
function Partes({ partes }: { partes: readonly string[] }) {
  return partes.map((parte, i) => (i % 2 === 1 ? <strong key={i} className={estilos.ruta}>{parte}</strong> : parte))
}

// Cómo conectar Puente a Claude o ChatGPT: la dirección para copiar y los pasos. El marco (pantalla propia o panel) lo pone Tu perfil.
export function ClaudeYChatgpt(): ReactNode {
  const { ia: textos } = useTextos()
  const esComputador = useEsComputador()
  const [copiada, setCopiada] = useState(false)
  const reloj = useRef<number | undefined>(undefined)
  // En el panel el título ya es un h2: los subtítulos bajan a h3
  const Subtitulo = esComputador ? 'h3' : 'h2'
  const direccion = `${window.location.origin}/mcp`
  useEffect(() => () => window.clearTimeout(reloj.current), [])
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(direccion)
    } catch {
      // Sin permiso para copiar: la dirección sigue a la vista para copiarla a mano
      return
    }
    setCopiada(true)
    window.clearTimeout(reloj.current)
    reloj.current = window.setTimeout(() => setCopiada(false), 2000)
  }
  return (
    <>
      <div className={estilos.direccion}>
        <div className={estilos.url} aria-label={textos.direccion} role="group">
          {direccion}
        </div>
        <button type="button" className={estilos.copiar} onClick={() => void copiar()}>
          <Icono nombre={copiada ? 'check' : 'copiar'} medida={18} trazo={2} />
          {copiada ? textos.copiada : textos.copiar}
        </button>
        {/* El botón cambia de nombre, pero eso no se anuncia: este aviso invisible sí */}
        <span role="status" className={estilos.soloLector}>
          {copiada ? textos.copiada : ''}
        </span>
      </div>
      <Subtitulo className={estilos.subtitulo}>{textos.conectar}</Subtitulo>
      <ol className={estilos.pasos}>
        <li className={estilos.paso}>{esComputador ? textos.abrir : textos.abrirEnElComputador}</li>
        <li className={estilos.paso}>
          <span className={estilos.linea}>
            <Partes partes={textos.dondeClaude} />
          </span>
          <span className={estilos.linea}>
            <Partes partes={textos.dondeChatgpt} />
          </span>
        </li>
        <li className={estilos.paso}>
          <Partes partes={textos.pegar} />
        </li>
      </ol>
      <Subtitulo className={estilos.subtitulo}>{textos.desconectar}</Subtitulo>
      <p className={estilos.texto}>
        <Partes partes={textos.comoDesconectar} />
      </p>
    </>
  )
}
