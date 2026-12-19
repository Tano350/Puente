import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { Atras, Aviso, Titulo } from '../../componentes/Controles.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import { SinConexion } from '../../componentes/SinConexion.tsx'
import { useAviso } from '../../componentes/useAviso.ts'
import { elegirMiCalendario, ErrorDeCalendario, pedirBusqueda, useTuCalendario } from '../../datos/agendas.ts'
import { useSesion } from '../../datos/sesion.tsx'
import { useTextos } from '../../textos.ts'
import estilos from './TuCalendario.module.css'

const GOOGLE_CALENDAR = 'https://calendar.google.com/calendar/r/settings'

// Tu calendario: dos pasos, elegirlo y darle permiso a la cuenta de Puente para hacer cambios. Se abre desde Tu perfil
// y desde el aviso de la Agenda (que manda state { desde: 'agenda' }, para que «volver» diga adónde vuelve).
// Mientras falta algo, revisa solo cada 20 segundos y le pide a Puente que mire los calendarios cada minuto: lo que
// se hace en Google se ve aquí sin tocar nada.
export function TuCalendario() {
  const textos = useTextos()
  const sesion = useSesion()
  const navigate = useNavigate()
  const location = useLocation()
  const aviso = useAviso()
  const t = textos.tuCalendario
  const desde = (location.state as { desde?: string } | null)?.desde === 'agenda' ? 'agenda' : 'perfil'
  const [vigilar, setVigilar] = useState(true)
  const { mio, libres, paso, error } = useTuCalendario(vigilar)
  // «Cambiar» (con uno ya elegido) y «No está en la lista» (entre los que hay) abren otra vista del paso 1
  const [cambiando, setCambiando] = useState(false)
  const [sinListar, setSinListar] = useState(false)
  const [eligiendo, setEligiendo] = useState(false)
  const enviando = useRef(false)

  // Con todo listo ya no hay nada que esperar
  useEffect(() => {
    setVigilar(paso !== 'listo')
  }, [paso])
  useEffect(() => {
    if (!vigilar) return
    // Los errores no importan: se vuelve a intentar al minuto
    const buscar = () => void pedirBusqueda().catch(() => undefined)
    buscar()
    const reloj = window.setInterval(buscar, 60_000)
    return () => window.clearInterval(reloj)
  }, [vigilar])

  if (sesion.tipo !== 'dentro') return <Navigate to="/perfil" replace />
  const volver = () => navigate(desde === 'agenda' ? '/agenda' : '/perfil')

  const elegir = async (id: string, nombre: string) => {
    if (id === mio?.google_id) {
      setCambiando(false)
      return
    }
    if (enviando.current) return
    enviando.current = true
    setEligiendo(true)
    try {
      await elegirMiCalendario(id)
      setCambiando(false)
      setSinListar(false)
      aviso.mostrar(t.elegiste(nombre))
    } catch (e) {
      const motivo = e instanceof ErrorDeCalendario ? e.motivo : 'otro'
      aviso.mostrar(motivo === 'yaTieneDueno' ? t.yaTieneDueno : motivo === 'yaNoEsta' ? t.yaNoEsta : t.noSeEligio)
    } finally {
      enviando.current = false
      setEligiendo(false)
    }
  }

  const hecho1 = (paso === 'permiso' || paso === 'listo') && !cambiando
  const cuenta = mio?.cuenta ?? null

  // ---------- Paso 1 ----------
  const abrirGoogle = (
    <a className={estilos.google} href={GOOGLE_CALENDAR} target="_blank" rel="noopener noreferrer">
      <Icono nombre="compartir" medida={20} trazo={2.25} />
      {t.abrirGoogle}
    </a>
  )
  const copiar = async () => {
    if (!cuenta) return
    try {
      await navigator.clipboard.writeText(cuenta)
      aviso.mostrar(t.copiaste)
    } catch {
      // Sin permiso para copiar: el correo queda a la vista para copiarlo a mano
    }
  }
  const instrucciones = (
    <>
      <p className={estilos.enGoogle}>{t.enGoogle}</p>
      <ul className={estilos.puntos}>
        <li>{t.crear}</li>
        <li>
          {cuenta ? t.compartelo : t.compartelo2}
          {cuenta && (
            <span className={estilos.correo}>
              <span className={estilos.correoTexto}>{cuenta.slice(0, cuenta.indexOf('@') + 1)}<wbr />{cuenta.slice(cuenta.indexOf('@') + 1)}</span>
              <button type="button" className={estilos.copiar} aria-label={t.copiar} onClick={() => void copiar()}>
                <Icono nombre="copiar" medida={20} trazo={2} />
              </button>
            </span>
          )}
        </li>
        <li>{t.vuelve}</li>
      </ul>
      {abrirGoogle}
    </>
  )
  // Los libres y, si ya elegiste uno, el tuyo marcado
  const opciones = [...(mio?.google_id && mio.nombre ? [{ google_id: mio.google_id, nombre: mio.nombre }] : []), ...libres]
  const lista = (
    <>
      <div role="radiogroup" aria-label={t.calendarios} className={estilos.lista}>
        {opciones.map((c) => (
          <label key={c.google_id} className={estilos.opcion} aria-disabled={eligiendo}>
            <input type="radio" name="tu-calendario" className={estilos.radio} checked={c.google_id === mio?.google_id} disabled={eligiendo} onChange={() => void elegir(c.google_id, c.nombre)} />
            {c.nombre}
          </label>
        ))}
      </div>
      <button type="button" className={estilos.enlace} onClick={() => setSinListar(true)}>
        {t.noEsta}
      </button>
    </>
  )
  const guiaDesdeLista = (
    <>
      {instrucciones}
      {opciones.length > 0 && (
        <button type="button" className={estilos.enlace} onClick={() => setSinListar(false)}>
          {t.elige}
        </button>
      )}
    </>
  )

  let cuerpo1: ReactNode = null
  let titulo1: string = t.elige
  if (hecho1) {
    cuerpo1 = null
  } else if (paso === 'compartir') {
    titulo1 = t.compartir
    cuerpo1 = instrucciones
  } else if (paso !== null) {
    cuerpo1 = sinListar ? guiaDesdeLista : lista
    if (sinListar) titulo1 = t.compartir
  }

  // ---------- Paso 2 ----------
  const estado2 = paso === 'listo' ? 'hecho' : paso === 'permiso' ? 'activo' : 'apagado'

  return (
    <div className={estilos.pantalla}>
      <div className={estilos.desplazable}>
        <div className={estilos.volver}>
          <Atras texto={desde === 'agenda' ? textos.secciones.agenda : textos.perfil.titulo} onClick={volver} />
          <SinConexion />
        </div>
        <div className={estilos.contenido}>
          <Titulo>{t.titulo}</Titulo>
          {error && !mio ? (
            <p className={estilos.nota} role="alert">
              {textos.tuCalendario.noSeCargo}
            </p>
          ) : (
            paso !== null && (
              <>
                <ol className={estilos.pasos}>
                  <li className={estilos.paso} data-estado={hecho1 ? 'hecho' : 'activo'}>
                    <div className={estilos.cabeza}>
                      <Marca numero={1} hecho={hecho1} />
                      <div className={estilos.cabezaTexto}>
                        <h2 className={estilos.pasoTitulo}>{titulo1}</h2>
                        {hecho1 && <div className={estilos.sub}>{mio?.nombre}</div>}
                      </div>
                      {hecho1 && (
                        <button type="button" className={estilos.cambiar} onClick={() => setCambiando(true)}>
                          {t.cambiar}
                        </button>
                      )}
                    </div>
                    {cuerpo1 && <div className={estilos.cuerpo}>{cuerpo1}</div>}
                  </li>
                  <li className={estilos.paso} data-estado={estado2}>
                    <div className={estilos.cabeza}>
                      <Marca numero={2} hecho={estado2 === 'hecho'} />
                      <div className={estilos.cabezaTexto}>
                        <h2 className={estilos.pasoTitulo}>{t.permiso}</h2>
                        {estado2 === 'hecho' && <div className={estilos.sub}>{t.ponEventos}</div>}
                      </div>
                    </div>
                    {estado2 === 'activo' && (
                      <div className={estilos.cuerpo}>
                        <p className={estilos.texto}>{cuenta ? t.cambiaPermiso(cuenta) : t.cambiaPermiso2}</p>
                        {abrirGoogle}
                        <p className={estilos.loNota}>{t.loNota}</p>
                      </div>
                    )}
                  </li>
                </ol>
                {mio?.nombre && <p className={estilos.nota}>{t.grupoVe(mio.nombre)}</p>}
                {mio && !mio.activa && <p className={estilos.nota}>{t.apagada}</p>}
              </>
            )
          )}
        </div>
      </div>
      <Aviso texto={aviso.texto} />
    </div>
  )
}

// El número del paso; hecho, un círculo lleno con su visto bueno (y «listo» para el lector de pantalla)
function Marca({ numero, hecho }: { numero: number; hecho: boolean }) {
  const t = useTextos().tuCalendario
  return (
    <span className={estilos.marca} data-hecho={hecho}>
      {hecho ? (
        <>
          <Icono nombre="check" medida={18} trazo={2.5} />
          <span className={estilos.soloLector}>{t.hecho}</span>
        </>
      ) : (
        numero
      )}
    </span>
  )
}
