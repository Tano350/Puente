import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { BotonBorde, BotonPrincipal, Fila, FilaInterruptor, Grupo, Hoja, TituloHoja } from '../../componentes/Controles.tsx'
import { ListaUno } from '../../componentes/ElegirUno.tsx'
import { Ficha } from '../../componentes/Ficha.tsx'
import { useMiCalendario } from '../../datos/agendas.ts'
import { useConectado } from '../../datos/conexion.ts'
import { useEventos } from '../../datos/eventos.ts'
import {
  conectar,
  desconectar,
  elegirCopia,
  guardarElegidos,
  mostrarElegidos,
  motivoDe,
  terminarConexion,
  useCalendariosMios,
  useCopias,
  useMisCalendarios,
  vueltaDeGoogle,
  type MotivoMisCalendarios,
} from '../../datos/misCalendarios.ts'
import { useTextos } from '../../textos.ts'
import estilos from './MisCalendarios.module.css'

export type ProblemaMio = MotivoMisCalendarios | 'parcial'

// La ficha «Mis calendarios» y su hoja: conectar tu Google, elegir qué calendarios ver aquí (solo tú los ves) y, si
// quieres, dejar en uno una copia de los eventos que creas. No aparece mientras el servidor no pueda conectarse a Google.
// Tu calendario «The Bridge» no viene en esa lista (ya llega por Tu calendario): va arriba, en su propia fila.
// "alTraer" es lo que falló al traer los bloques (lo sabe el Calendario, que los pide).
export function MisCalendarios({ yo, alTraer }: { yo: string; alTraer: ProblemaMio | null }) {
  const textos = useTextos()
  const t = textos.agenda.misCalendarios
  const navigate = useNavigate()
  const { data: delViaje } = useMiCalendario()
  const sinRed = !useConectado()
  const { data: estado } = useMisCalendarios(yo)
  const [abierta, setAbierta] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [fallo, setFallo] = useState<MotivoMisCalendarios | null>(null)
  const conectado = estado?.conectado === true
  const elegidos = estado?.elegidos ?? []
  const calendarios = useCalendariosMios(yo, abierta && conectado)

  // Lo que uno creó en Puente: si algo cambia, hay copias por guardar
  const { data: eventos } = useEventos()
  const mios = (eventos ?? []).filter((e) => e.creado_por === yo && e.organizador === yo && !e.desde_google).map((e) => `${e.id} ${e.cambiado_en}`).join()
  const copias = useCopias(yo, estado?.copiarEn ?? null, mios)

  const hacer = async (cambio: () => Promise<void>) => {
    if (ocupado || sinRed) return
    setOcupado(true)
    setFallo(null)
    try {
      await cambio()
    } catch (error) {
      setFallo(motivoDe(error))
    }
    setOcupado(false)
  }

  // Al volver de dar el permiso en Google, la hoja se abre sola para elegir los calendarios
  useEffect(() => {
    const vuelta = vueltaDeGoogle()
    if (!vuelta) return
    setAbierta(true)
    setOcupado(true)
    terminarConexion(yo, vuelta)
      .catch((error: unknown) => setFallo(motivoDe(error)))
      .finally(() => setOcupado(false))
  }, [yo])

  // Los interruptores cambian ya. Lo elegido se manda de a una vez: si cambias otro mientras tanto, va después.
  const porGuardar = useRef<string[] | null>(null)
  const guardando = useRef(false)
  const elegir = async (id: string, ver: boolean) => {
    if (sinRed) return
    const siguientes = ver ? [...elegidos, id] : elegidos.filter((e) => e !== id)
    mostrarElegidos(yo, siguientes)
    porGuardar.current = siguientes
    if (guardando.current) return
    guardando.current = true
    setFallo(null)
    try {
      while (porGuardar.current) {
        const ids = porGuardar.current
        porGuardar.current = null
        await guardarElegidos(yo, ids)
      }
    } catch (error) {
      porGuardar.current = null
      setFallo(motivoDe(error))
    }
    guardando.current = false
  }

  if (!estado?.disponible) return null
  const problema: ProblemaMio | null = fallo ?? (calendarios.isError ? motivoDe(calendarios.error) : conectado ? alTraer : null)
  const textoProblema = problema && t.problemas[problema]
  const vencio = problema === 'reconectar'
  return (
    <>
      <Ficha icono={textoProblema ? 'alerta' : 'google'} etiqueta={textoProblema ? `${t.titulo}. ${textoProblema}` : undefined} hoja onClick={() => setAbierta(true)}>
        {t.titulo}
      </Ficha>
      <Hoja abierta={abierta} etiqueta={t.titulo} onCerrar={() => setAbierta(false)}>
        <TituloHoja>{t.titulo}</TituloHoja>
        <div className={estilos.contenido}>
          {conectado && delViaje?.nombre && (
            <Grupo arriba={8}>
              <Fila
                etiqueta={delViaje.nombre}
                valor={delViaje.encontrado ? t.loVeElGrupo : textos.tuCalendario.estados.compartir}
                onClick={() => navigate('/perfil/calendario', { state: { desde: 'agenda' } })}
              />
            </Grupo>
          )}
          {!conectado && <p className={estilos.nota}>{t.paraQue}</p>}
          {textoProblema && (
            <p role="status" className={estilos.problema}>
              {textoProblema}
            </p>
          )}
          {!conectado && <p className={`${estilos.nota} ${estilos.avisoGoogle}`}>{t.avisoGoogle}</p>}
          {!conectado || vencio ? (
            <div className={estilos.boton}>
              <BotonPrincipal apagado={sinRed} ocupado={ocupado} onClick={() => void hacer(() => conectar(yo))}>
                {vencio ? t.conectarDeNuevo : t.conectar}
              </BotonPrincipal>
            </div>
          ) : (
            calendarios.data && (
              <>
                <p className={`${estilos.nota} ${estilos.deLaLista}`}>{t.soloTuLosVes}</p>
                <Grupo arriba={8}>
                  {calendarios.data.map((c) => (
                    <FilaInterruptor key={c.id} etiqueta={c.titulo} activo={elegidos.includes(c.id)} onCambio={(ver) => void elegir(c.id, ver)} />
                  ))}
                </Grupo>
                <h3 className={estilos.subtitulo}>{t.copia}</h3>
                <p className={estilos.nota}>{t.copiaQue}</p>
                {estado.puedeCopiar ? (
                  <ListaUno
                    etiqueta={t.copia}
                    opciones={[{ valor: null, texto: t.noCopiar }, ...calendarios.data.filter((c) => c.recibeCopias).map((c) => ({ valor: c.id, texto: c.titulo }))]}
                    elegida={estado.copiarEn}
                    onElegir={(id) => void hacer(() => elegirCopia(yo, id))}
                  />
                ) : (
                  <div className={estilos.boton}>
                    <BotonBorde onClick={() => void hacer(() => conectar(yo, true))}>{t.darPermiso}</BotonBorde>
                  </div>
                )}
                {estado.copiarEn && (copias.isError || copias.data?.fallo) && (
                  <p role="status" className={estilos.problema}>
                    {t.copiasPendientes}
                  </p>
                )}
              </>
            )
          )}
          {conectado && (
            <button type="button" className={estilos.desconectar} aria-disabled={ocupado || sinRed} onClick={() => void hacer(() => desconectar(yo))}>
              {t.desconectar}
            </button>
          )}
        </div>
      </Hoja>
    </>
  )
}
