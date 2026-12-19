import { useState } from 'react'
import { BotonBorde, BotonPrincipal, CampoFecha, CampoTexto } from '../../componentes/Controles.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import { cambiarContacto, type Contacto } from '../../datos/contactos.ts'
import { diaEn, hora, hoyEnCalifornia } from '../../datos/fechas.ts'
import type { Evento } from '../../datos/eventos.ts'
import { useTextos } from '../../textos.ts'
import { diaDeTarea } from '../tareas/comun.ts'
import estilos from './ProximoPaso.module.css'

// Lo mismo que acepta la base
const LARGO = 200

type Avisos = { mostrar: (texto: string, deshacer?: () => void) => void; cerrar: () => void }

// El próximo paso con un contacto y, si tiene, para cuándo es. Lo ven todos los que ven el contacto y lo cambian los
// mismos que pueden cambiarlo.
export function ProximoPaso({ contacto, puede, sinRed, aviso }: { contacto: Contacto; puede: boolean; sinRed: boolean; aviso: Avisos }) {
  const textos = useTextos()
  const t = textos.contactos.proximoPaso
  const [escribiendo, setEscribiendo] = useState(false)
  const [paso, setPaso] = useState('')
  const [fecha, setFecha] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const tiene = Boolean(contacto.siguiente_paso)
  if (!tiene && (!puede || contacto.etapa === 'descartado')) return null
  const campo = `paso-${contacto.id}`

  const escribir = () => {
    if (sinRed) return
    setPaso(contacto.siguiente_paso ?? '')
    setFecha(contacto.siguiente_fecha ?? null)
    setEscribiendo(true)
  }
  const dejar = async (nuevo: string | null, para: string | null) => {
    if (sinRed || ocupado) return false
    setOcupado(true)
    try {
      await cambiarContacto(contacto.id, { siguiente_paso: nuevo, siguiente_fecha: para })
      setEscribiendo(false)
      return true
    } catch {
      aviso.mostrar(textos.noSeGuardo)
      return false
    } finally {
      setOcupado(false)
    }
  }
  const guardar = () => {
    if (paso.trim()) void dejar(paso.trim(), fecha)
  }
  const quitar = async () => {
    const antes = { siguiente_paso: contacto.siguiente_paso, siguiente_fecha: contacto.siguiente_fecha }
    if (await dejar(null, null)) aviso.mostrar(t.quitaste, () => void cambiarContacto(contacto.id, antes).then(aviso.cerrar, () => aviso.mostrar(textos.noSeGuardo)))
  }

  return (
    <section className={estilos.paso} aria-label={t.titulo}>
      <div className={estilos.cabeza}>
        <span className={estilos.rotulo}>{t.titulo}</span>
        {puede && !escribiendo && (
          <button type="button" className={estilos.cambiar} aria-label={tiene ? t.cambiarPaso : t.agregarPaso} aria-disabled={sinRed} onClick={escribir}>
            <Icono nombre={tiene ? 'lapiz' : 'mas'} medida={16} trazo={2.25} />
            {tiene ? t.cambiar : t.agregar}
          </button>
        )}
      </div>
      {escribiendo ? (
        // Ctrl o Cmd + Enter guarda, como en las notas
        <div
          className={estilos.redactar}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) guardar()
          }}
        >
          <label htmlFor={campo} className={estilos.oculto}>
            {t.titulo}
          </label>
          <CampoTexto id={campo} valor={paso} onCambio={(valor) => setPaso(valor.replace(/\s*\n\s*/g, ' ').slice(0, LARGO))} multilinea autoFocus />
          <div className={estilos.fecha}>
            <CampoFecha id={`${campo}-fecha`} etiqueta={t.paraCuando} valor={fecha} onCambio={setFecha} />
            {fecha && (
              <button type="button" className={estilos.enlace} onClick={() => setFecha(null)}>
                {t.quitarFecha}
              </button>
            )}
          </div>
          <div className={estilos.botones}>
            <BotonPrincipal apagado={sinRed || !paso.trim()} ocupado={ocupado} onClick={guardar}>
              {textos.guardar}
            </BotonPrincipal>
            <BotonBorde onClick={() => setEscribiendo(false)}>{textos.cancelar}</BotonBorde>
          </div>
          {tiene && (
            <button type="button" className={estilos.enlace} aria-disabled={sinRed || ocupado} onClick={() => void quitar()}>
              {t.quitar}
            </button>
          )}
        </div>
      ) : (
        tiene && (
          <div className={estilos.tarjeta}>
            <Paso contacto={contacto} />
          </div>
        )
      )}
    </section>
  )
}

// El paso y para cuándo es: "Para el viernes 15", o "Venció el domingo 8" en naranjo, como en Tareas
function Paso({ contacto }: { contacto: Contacto }) {
  const t = useTextos().tareas.comun
  const hoy = hoyEnCalifornia()
  const para = contacto.siguiente_fecha
  const vencido = Boolean(para && para < hoy)
  return (
    <>
      <span className={estilos.texto}>{contacto.siguiente_paso}</span>
      {para && (
        <span className={estilos.para} data-vencido={vencido || undefined}>
          {(vencido ? t.vencio : t.paraEl)(diaDeTarea(para, hoy))}
        </span>
      )}
    </>
  )
}

// Lo que viene con un contacto, en la lista de «Seguimiento»: el próximo paso y la próxima reunión
export function LoQueViene({ contacto, reunion }: { contacto: Contacto; reunion?: Evento }) {
  const t = useTextos().contactos.lista
  if (!contacto.siguiente_paso && !reunion) return null
  const hoy = hoyEnCalifornia()
  const dia = reunion && diaEn(reunion.inicio)
  return (
    <span className={estilos.viene}>
      {contacto.siguiente_paso && <Paso contacto={contacto} />}
      {reunion && dia && (
        <span className={estilos.reunion}>
          <Icono nombre="agenda" medida={15} trazo={2} />
          {t.reunion(dia === hoy ? null : diaDeTarea(dia, hoy), hora(reunion.inicio))}
        </span>
      )}
    </span>
  )
}

// La próxima reunión de cada contacto: su primer evento que todavía no empieza
export function proximasReuniones(eventos: readonly Evento[], desde: string): Map<string, Evento> {
  const primeras = new Map<string, Evento>()
  for (const evento of eventos) {
    if (!evento.contacto || evento.cancelado_en || Date.parse(evento.inicio) < Date.parse(desde)) continue
    const otra = primeras.get(evento.contacto)
    if (!otra || Date.parse(evento.inicio) < Date.parse(otra.inicio)) primeras.set(evento.contacto, evento)
  }
  return primeras
}

// En «Seguimiento», lo que vence antes va primero; lo que no tiene fecha, al final por nombre
export function porVencer(a: Contacto, b: Contacto): number {
  return (a.siguiente_fecha ?? '9999').localeCompare(b.siguiente_fecha ?? '9999') || a.nombre.localeCompare(b.nombre, 'es')
}
