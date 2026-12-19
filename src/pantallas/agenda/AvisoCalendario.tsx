import { useNavigate } from 'react-router'
import { Icono } from '../../componentes/Icono.tsx'
import { useTuCalendario } from '../../datos/agendas.ts'
import { useTextos } from '../../textos.ts'
import estilos from './AvisoCalendario.module.css'

// En la Agenda, mientras la sincronización esté encendida y tu calendario no esté listo: tus eventos no llegan a tu
// Google Calendar. «Arreglar» abre los pasos de Tu calendario (y ahí «volver» dice Agenda).
export function AvisoCalendario() {
  const t = useTextos().agenda.avisoCalendario
  const navigate = useNavigate()
  const { mio, paso } = useTuCalendario()
  if (!mio?.activa || !paso || paso === 'listo') return null
  return (
    <div className={estilos.franja}>
      <span className={estilos.icono}>
        <Icono nombre="alerta" medida={22} trazo={2} />
      </span>
      <p className={estilos.texto}>{t.texto}</p>
      <button type="button" className={estilos.arreglar} onClick={() => navigate('/perfil/calendario', { state: { desde: 'agenda' } })}>
        {t.arreglar}
      </button>
    </div>
  )
}
