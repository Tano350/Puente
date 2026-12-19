import { useRef, useState } from 'react'
import { BotonPrincipal, Hoja, TituloHoja } from '../../componentes/Controles.tsx'
import { useTuCalendario } from '../../datos/agendas.ts'
import { useConectado } from '../../datos/conexion.ts'
import { useSesion } from '../../datos/sesion.tsx'
import { useTextos } from '../../textos.ts'
import estilos from './AvisoAgenda.module.css'

// El aviso de una vez, al entrar a la Agenda: hasta que tocas «Entendido», el grupo ve todo lo tuyo como «Ocupado».
// Si lo bajas sin tocarlo, vuelve la próxima vez que abras la Agenda.
export function AvisoAgenda() {
  const textos = useTextos()
  const sesion = useSesion()
  const sinRed = !useConectado()
  const { mio } = useTuCalendario()
  const [bajado, setBajado] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [fallo, setFallo] = useState(false)
  const enviando = useRef(false)
  if (sesion.tipo !== 'dentro') return null
  const t = textos.agenda.avisoAgenda

  const entendido = async () => {
    if (enviando.current) return
    enviando.current = true
    setGuardando(true)
    setFallo(false)
    try {
      await sesion.actualizar({ aviso_agenda_en: new Date().toISOString() })
    } catch {
      setFallo(true)
    } finally {
      enviando.current = false
      setGuardando(false)
    }
  }

  return (
    <Hoja abierta={sesion.persona.aviso_agenda_en === null && !bajado} etiqueta={t.titulo} onCerrar={() => setBajado(true)}>
      <TituloHoja>{t.titulo}</TituloHoja>
      <p className={estilos.texto}>{mio?.nombre ? t.conCalendario(mio.nombre) : t.sinCalendario}</p>
      <p className={estilos.texto}>{t.ocultar}</p>
      <div className={estilos.boton}>
        <BotonPrincipal apagado={sinRed} ocupado={guardando} onClick={() => void entendido()}>
          {t.entendido}
        </BotonPrincipal>
      </div>
      {/* Sin conexión no se puede guardar: el botón queda apagado y la nota dice por qué */}
      {sinRed && <p className={estilos.nota}>{textos.agenda.avisoAgenda.sinRed}</p>}
      {fallo && (
        <p className={estilos.nota} role="alert">
          {textos.noSeGuardo}
        </p>
      )}
    </Hoja>
  )
}
