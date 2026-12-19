import { Fragment, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Aviso } from '../../componentes/Controles.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import { PanelEncima } from '../../componentes/Paneles.tsx'
import { useAviso } from '../../componentes/useAviso.ts'
import { estaConectado, useConectado } from '../../datos/conexion.ts'
import { consultas } from '../../datos/consultas.ts'
import { plata, prepararBoleta, puedeCambiarBoleta, quitarBoleta, rendir, subirBoleta, type Gasto } from '../../datos/gastos.ts'
import { useIdioma } from '../../datos/idioma.ts'
import { nombreCompleto } from '../../datos/nombres.ts'
import { useSesion } from '../../datos/sesion.tsx'
import { Brillo, chispasDesde, empujon, Numero } from '../../movimiento/index.ts'
import { useTextos } from '../../textos.ts'
import { useFiltroGrupo } from './FiltroDatos.ts'
import { FiltroGrupo } from './FiltroGrupo.tsx'
import { diaDelGasto, resumir, usePorRendir, useSinParte, type PorRendir } from './RendicionDatos.ts'
import { descargarRendicion } from './RendicionPdf.ts'
import estilos from './Rendicion.module.css'

// La rendición (forma "Lista"): arriba "Vas a rendir" con el total y "Descargar rendición"; abajo, cada gasto en que
// tienes parte, con su casilla (la misma que "Rindo este gasto" en el detalle del gasto). Al final, los que pagaste sin
// tener parte, con su nombre para abrirlos ("onAbrir").
// En el celular es el contenido de la pestaña "Rendición"; en el computador, el panel encima de la lista que abre "Preparar".
// Numero entrega centavos con decimales mientras rueda
const centavos = (n: number) => plata(Math.round(n))

export function VistaRendicion({ computador, onCerrar, onAbrir }: { computador: boolean; onCerrar?: () => void; onAbrir?: (gasto: Gasto) => void }) {
  const textos = useTextos()
  const t = textos.gastos.rendicion
  const sesion = useSesion()
  const lista = usePorRendir()
  const sinParte = useSinParte()
  const aviso = useAviso()
  const conectado = useConectado()
  // Lo recién marcado se ve al tiro, mientras la base responde (cuenta solo el último toque de cada gasto)
  const [cambios, setCambios] = useState<Record<string, boolean>>({})
  const toques = useRef<Record<string, number>>({})
  // Con un grupo elegido, la rendición (y su PDF) es solo de los gastos de ese grupo
  const { grupo, elegirGrupo, esDelGrupo } = useFiltroGrupo()
  const [descargando, setDescargando] = useState(false)
  const ocupado = useRef(false)
  // La foto que se agrega desde una fila: un solo selector de archivos para todas, con el gasto al que va
  const archivo = useRef<HTMLInputElement>(null)
  const paraGasto = useRef<Gasto | null>(null)
  const [subiendo, setSubiendo] = useState<string | null>(null)

  const filas = (lista ?? []).filter((x) => esDelGrupo(x.gasto)).map((x) => (x.gasto.id in cambios ? { ...x, marcado: cambios[x.gasto.id] } : x))
  const { marcados, total, sinFoto } = resumir(filas)

  const alternar = async ({ gasto, marcado }: PorRendir) => {
    const toque = (toques.current[gasto.id] ?? 0) + 1
    toques.current[gasto.id] = toque
    setCambios((antes) => ({ ...antes, [gasto.id]: !marcado }))
    aviso.cerrar()
    try {
      await rendir(gasto.id, !marcado)
    } catch {
      if (toques.current[gasto.id] === toque) aviso.mostrar(textos.noSeGuardo)
    }
    if (toques.current[gasto.id] !== toque) return
    setCambios((antes) => {
      const quedan = { ...antes }
      delete quedan[gasto.id]
      return quedan
    })
  }

  // Cada fila es un gasto en que tengo parte: por eso basta decir que sí a "tengoParte" en la regla de la foto.
  // "Sin comprobante" abre la cámara o los archivos; lo elegido se sube al tiro, con aviso y Deshacer
  const agregarFoto = (gasto: Gasto) => {
    if (subiendo) return
    if (!estaConectado()) return aviso.mostrar(textos.gastos.detalle.necesitasConexion)
    paraGasto.current = gasto
    archivo.current?.click()
  }
  const alElegirFoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const elegido = e.target.files?.[0]
    const gasto = paraGasto.current
    e.target.value = ''
    if (!elegido || !gasto || subiendo) return
    const d = textos.gastos.detalle
    aviso.cerrar()
    setSubiendo(gasto.id)
    let foto: Blob | null = null
    try {
      foto = await prepararBoleta(elegido)
    } catch {
      aviso.mostrar(d.noSeAbrio)
    }
    if (foto) {
      try {
        await subirBoleta(gasto, foto)
        // Deshacer la quita con la ruta nueva, para que también se borre el archivo
        const conBoleta = consultas.getQueryData<Gasto[]>(['gastos'])?.find((g) => g.id === gasto.id && g.boleta)
        aviso.mostrar(d.agregasteFoto, conBoleta ? () => void quitarBoleta(conBoleta).then(aviso.cerrar, () => aviso.mostrar(textos.noSeGuardo)) : undefined)
      } catch {
        aviso.mostrar(textos.noSeGuardo)
      }
    }
    setSubiendo(null)
  }

  const descargar = async () => {
    if (!marcados.length || ocupado.current || sesion.tipo !== 'dentro' || !estaConectado()) return
    ocupado.current = true
    setDescargando(true)
    aviso.cerrar()
    try {
      await descargarRendicion(nombreCompleto(sesion.persona), marcados)
      aviso.mostrar(t.descargaste(marcados.length, plata(total)))
    } catch {
      aviso.mostrar(t.noSeDescargo)
    } finally {
      ocupado.current = false
      setDescargando(false)
    }
  }

  const nota = <SinParte gastos={sinParte.filter(esDelGrupo)} centrada={!filas.length} onAbrir={onAbrir} />
  let cuerpo = null
  if (lista && !filas.length)
    cuerpo = (
      <>
        <p className={estilos.vacio}>{lista.length ? textos.gastos.grupo.vacio : t.vacio}</p>
        {nota}
      </>
    )
  else if (lista)
    cuerpo = (
      <>
        <div className={estilos.tarjeta} data-carta>
          <div className={estilos.arriba}>
            <span className={estilos.textos}>
              <span className={estilos.etiqueta}>{t.vasARendir}</span>
              <span className={estilos.detalle}>{marcados.length ? t.cuantos(marcados.length, marcados.some((x) => x.monto !== x.gasto.monto)) : t.marca}</span>
            </span>
            <span className={estilos.total} aria-live="polite">
              <Numero valor={total} formato={centavos} />
            </span>
          </div>
          {sinFoto > 0 && (
            <div className={estilos.faltan}>
              <Icono nombre="alerta" medida={15} trazo={2} />
              {t.sinFoto(sinFoto)}
            </div>
          )}
          <button type="button" className={estilos.descargar} aria-disabled={!marcados.length || descargando || !conectado} onClick={() => void descargar()}>
            <Icono nombre="instalar" medida={18} trazo={2.25} />
            {descargando ? t.descargando : t.descargar}
          </button>
          {!conectado && <div className={estilos.necesita}>{t.necesitasConexion}</div>}
          <Brillo />
        </div>
        <div className={estilos.lista}>
          {filas.map((x) => (
            <Fila
              key={x.gasto.id}
              fila={x}
              subiendo={subiendo === x.gasto.id}
              onAlternar={() => void alternar(x)}
              onAgregarFoto={sesion.tipo === 'dentro' && puedeCambiarBoleta(x.gasto, sesion.persona, true) ? () => agregarFoto(x.gasto) : undefined}
            />
          ))}
        </div>
        {nota}
      </>
    )

  const filtro = lista && <FiltroGrupo computador={computador} gastos={[...lista.map((x) => x.gasto), ...sinParte]} elegido={grupo} onElegir={elegirGrupo} />
  const selector = <input ref={archivo} type="file" accept="image/*,application/pdf,.pdf" tabIndex={-1} aria-hidden="true" className={estilos.archivo} onChange={(e) => void alElegirFoto(e)} />
  if (computador) {
    const titulo = textos.gastos.pestanas.rendicion
    return (
      <>
        <PanelEncima etiqueta={titulo} cabecera={<h2 className={estilos.tituloPanel}>{titulo}</h2>} onCerrar={onCerrar ?? (() => {})}>
          <div className={estilos.raiz} data-computador="true">
            {filtro}
            {cuerpo}
            {selector}
          </div>
        </PanelEncima>
        <Aviso texto={aviso.texto} conPanel />
      </>
    )
  }
  return (
    <div className={estilos.raiz}>
      {filtro}
      {cuerpo}
      {selector}
      {/* Arriba del botón "Anotar gasto" */}
      <Aviso texto={aviso.texto} sobrePie />
    </div>
  )
}

// Un gasto con su casilla: "Hoy, tu parte" (o "solo tuyo"), lo que rindes y si tiene comprobante.
// "Sin comprobante" solo sale en lo marcado, que es lo que va al PDF; si puedes cambiar el gasto, es el botón que lo agrega.
function Fila({ fila, subiendo, onAlternar, onAgregarFoto }: { fila: PorRendir; subiendo: boolean; onAlternar: () => void; onAgregarFoto?: () => void }) {
  const t = useTextos().gastos.rendicion
  const { gasto, monto, marcado } = fila
  // La casilla salta al cambiar; al marcar, saltan chispas chicas
  const caja = useRef<HTMLSpanElement>(null)
  const primera = useRef(true)
  useEffect(() => {
    if (primera.current) {
      primera.current = false
      return
    }
    empujon(caja.current, { s: marcado ? 1.8 : 1 })
    if (marcado) chispasDesde(caja.current, { cantidad: 0.35, velocidad: 200 })
  }, [marcado])
  const dia = diaDelGasto(gasto.fecha, t)
  const faltaFoto = marcado && !gasto.boleta
  const sinFoto = (
    <>
      <Icono nombre={onAgregarFoto || subiendo ? 'camara' : 'alerta'} medida={12} trazo={2.25} />
      {subiendo ? t.subiendoFoto : t.sinFotoCorto}
    </>
  )
  return (
    <div className={estilos.filaRaiz}>
      <button type="button" role="checkbox" aria-checked={marcado} className={estilos.fila} onClick={onAlternar}>
        <span ref={caja} className={estilos.caja} aria-hidden="true">
          {marcado && <Icono nombre="check" medida={14} trazo={3} />}
        </span>
        <span className={estilos.textos}>
          <span className={estilos.titulo}>{gasto.titulo}</span>
          <span className={estilos.sub}>{gasto.division === 'solo' ? t.soloTuyo(dia) : t.tuParte(dia)}</span>
        </span>
        <span className={estilos.derecha}>
          <span className={estilos.monto}>{plata(monto)}</span>
          {gasto.boleta ? (
            <span className={estilos.foto}>
              <span className={estilos.boleta} aria-hidden="true" />
              {t.foto}
            </span>
          ) : faltaFoto && !onAgregarFoto ? (
            <span className={estilos.sinFoto}>{sinFoto}</span>
          ) : (
            // Con el botón de "Sin comprobante" encima, esta línea solo guarda el lugar
            <span className={estilos.sinFoto} aria-hidden="true" style={{ visibility: 'hidden' }}>
              {sinFoto}
            </span>
          )}
        </span>
      </button>
      {faltaFoto && onAgregarFoto && (
        <button type="button" className={estilos.agregarFoto} aria-label={t.agregarFoto(gasto.titulo)} aria-disabled={subiendo} onClick={onAgregarFoto}>
          {sinFoto}
        </button>
      )}
    </div>
  )
}

// "En Arriendo de la casa pagaste, pero no tienes parte.": en la rendición va tu parte de cada gasto, así que lo que
// pagaste por otros no está en la lista. Cada nombre abre el gasto, por si te falta agregarte.
function SinParte({ gastos, centrada, onAbrir }: { gastos: Gasto[]; centrada: boolean; onAbrir?: (gasto: Gasto) => void }) {
  const t = useTextos().gastos.rendicion
  const idioma = useIdioma()
  if (!gastos.length) return null
  // "A, B y C" (en inglés, "A, B, and C"), con cada nombre en su lugar
  const trozos = new Intl.ListFormat(idioma === 'en' ? 'en-US' : 'es-CL', { type: 'conjunction' }).formatToParts(gastos.map((g) => g.titulo))
  let cual = 0
  return (
    <p className={estilos.sinParte} data-centrada={centrada || undefined}>
      {t.sinParte.antes}
      {trozos.map((trozo, i) => {
        if (trozo.type !== 'element') return <Fragment key={i}>{trozo.value}</Fragment>
        const gasto = gastos[cual++]
        return onAbrir ? (
          <button key={i} type="button" className={estilos.abrirGasto} aria-label={t.abrirGasto(gasto.titulo)} onClick={() => onAbrir(gasto)}>
            {gasto.titulo}
          </button>
        ) : (
          <Fragment key={i}>{gasto.titulo}</Fragment>
        )
      })}
      {t.sinParte.despues}
    </p>
  )
}

// En el computador, el resumen que va siempre en la columna de la derecha; "Preparar" abre la rendición encima
export function ResumenRendicion({ onPreparar }: { onPreparar: () => void }) {
  const textos = useTextos()
  const t = textos.gastos.rendicion
  const lista = usePorRendir()
  const { marcados, total } = resumir(lista ?? [])
  // Mientras se carga queda en blanco, para que no salte de "Sin gastos marcados" al total
  const detalle = !lista ? ' ' : marcados.length ? t.resumen(marcados.length, plata(total)) : t.sinMarcar
  return (
    <div className={estilos.resumen}>
      <span className={estilos.textos}>
        <span className={estilos.etiqueta}>{textos.gastos.pestanas.rendicion}</span>
        <span className={estilos.detalle}>{detalle}</span>
      </span>
      <button type="button" className={estilos.preparar} aria-label={t.prepararRendicion} onClick={onPreparar}>
        {t.preparar}
      </button>
    </div>
  )
}
