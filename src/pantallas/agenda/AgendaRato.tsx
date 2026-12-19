import { useEffect, useRef, useState } from 'react'
import { Aviso, BotonBorde, BotonPrincipal, Hoja, Pista, TituloHoja } from '../../componentes/Controles.tsx'
import { useHoraDeChile } from '../../componentes/HoraDeChile.tsx'
import { useAviso } from '../../componentes/useAviso.ts'
import { useConectado } from '../../datos/conexion.ts'
import { borrarOcupado, marcarOcupado, marcarRatoPrivado, type Ocupado } from '../../datos/eventos.ts'
import { CHILE, conMayuscula, diaDeLaSemana, diaEn, diaLargo, hora } from '../../datos/fechas.ts'
import { useTextos } from '../../textos.ts'
import estilos from './AgendaRato.module.css'

type Props = { rato: Ocupado | null; computador: boolean; onCerrar: () => void }

// Un rato ocupado abierto desde el Día o la Semana: cuándo es, «Privado» y "Borrar rato ocupado", con aviso y "Deshacer".
// Cada vista lo deja siempre puesto: así el aviso sigue en pantalla después de cerrar la hoja.
export function AgendaRato({ rato, computador, onCerrar }: Props) {
  const textos = useTextos()
  const t = textos.agenda.rato
  const [chile] = useHoraDeChile()
  const aviso = useAviso()
  const sinRed = !useConectado()
  const [borrando, setBorrando] = useState(false)
  // «Privado» cambia ya en la hoja; si no se guarda, vuelve a como estaba
  const [privado, setPrivado] = useState<{ id: string; valor: boolean } | null>(null)
  const esPrivado = (r: Ocupado) => (privado?.id === r.id ? privado.valor : r.privado)
  // Al abrirse, el foco entra a la hoja; al cerrarse, la hoja lo devuelve al rato (si sigue ahí)
  const contenido = useRef<HTMLDivElement>(null)
  const abierto = rato?.id
  useEffect(() => {
    if (abierto) contenido.current?.focus({ preventScroll: true })
  }, [abierto])

  // "Deshacer" lo vuelve a marcar con el mismo nombre y la misma hora
  const devolver = async ({ titulo, inicio, fin, privado }: Ocupado) => {
    aviso.cerrar()
    try {
      await marcarOcupado({ titulo, inicio, fin, privado })
    } catch {
      aviso.mostrar(textos.noSeGuardo)
    }
  }
  const cambiarPrivado = async (r: Ocupado, valor: boolean) => {
    if (sinRed) return
    setPrivado({ id: r.id, valor })
    try {
      await marcarRatoPrivado(r.id, valor)
    } catch {
      setPrivado({ id: r.id, valor: !valor })
      aviso.mostrar(textos.agenda.privado.noSeCambio)
    }
  }
  const borrar = async (borrado: Ocupado) => {
    setBorrando(true)
    try {
      await borrarOcupado(borrado.id)
      aviso.mostrar(t.borraste(borrado.titulo), () => void devolver(borrado))
    } catch {
      aviso.mostrar(textos.noSeGuardo)
    }
    setBorrando(false)
    onCerrar()
  }

  // El día y las horas en California; con "Hora de Chile", también allá (como en el boleto)
  const cuando = (r: Ocupado) => t.cuando(conMayuscula(diaLargo(diaEn(r.inicio))), t.horario(hora(r.inicio), hora(r.fin)))
  const enChile = (r: Ocupado) => {
    const horario = t.horario(hora(r.inicio, CHILE), hora(r.fin, CHILE))
    const dia = diaEn(r.inicio, CHILE)
    return textos.agenda.enChile(dia === diaEn(r.inicio) ? horario : t.delDia(horario, diaDeLaSemana(dia)))
  }

  return (
    <>
      <Hoja abierta={rato !== null} etiqueta={rato?.titulo ?? ''} onCerrar={onCerrar}>
        {rato && (
          <div ref={contenido} tabIndex={-1} className={estilos.contenido}>
            <TituloHoja>{rato.titulo}</TituloHoja>
            <div className={estilos.cuando}>{cuando(rato)}</div>
            {chile && <div className={estilos.chile}>{enChile(rato)}</div>}
            <div className={estilos.privado}>
              <span className={estilos.privadoTexto}>
                {textos.agenda.privado.privado}
                <span id="rato-privado-nota" className={estilos.privadoNota}>
                  {esPrivado(rato) ? textos.agenda.privado.grupoSoloVe : textos.agenda.privado.grupoVeTitulo(rato.titulo)}
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={esPrivado(rato)}
                aria-label={textos.agenda.privado.privado}
                aria-describedby="rato-privado-nota"
                aria-disabled={sinRed}
                className={estilos.interruptor}
                onClick={() => void cambiarPrivado(rato, !esPrivado(rato))}
              >
                <Pista activo={esPrivado(rato)} />
              </button>
            </div>
            <div className={estilos.botones}>
              {/* Lo borrado guarda si era privado: "Deshacer" lo devuelve igual */}
              <BotonPrincipal peligro apagado={sinRed} ocupado={borrando} onClick={() => void borrar({ ...rato, privado: esPrivado(rato) })}>
                {t.borrar}
              </BotonPrincipal>
              <BotonBorde onClick={onCerrar}>{textos.cerrar}</BotonBorde>
            </div>
            {sinRed && <p className={estilos.sinRed}>{t.sinRedBorrar}</p>}
          </div>
        )}
      </Hoja>
      <Aviso texto={aviso.texto} onDeshacer={aviso.deshacer} conPanel={computador} />
    </>
  )
}
