import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Avatar } from '../componentes/Avatar.tsx'
import { BotonBorde, BotonPrincipal } from '../componentes/Controles.tsx'
import { Tuerca } from '../componentes/Tuerca.tsx'
import { idDeConexion, responderConexion, revisarConexion, volverA, type App } from '../datos/conectar.ts'
import { nombreCompleto } from '../datos/nombres.ts'
import { useSesion, type Persona } from '../datos/sesion.tsx'
import { useTextos } from '../textos.ts'
import { Entrar } from './Entrar.tsx'
import estilos from './Conectar.module.css'

// «Permitir»: adonde Claude o ChatGPT mandan a la persona para que deje conectar su cuenta de Puente.
// Va fuera de Puerta y de Marco (sin barras ni lista de tareas): es un paso corto entre dos apps.

type Fase =
  | { tipo: 'revisando' }
  | { tipo: 'preguntar'; id: string; app: App }
  | { tipo: 'volviendo'; app: App }
  | { tipo: 'noSirve' }
  | { tipo: 'sinSenal' }

// El título de la pestaña, para quien usa lector de pantalla o tiene varias abiertas; al salir se deja el de siempre
function useTituloDePestana(titulo: string) {
  useEffect(() => {
    const anterior = document.title
    document.title = titulo
    return () => {
      document.title = anterior
    }
  }, [titulo])
}

function Cargando() {
  const textos = useTextos()
  return (
    <div className={estilos.cargando} role="status" aria-label={textos.cargando}>
      <Tuerca ancho={56} />
    </div>
  )
}

function Volviendo({ app }: { app: App }) {
  const { ia } = useTextos()
  return (
    <main className={estilos.pantalla}>
      <div className={estilos.centro}>
        <div className={estilos.volviendo} role="status">
          <Tuerca ancho={40} />
          {ia.volviendo(app)}
        </div>
      </div>
    </main>
  )
}

function Pregunta({ persona, app, alResponder }: { persona: Persona; app: App; alResponder: (permitir: boolean) => Promise<void> }) {
  const { ia } = useTextos()
  const [ocupado, setOcupado] = useState(false)
  const [fallo, setFallo] = useState(false)
  // Un segundo toque mientras responde no debe mandar otra respuesta
  const respondiendo = useRef(false)
  const responder = async (permitir: boolean) => {
    if (respondiendo.current) return
    respondiendo.current = true
    setOcupado(true)
    setFallo(false)
    try {
      await alResponder(permitir)
    } catch {
      setFallo(true)
      setOcupado(false)
      respondiendo.current = false
    }
  }
  return (
    <main className={estilos.pantalla}>
      <div className={estilos.centro}>
        <div className={estilos.quien}>
          <Avatar persona={persona} medida={44} />
          <span className={estilos.yo}>{nombreCompleto(persona)}</span>
        </div>
        <h1 className={estilos.titulo}>{ia.pregunta(app)}</h1>
        <p className={estilos.texto}>{ia.podra}</p>
      </div>
      <div className={estilos.botones}>
        <BotonPrincipal onClick={() => void responder(true)} ocupado={ocupado}>{ia.permitir}</BotonPrincipal>
        <BotonBorde onClick={() => void responder(false)}>{ia.cancelar}</BotonBorde>
        {fallo && (
          <div role="alert" className={estilos.nota}>
            {ia.noSePudo}
          </div>
        )}
      </div>
    </main>
  )
}

// Mismo cuerpo para «no sirve» y «sin señal»: la tuerca, lo que pasó y una salida
function SinSalida({ titulo, texto, children }: { titulo?: string; texto: string; children: ReactNode }) {
  return (
    <main className={estilos.pantalla}>
      <div className={estilos.centro}>
        <div className={estilos.marca}>
          <Tuerca ancho={44} />
        </div>
        {titulo && <h1 className={estilos.titulo}>{titulo}</h1>}
        <p className={titulo ? estilos.texto : estilos.titulo} role={titulo ? undefined : 'alert'}>
          {texto}
        </p>
      </div>
      <div className={estilos.botones}>{children}</div>
    </main>
  )
}

function Conectando({ persona }: { persona: Persona }) {
  const { ia, sinConexion } = useTextos()
  const navigate = useNavigate()
  const { search } = useLocation()
  // El id se lee una vez: se guarda en la pestaña por si hubo que entrar con Google antes
  const [id] = useState(() => idDeConexion(search))
  const [fase, setFase] = useState<Fase>(id ? { tipo: 'revisando' } : { tipo: 'noSirve' })
  const [intento, setIntento] = useState(0)
  useEffect(() => {
    if (!id) return
    let vigente = true
    setFase({ tipo: 'revisando' })
    revisarConexion(id).then(
      (conexion) => {
        if (!vigente) return
        if (conexion.tipo === 'volver') {
          // Ya lo había permitido: se vuelve sin preguntar
          setFase({ tipo: 'volviendo', app: conexion.app })
          volverA(conexion.url)
        } else {
          setFase(conexion)
        }
      },
      () => vigente && setFase({ tipo: 'sinSenal' }),
    )
    return () => {
      vigente = false
    }
  }, [id, intento])
  useTituloDePestana(fase.tipo === 'preguntar' ? ia.pregunta(fase.app) : fase.tipo === 'volviendo' ? ia.volviendo(fase.app) : ia.titulo)

  if (fase.tipo === 'revisando') return <Cargando />
  if (fase.tipo === 'volviendo') return <Volviendo app={fase.app} />
  if (fase.tipo === 'sinSenal')
    return (
      <SinSalida texto={sinConexion}>
        <BotonBorde onClick={() => setIntento((n) => n + 1)}>{ia.reintentar}</BotonBorde>
      </SinSalida>
    )
  if (fase.tipo === 'noSirve')
    return (
      <SinSalida titulo={ia.noSirve} texto={ia.deNuevo}>
        <BotonBorde onClick={() => navigate('/hoy')}>{ia.irAPuente}</BotonBorde>
      </SinSalida>
    )
  const { id: autorizacion, app } = fase
  return (
    <Pregunta
      persona={persona}
      app={app}
      alResponder={async (permitir) => {
        const url = await responderConexion(autorizacion, app, permitir)
        if (!url) {
          setFase({ tipo: 'noSirve' })
          return
        }
        setFase({ tipo: 'volviendo', app })
        volverA(url)
      }}
    />
  )
}

export function Conectar() {
  const sesion = useSesion()
  const { search } = useLocation()
  if (sesion.tipo === 'cargando') return <Cargando />
  if (sesion.tipo !== 'dentro') return <Entrar volverA={'/conectar' + search} />
  return <Conectando persona={sesion.persona} />
}
