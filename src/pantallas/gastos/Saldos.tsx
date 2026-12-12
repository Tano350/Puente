import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { Avatar } from '../../componentes/Avatar.tsx'
import { Aviso } from '../../componentes/Controles.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import { useAviso } from '../../componentes/useAviso.ts'
import { estaConectado } from '../../datos/conexion.ts'
import { deshacerPago, esYaMarcado, marcarPagado, marcarRecibido, plata, type Pago, type Transferencia } from '../../datos/gastos.ts'
import { Brillo, chispas, chispasDesde, empujon, NIVEL, Numero, sinMovimiento, sonar, vibrar } from '../../movimiento/index.ts'
import { useTextos, type Textos } from '../../textos.ts'
import { Flecha, Saldar } from './Saldar.tsx'
import { useSaldos, type Saldos } from './SaldosDatos.ts'
import estilos from './Saldos.module.css'

// Los saldos: tu tarjeta ("Debes US$ 84,00 · A Diego" con "Saldar", "Te deben" o "Estás al día"), los saldos de todos
// y "Cómo saldar", donde quien recibe marca "Me pagó". En el celular, la tarjeta va arriba de la lista y lo demás en la
// pestaña Saldos; en el computador, todo va siempre a la derecha. Ninguna pieza trae margen por fuera: lo pone quien las ubica.

// En las listas todo es en dólares, así que los montos van sin "US$"
const sinMoneda = (centavos: number) => plata(Math.abs(centavos)).replace('US$ ', '')
// El monto que corre: Numero entrega centavos con decimales mientras rueda
const centavos = (n: number) => plata(Math.round(n))
const colorDe = (variable: string) => getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || '#ff8a4c'
const signo = (centavos: number) => (centavos > 0 ? 'mas' : centavos < 0 ? 'menos' : 'cero')
// La palabra chica sobre el monto: "le deben" / "debe" (o "te deben" / "debes", si el saldo es tuyo)
const palabraDeSaldo = (t: Textos['gastos']['saldos'], centavos: number, tuyo: boolean) =>
  centavos > 0 ? (tuyo ? t.teDebenCorto : t.leDeben) : tuyo ? t.debesCorto : t.debe

type Situacion = { tipo: 'debes' | 'teDeben' | 'alDia'; titulo: string; monto: number; detalle: string | null }

// Lo que dice tu tarjeta: cuánto debes y a quiénes, cuánto te deben (quiénes se ve en Cómo saldar) o que estás al día
// (con tu último pago)
function situacion(datos: Saldos, textos: Textos, compacta: boolean): Situacion {
  const t = textos.gastos.saldos
  // Hasta dos nombres ("Diego y Martina"); si son más, cuántos
  const quienes = (ids: string[]) => (ids.length > 2 ? t.personas(ids.length) : textos.y(ids.map(datos.nombre)))
  if (datos.mio < 0) {
    const a = datos.debes.map((x) => x.a)
    const detalle = a.length === 0 ? null : compacta ? t.transfierele(quienes(a), a.length > 1) : t.a(quienes(a))
    return { tipo: 'debes', titulo: t.debes, monto: -datos.mio, detalle }
  }
  if (datos.mio > 0) return { tipo: 'teDeben', titulo: t.teDeben, monto: datos.mio, detalle: null }
  const ultimo = datos.ultimoTuyo
  return { tipo: 'alDia', titulo: t.alDia, monto: 0, detalle: ultimo ? t.transferiste(plata(ultimo.monto), datos.nombre(ultimo.a)) : null }
}

// "Deshacer" borra el pago recién marcado; necesita conexión, igual que marcarlo
function useDeshacerPago(aviso: ReturnType<typeof useAviso>) {
  const textos = useTextos()
  return async (pago: Pago) => {
    if (!estaConectado()) return aviso.mostrar(textos.gastos.saldos.necesitasConexion)
    aviso.cerrar()
    try {
      await deshacerPago(pago.id)
    } catch {
      aviso.mostrar(textos.noSeGuardo)
    }
  }
}

// Los billetes de la tarjeta de la pestaña Saldos
function Billetes() {
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 11a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM12 14a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M17 9V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
    </svg>
  )
}

// Tu tarjeta, con "Saldar" (hoja o panel) y su aviso. La de arriba de la lista lleva el monto grande a la derecha;
// la de la pestaña Saldos ("compacta") es una fila con ícono y un "Saldar" chico.
function Tarjeta({ datos, computador, compacta = false, abrirSaldar = false, onSaldarAbierto }: { datos: Saldos; computador: boolean; compacta?: boolean; abrirSaldar?: boolean; onSaldarAbierto?: () => void }) {
  const textos = useTextos()
  const t = textos.gastos.saldos
  const aviso = useAviso()
  const location = useLocation()
  // Quien llega pidiendo "Saldar" (por ejemplo, desde Hoy) lo encuentra abierto; avisa para que no se reabra al volver a esta vista
  const [saldando, setSaldando] = useState(abrirSaldar)
  useEffect(() => {
    if (abrirSaldar) onSaldarAbierto?.()
  }, [abrirSaldar, onSaldarAbierto])
  const [marcando, setMarcando] = useState<Transferencia | null>(null)
  const [donde, setDonde] = useState(location.key)
  const puedeSaldar = datos.mio < 0 && datos.pagables.length > 0
  // Se abre un panel a la vez: abrir un gasto, anotar uno o la rendición (todos cambian la dirección) cierra "Saldar"
  if (donde !== location.key) {
    setDonde(location.key)
    setSaldando(false)
  }
  // Si ya no queda nada que saldar (alguien cambió un gasto), "Saldar" no queda pendiente de volver a abrirse solo
  if (saldando && !marcando && !puedeSaldar) setSaldando(false)
  const real = situacion(datos, textos, compacta)
  // Al marcar un pago, la tarjeta se queda con lo de antes mientras el monto corre hasta su valor nuevo
  const [retenida, setRetenida] = useState<Situacion | null>(null)
  const anterior = useRef(real)
  const pagoEn = useRef(0)
  const tarjeta = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const antes = anterior.current
    anterior.current = real
    if (antes.tipo === 'debes' && real.monto < antes.monto && performance.now() - pagoEn.current < 5000 && !sinMovimiento()) {
      setRetenida(real.tipo !== 'debes' ? antes : null)
    } else if (real.monto > 0) setRetenida(null)
  }, [real.monto, real.tipo]) // oxlint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = tarjeta.current?.querySelector<HTMLElement>('[data-monto]') ?? null
    if (!retenida || !el) return
    const fichas = window.setInterval(() => chispasDesde(el, { forma: 'ficha', colores: [colorDe('--en-contra'), colorDe('--cinta')], cantidad: 0.25, abanico: Math.PI * 1.2, velocidad: 240 }), 90)
    const fin = window.setTimeout(() => {
      window.clearInterval(fichas)
      setRetenida(null)
      empujon(tarjeta.current ?? el, { s: 2 })
      chispasDesde(tarjeta.current ?? el, { colores: [colorDe('--a-favor')], cantidad: 0.7, velocidad: 380 })
      sonar('exito')
      vibrar([12, 40, 20])
    }, NIVEL.rodarMs + 150)
    return () => {
      window.clearInterval(fichas)
      window.clearTimeout(fin)
    }
  }, [retenida])
  const s = retenida ? { ...retenida, monto: real.monto } : real
  const hayMonto = s.monto > 0 || retenida !== null

  const deshacer = useDeshacerPago(aviso)
  const marcar = async (transferencia: Transferencia) => {
    setMarcando(transferencia)
    pagoEn.current = performance.now()
    try {
      const pago = await marcarPagado(transferencia.a, transferencia.monto)
      aviso.mostrar(t.pagaste(datos.nombre(transferencia.a)), () => void deshacer(pago))
    } catch (error) {
      aviso.mostrar(esYaMarcado(error) ? t.yaEstabaMarcado : textos.noSeGuardo)
    }
    setMarcando(null)
    setSaldando(false)
  }

  const saldar = (
    <button type="button" className={compacta ? estilos.saldarChico : estilos.saldar} onClick={() => setSaldando(true)}>
      {t.saldar}
    </button>
  )
  return (
    <>
      {compacta ? (
        <div ref={tarjeta} className={estilos.compacta} data-carta>
          <span className={estilos.icono}>
            <Billetes />
          </span>
          <div className={estilos.situacion}>
            <div className={estilos.titulo}>
              {s.titulo}
              {hayMonto && ' '}
              {/* Siempre está puesto (escondido si no hay deuda), para que al volver la deuda el número corra hacia arriba */}
              <span data-monto className={estilos.montoEnTitulo} data-tipo={s.tipo} hidden={!hayMonto}>
                <Numero valor={s.monto} formato={centavos} />
              </span>
            </div>
            {s.detalle && <div className={estilos.detalle}>{s.detalle}</div>}
          </div>
          {puedeSaldar && saldar}
          <Brillo />
        </div>
      ) : (
        <div ref={tarjeta} className={estilos.tarjeta} data-computador={computador} data-carta>
          <div className={estilos.fila}>
            <div className={estilos.situacion}>
              <div className={estilos.titulo}>{s.titulo}</div>
              {s.detalle && <div className={estilos.detalle}>{s.detalle}</div>}
            </div>
            <div data-monto className={estilos.monto} data-tipo={s.tipo} hidden={!hayMonto}>
              <Numero valor={s.monto} formato={centavos} />
            </div>
          </div>
          {puedeSaldar && saldar}
          <Brillo />
        </div>
      )}
      {saldando && <Saldar datos={datos} computador={computador} marcando={marcando} onMarcar={(x) => void marcar(x)} onCerrar={() => setSaldando(false)} />}
      {/* En el celular, sobre el botón "Anotar gasto"; en el computador, centrado en la lista (la columna de la derecha queda a la vista) */}
      <Aviso texto={aviso.texto} onDeshacer={aviso.deshacer} sobrePie={!computador} conPanel={computador} />
    </>
  )
}

// Los saldos de todos, del que más le deben al que más debe: "+171,90" en verde, "−9,40" en naranja o "Al día"
function ListaSaldos({ datos, enColumna }: { datos: Saldos; enColumna: boolean }) {
  const textos = useTextos()
  return (
    <div className={enColumna ? estilos.columna : undefined}>
      <h2 className={estilos.rotulo}>{textos.gastos.saldos.titulo}</h2>
      <ul className={estilos.lista}>
        {datos.gente.map(({ persona, saldo }) => {
          const tuyo = persona.id === datos.yo
          return (
            <li key={persona.id} className={estilos.persona} data-reparte>
              {tuyo ? (
                <span className={estilos.tuAvatar} aria-hidden="true">
                  {textos.gastos.tu}
                </span>
              ) : (
                <Avatar persona={persona} medida={enColumna ? 28 : 34} />
              )}
              <span className={estilos.nombre} data-tu={tuyo}>
                {datos.nombre(persona.id)}
              </span>
              <span className={estilos.saldo} data-signo={signo(saldo)}>
                {saldo === 0 ? (
                  textos.gastos.saldos.alDiaCorto
                ) : (
                  <>
                    <span className={estilos.saldoPalabra}>{palabraDeSaldo(textos.gastos.saldos, saldo, tuyo)}</span>
                    {sinMoneda(saldo)}
                  </>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// Las transferencias que faltan (las tuyas primero, marcadas) y, después, las ya pagadas con un check. En las que te
// transfieren, "Me pagó" marca que ya te llegó: la fila pasa a las pagadas y el aviso trae "Deshacer".
function ComoSaldar({ datos, computador }: { datos: Saldos; computador: boolean }) {
  const textos = useTextos()
  const t = textos.gastos.saldos
  const aviso = useAviso()
  const deshacer = useDeshacerPago(aviso)
  const [marcando, setMarcando] = useState<ReadonlySet<string>>(new Set())
  const lista = useRef<HTMLUListElement>(null)
  const titulo = useRef<HTMLHeadingElement>(null)
  // Al marcar, la fila pasa a las pagadas y su botón se va: si tenía el foco, sigue en el próximo "Me pagó" o en el título
  const marcado = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!marcado.current || marcado.current.isConnected) return
    marcado.current = null
    if (document.activeElement && document.activeElement !== document.body) return
    ;(lista.current?.querySelector<HTMLElement>('[data-me-pago]') ?? titulo.current)?.focus({ preventScroll: true })
  })
  if (datos.pendientes.length === 0 && datos.hechos.length === 0) return null

  const clave = (x: Transferencia) => `${x.de}-${x.a}`
  const mePago = async (x: Transferencia, boton: HTMLElement) => {
    if (marcando.has(clave(x))) return
    if (!estaConectado()) return aviso.mostrar(t.necesitasConexion)
    const caja = boton.getBoundingClientRect()
    setMarcando((antes) => new Set(antes).add(clave(x)))
    try {
      const pago = await marcarRecibido(x.de, x.monto)
      marcado.current = boton
      chispas(caja.left + caja.width / 2, caja.top + caja.height / 2, { cantidad: 0.6 })
      sonar('exito')
      vibrar([10, 30, 16])
      aviso.mostrar(t.tePago(datos.nombre(x.de)), () => void deshacer(pago))
    } catch (error) {
      aviso.mostrar(esYaMarcado(error) ? t.yaEstabaMarcado : textos.noSeGuardo)
    }
    setMarcando((antes) => {
      const despues = new Set(antes)
      despues.delete(clave(x))
      return despues
    })
  }

  // Para lectores de pantalla va la frase entera ("Le transfieres US$ 84,00 a Diego."); la flecha es solo para la vista
  const quien = (id: string) => (id === datos.yo ? null : datos.nombre(id))
  const fila = (llave: string, de: string, a: string, monto: number, hecha: boolean, x?: Transferencia) => (
    <li key={llave} className={estilos.transferencia} data-tuya={de === datos.yo || a === datos.yo} data-hecha={hecha} data-reparte>
      <span className={estilos.oculto}>{t.frase(quien(de), quien(a), plata(monto), hecha)}</span>
      <span className={estilos.quienes} aria-hidden="true">
        <span className={estilos.quien}>{datos.nombre(de)}</span>
        <span className={estilos.flecha}>
          <Flecha medida={16} />
        </span>
        <span className={estilos.quien}>{datos.nombre(a)}</span>
      </span>
      <span className={estilos.cuanto} aria-hidden="true">
        {sinMoneda(monto)}
      </span>
      <span className={estilos.marca}>
        {hecha ? (
          <Icono nombre="check" medida={18} trazo={2.5} />
        ) : x && a === datos.yo ? (
          <button
            type="button"
            data-me-pago
            className={estilos.mePago}
            aria-label={t.mePagoDe(datos.nombre(de))}
            aria-disabled={marcando.has(llave)}
            onClick={(e) => void mePago(x, e.currentTarget)}
          >
            {t.mePago}
          </button>
        ) : null}
      </span>
    </li>
  )
  return (
    <>
      <h2 ref={titulo} tabIndex={-1} className={estilos.rotulo}>
        {t.comoSaldar}
      </h2>
      {/* Si hay "Me pagó", todas las filas le dejan su lugar, para que los montos queden alineados */}
      <ul ref={lista} className={estilos.transferencias} data-con-boton={datos.teDeben.length > 0}>
        {datos.pendientes.map((x) => fila(clave(x), x.de, x.a, x.monto, false, x))}
        {datos.hechos.map((p) => fila(p.id, p.de, p.a, p.monto, true))}
      </ul>
      <Aviso texto={aviso.texto} onDeshacer={aviso.deshacer} sobrePie={!computador} conPanel={computador} />
    </>
  )
}

// Tu situación: va arriba de la lista en el celular y arriba de la columna de la derecha en el computador.
// "Saldar" abre su hoja y, al marcar el pago, muestra su aviso con "Deshacer".
export function TarjetaSaldo({ computador, abrirSaldar, onSaldarAbierto }: { computador: boolean; abrirSaldar?: boolean; onSaldarAbierto?: () => void }) {
  const datos = useSaldos()
  if (!datos) return null
  return <Tarjeta datos={datos} computador={computador} abrirSaldar={abrirSaldar} onSaldarAbierto={onSaldarAbierto} />
}

// En el celular, la pestaña Saldos: tu tarjeta, los saldos de todos y "Cómo saldar".
// En el computador, con "enColumna", los saldos de todos y "Cómo saldar", que van siempre a la derecha, bajo tu tarjeta.
export function VistaSaldos({ computador, enColumna = false, abrirSaldar, onSaldarAbierto }: { computador: boolean; enColumna?: boolean; abrirSaldar?: boolean; onSaldarAbierto?: () => void }) {
  const datos = useSaldos()
  if (!datos) return null
  if (enColumna)
    return (
      <>
        <ListaSaldos datos={datos} enColumna />
        <ComoSaldar datos={datos} computador={computador} />
      </>
    )
  return (
    <div>
      <Tarjeta datos={datos} computador={computador} compacta abrirSaldar={abrirSaldar} onSaldarAbierto={onSaldarAbierto} />
      <ListaSaldos datos={datos} enColumna={false} />
      <ComoSaldar datos={datos} computador={computador} />
    </div>
  )
}
