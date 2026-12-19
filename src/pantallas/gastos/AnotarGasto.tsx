import { useEffect, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ConPastilla } from '../../componentes/ConPastilla.tsx'
import { BotonBorde, BotonPrincipal, Hoja, TituloHoja } from '../../componentes/Controles.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import { PanelEncima, PantallaConPie } from '../../componentes/Paneles.tsx'
import { SinConexion } from '../../componentes/SinConexion.tsx'
import { useConectado } from '../../datos/conexion.ts'
import { usePersonas, type Persona } from '../../datos/consultas.ts'
import {
  anotarGasto,
  cambiarGasto,
  categoriaDe,
  cifraPesos,
  partesDe,
  plata,
  prepararBoleta,
  quitarBoleta,
  repartirIguales,
  signoPesos,
  subirBoleta,
  useDolarDelDia,
  useGastos,
  usePartes,
  valorDolar,
  type DatosGasto,
  type Division,
  type Gasto,
  type Parte,
} from '../../datos/gastos.ts'
import { integrantes } from '../../datos/grupo.ts'
import { leInteresa, useInteresados, useTemas } from '../../datos/intereses.ts'
import { primerNombre } from '../../datos/nombres.ts'
import { useSesion } from '../../datos/sesion.tsx'
import { useSinSubir } from '../../datos/sinSenal.ts'
import { useTextos } from '../../textos.ts'
import {
  borradorDe,
  borradorNuevo,
  cuentaDe,
  datosDe,
  datosGuardados,
  enOtraMoneda,
  hayErrores,
  mismosDatos,
  nombresCortos,
  ordenarMonto,
  sinMoneda,
  soloMonto,
  ultimoGrupo,
  validar,
  type Borrador,
  type Errores,
  type Moneda,
} from './AnotarBorrador.ts'
import { AnotarDolar } from './AnotarDolar.tsx'
import { AnotarCategoria, AnotarDivision, AnotarGrupo, AnotarQuienPago } from './AnotarElegir.tsx'
import { AnotarEntreQuienes } from './AnotarEntreQuienes.tsx'
import { AnotarFechaFoto, type Boleta } from './AnotarFechaFoto.tsx'
import { iconoDe } from './categorias.ts'
import { preguntarMonto, presentes } from './reglas.ts'
import estilos from './AnotarGasto.module.css'

type Props = { computador: boolean; gasto?: Gasto; onCerrar: () => void; onListo: (gasto: Gasto, como: 'anotado' | 'guardado') => void }

// Las tres formas de dividir, en el orden de la hoja
const DIVISIONES = ['iguales', 'exactos', 'solo'] as const satisfies readonly Division[]
const MONEDAS = ['dolares', 'pesos'] as const satisfies readonly Moneda[]

// "Nuevo gasto" y, con "gasto", "Editar gasto". En el celular tapa todo, también la barra de secciones;
// en el computador es el panel encima de la lista. Al terminar llama a onListo; cancelar, a onCerrar.
export function AnotarGasto({ gasto, ...resto }: Props) {
  const sesion = useSesion()
  const { data: personas } = usePersonas()
  const { data: partes } = usePartes()
  // Parte cuando están las personas (quedan marcadas las que están allá ese día) y, al editar, las partes del gasto
  if (sesion.tipo !== 'dentro' || !personas || (gasto && !partes)) return null
  return <Formulario key={gasto?.id ?? 'nuevo'} {...resto} gasto={gasto} yo={sesion.persona} personas={personas} partes={gasto ? partesDe(gasto.id, partes ?? []) : []} />
}

function Formulario({ computador, gasto, onCerrar, onListo, yo, personas, partes }: Props & { yo: Persona; personas: Persona[]; partes: Parte[] }) {
  const textos = useTextos()
  const conectado = useConectado()
  const sinSubir = useSinSubir()
  const tg = textos.gastos
  const t = tg.anotar
  const gente = integrantes([yo, ...personas.filter((p) => p.id !== yo.id)], yo.id)
  const nombres = nombresCortos(gente)
  const [antes] = useState(() => (gasto ? datosGuardados(gasto, partes) : undefined))
  const [borrador, setBorrador] = useState<Borrador>(() => (gasto ? borradorDe(gasto, partes) : borradorNuevo(yo.id, gente)))
  // Para "Como el último" (solo en un gasto nuevo)
  const { data: gastos } = useGastos()
  const { data: todasLasPartes } = usePartes()
  const [errores, setErrores] = useState<Errores>({})
  const [boleta, setBoleta] = useState<Boleta>(gasto?.boleta ? { tipo: 'guardada', ruta: gasto.boleta } : { tipo: 'nada' })
  const [preparando, setPreparando] = useState(false)
  const [fotoMala, setFotoMala] = useState(false)
  const [eligiendo, setEligiendo] = useState<'pago' | 'categoria' | 'division' | 'dolar' | 'grupo' | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [fallo, setFallo] = useState<'gasto' | 'foto' | null>(null)
  // Para no anotarlo dos veces si tocan el botón seguido, antes de que se vea "ocupado"
  const enviando = useRef(false)
  // Lo que ya quedó guardado en esta pantalla: si la foto no sube, reintentar no anota el gasto otra vez
  const guardado = useRef<{ gasto: Gasto; datos: DatosGasto } | null>(null)
  // "¿Lo escribiste en pesos?": se pregunta antes de anotar en dólares un monto de más de US$ 1.000. El foco entra a la
  // pregunta.
  const [enPesos, setEnPesos] = useState(false)
  const idPregunta = useId()
  const pregunta = useRef<HTMLDivElement>(null)
  const botonPesos = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!enPesos) return
    if (computador) botonPesos.current?.focus({ preventScroll: true })
    else pregunta.current?.focus({ preventScroll: true })
  }, [enPesos, computador])

  // En pesos: el dólar del día del gasto (se pide solo entonces)
  const pesos = borrador.moneda === 'pesos'
  const { dolar: delDia, buscando } = useDolarDelDia(borrador.fecha, pesos)
  const cuenta = cuentaDe(borrador, gente.map((p) => p.id), yo.id, antes, delDia)
  const ultimo = !gasto && gastos && todasLasPartes ? ultimoGrupo(gastos, todasLasPartes, yo.id, gente.map((p) => p.id)) : null
  const solo = borrador.division === 'solo'
  // "Solo mío" es de quien lo anota: al editar el de otra persona no se ofrece
  const divisiones: readonly Division[] = !gasto || gasto.creado_por === yo.id ? DIVISIONES : DIVISIONES.filter((d) => d !== 'solo')
  const pagador = cuenta.pagador === yo.id ? tg.ti : (nombres.get(cuenta.pagador) ?? primerNombre(personas.find((p) => p.id === cuenta.pagador) ?? { nombre: null, correo: '' }))
  const titulo = gasto ? t.editar : t.titulo
  // El grupo se elige entre los tuyos; al editar, también está el que ya tenía
  const { data: temas } = useTemas()
  const { data: interesados } = useInteresados()
  const grupos = (temas ?? []).filter((g) => g.id === gasto?.tema || leInteresa(g.id, yo.id, interesados ?? []))
  const grupo = grupos.find((g) => g.id === borrador.tema) ?? null

  // "soloFormato": el mismo monto, ordenado al salir del campo; no corrige nada, así que los errores siguen
  const cambiar = (cambios: Partial<Borrador>, soloFormato = false) => {
    setBorrador((b) => {
      const nuevo = { ...b, ...cambios }
      // La categoría sigue a lo que se escribe, hasta que la eligen a mano
      if ('titulo' in cambios && !nuevo.categoriaFija) nuevo.categoria = categoriaDe(nuevo.titulo)
      // Entre quiénes sigue a la fecha (quienes están allá ese día), hasta que tocan la lista, las partes o la división
      if ('elegidos' in cambios || 'exactos' in cambios || 'division' in cambios) nuevo.elegidosFijos = true
      else if ('fecha' in cambios && !nuevo.elegidosFijos) nuevo.elegidos = presentes(gente, nuevo.fecha)
      return nuevo
    })
    if (soloFormato) return
    // Con otro monto u otra moneda, la pregunta de los pesos ya no corresponde
    const moneda = 'moneda' in cambios
    if ('monto' in cambios || moneda) setEnPesos(false)
    // Lo que se corrige deja de marcarse
    const eligen = 'elegidos' in cambios || ('fecha' in cambios && !borrador.elegidosFijos)
    const reparte = 'exactos' in cambios || eligen || 'division' in cambios || moneda
    setErrores((e) => ({
      titulo: 'titulo' in cambios ? undefined : e.titulo,
      monto: 'monto' in cambios || moneda ? undefined : e.monto,
      dolar: 'dolarAMano' in cambios || 'dolarGuardado' in cambios || 'fecha' in cambios || moneda ? undefined : e.dolar,
      personas: eligen || 'division' in cambios ? undefined : e.personas,
      partes: reparte ? undefined : e.partes,
      cuadra: reparte || 'monto' in cambios ? false : e.cuadra,
    }))
  }

  // Dólares o pesos: el número queda (se corrige la moneda, no el monto), también en los montos exactos
  const cambiarMoneda = (moneda: Moneda) => {
    if (moneda === borrador.moneda) return
    const exactos = Object.entries(borrador.exactos)
    cambiar({ moneda, monto: enOtraMoneda(borrador.monto, moneda), ...(exactos.length ? { exactos: Object.fromEntries(exactos.map(([id, texto]) => [id, enOtraMoneda(texto, moneda)])) } : {}) })
  }

  const dividir = (division: Division) => {
    setEligiendo(null)
    if (division === borrador.division) return
    // Al pasar a montos exactos sin ninguno escrito, cada uno parte con su parte igual (en la moneda en que se escribe)
    const escritos = cuenta.marcados.some((id) => borrador.exactos[id]?.trim())
    if (division === 'exactos' && (pesos ? cuenta.pesos : cuenta.total) && !escritos) {
      const iguales = pesos
        ? repartirIguales(cuenta.pesos ?? 0, cuenta.partes.map((p) => p.persona)).map((p) => [p.persona, cifraPesos(p.monto)])
        : cuenta.partes.map((p) => [p.persona, sinMoneda(p.monto)])
      cambiar({ division, exactos: { ...borrador.exactos, ...Object.fromEntries(iguales) } })
    } else cambiar({ division })
  }

  // El dólar escrito en la hoja: si es el que ya se usaba, nada cambia; si es el del día, deja de ser "a mano"
  const ponerDolar = (centavos: number) => {
    setEligiendo(null)
    if (borrador.dolarAMano === null && centavos === cuenta.dolar) return
    if (delDia && centavos === delDia.centavos) cambiar({ dolarAMano: null, dolarGuardado: null })
    else cambiar({ dolarAMano: centavos })
  }
  const usarDelDia = () => {
    setEligiendo(null)
    cambiar({ dolarAMano: null, dolarGuardado: null })
  }

  // La foto se achica al elegirla, para mostrarla y subirla después de anotar
  const elegirFoto = async (archivo: File) => {
    setFotoMala(false)
    setPreparando(true)
    try {
      setBoleta({ tipo: 'nueva', foto: await prepararBoleta(archivo) })
    } catch {
      setFotoMala(true)
    } finally {
      setPreparando(false)
    }
  }

  const enfocar = (e: Errores) => {
    const campo = e.titulo
      ? 'anotar-titulo'
      : e.monto
        ? 'anotar-monto'
        : e.dolar
          ? 'anotar-dolar'
          : e.partes?.length
            ? `anotar-parte-${e.partes[0]}`
            : e.cuadra
              ? `anotar-parte-${cuenta.marcados[0]}`
              : null
    if (campo) document.getElementById(campo)?.focus()
    else if (e.personas) document.querySelector<HTMLElement>('#anotar-entre input[type="checkbox"]')?.focus()
  }

  // "montoVisto": ya dijeron que el monto está en dólares
  const guardar = async (montoVisto = false) => {
    if (enviando.current || preparando) return
    const nuevos = validar(borrador, cuenta, t)
    setErrores(nuevos)
    if (hayErrores(nuevos)) {
      setEnPesos(false)
      return enfocar(nuevos)
    }
    const datos = datosDe(borrador, cuenta)
    const base = guardado.current ?? (gasto && antes ? { gasto, datos: antes } : null)
    const cambiaFoto = boleta.tipo === 'nueva' || (boleta.tipo === 'nada' && Boolean(base?.gasto.boleta))
    // Al editar sin cambiar nada, solo se vuelve
    if (base && !guardado.current && !cambiaFoto && mismosDatos(datos, base.datos)) return onCerrar()
    // En dólares, un monto de más de US$ 1.000 puede estar en pesos (no se pregunta si ya era ese)
    if (!montoVisto && !pesos && preguntarMonto(datos.monto, base?.datos.monto)) return setEnPesos(true)
    setEnPesos(false)
    enviando.current = true
    setGuardando(true)
    setFallo(null)
    const terminar = () => {
      enviando.current = false
      setGuardando(false)
    }
    let listo: Gasto
    try {
      // El grupo va solo si se cambió, para no pisar el que le haya puesto otra persona
      const cambios = base && datos.tema === base.datos.tema ? { ...datos, tema: undefined } : datos
      listo = !base ? await anotarGasto(datos) : mismosDatos(datos, base.datos) ? base.gasto : await cambiarGasto(base.gasto.id, cambios)
      guardado.current = { gasto: listo, datos }
    } catch {
      terminar()
      setFallo('gasto')
      return
    }
    // La foto va cuando el gasto ya existe
    try {
      if (boleta.tipo === 'nueva') await subirBoleta(listo, boleta.foto)
      else if (boleta.tipo === 'nada' && listo.boleta) await quitarBoleta(listo)
    } catch {
      terminar()
      setFallo('foto')
      return
    }
    terminar()
    onListo(listo, gasto ? 'guardado' : 'anotado')
  }

  // "Corregir monto" cierra la pregunta y deja el monto marcado para escribirlo de nuevo. La hoja se cierra al tiro
  // (al cerrarse devuelve el foco a lo que la abrió) y el foco va al monto en el mismo toque, así el celular abre el teclado.
  const corregirMonto = () => {
    flushSync(() => setEnPesos(false))
    const campo = document.getElementById('anotar-monto')
    if (!(campo instanceof HTMLInputElement)) return
    campo.focus()
    campo.setSelectionRange(0, campo.value.length)
  }
  // "Es en pesos" pasa el monto a pesos y cierra la pregunta: se ve cuánto queda en dólares antes de anotar. El foco va a
  // "Pesos", que ya está elegido.
  const esEnPesos = () => {
    flushSync(() => {
      setEnPesos(false)
      cambiarMoneda('pesos')
    })
    document.getElementById('anotar-moneda-pesos')?.focus()
  }
  const explicaPesos = t.enDolares(plata(cuenta.total ?? 0))

  const error = (id: string, texto: string | undefined, sangria: boolean) =>
    texto && (
      <div id={id} className={`${estilos.error} ${sangria ? estilos.sangria : ''}`} role="alert">
        <Icono nombre="alerta" medida={15} trazo={2} />
        {texto}
      </div>
    )

  const elegirPago = (
    <AnotarQuienPago
      computador={computador}
      abierto={eligiendo === 'pago'}
      gente={gente}
      nombres={nombres}
      yo={yo.id}
      elegido={cuenta.pagador}
      onElegir={(persona) => {
        cambiar({ pagadoPor: persona })
        setEligiendo(null)
      }}
      onCerrar={() => setEligiendo(null)}
    />
  )
  const elegirCategoria = (
    <AnotarCategoria
      computador={computador}
      abierto={eligiendo === 'categoria'}
      elegida={borrador.categoria}
      onElegir={(categoria) => {
        cambiar({ categoria, categoriaFija: true })
        setEligiendo(null)
      }}
      onCerrar={() => setEligiendo(null)}
    />
  )

  const elegirDivision = (
    <AnotarDivision computador={computador} abierto={eligiendo === 'division'} divisiones={divisiones} elegida={borrador.division} onElegir={dividir} onCerrar={() => setEligiendo(null)} />
  )

  const elegirDolar = (
    <AnotarDolar
      computador={computador}
      abierto={eligiendo === 'dolar'}
      enUso={cuenta.dolar}
      aMano={borrador.dolarAMano !== null}
      delDia={delDia}
      buscando={buscando}
      onListo={ponerDolar}
      onDelDia={usarDelDia}
      onCerrar={() => setEligiendo(null)}
    />
  )
  const elegirGrupo = (
    <AnotarGrupo
      computador={computador}
      abierto={eligiendo === 'grupo'}
      grupos={grupos}
      elegido={grupo?.id ?? null}
      onElegir={(tema) => {
        cambiar({ tema })
        setEligiendo(null)
      }}
      onCerrar={() => setEligiendo(null)}
    />
  )
  // Qué dólar se usa, junto al botón que abre la hoja
  const tipoDolar = cuenta.dolar === null ? (buscando ? t.buscandoDolar : t.sinDolar) : borrador.dolarAMano !== null ? t.dolarAMano : t.dolarDelDia
  // En pesos, el monto también se lee en dólares
  const conDolares = pesos && cuenta.dolar !== null
  const describeMonto = [errores.monto ? 'anotar-monto-error' : null, conDolares ? 'anotar-en-dolares' : null].filter(Boolean).join(' ')

  const formulario = (
    <div className={estilos.formulario} data-computador={computador}>
      <div className={estilos.queFue}>
        <div className={estilos.ancla}>
          <button
            type="button"
            className={estilos.categoria}
            aria-label={t.cambiarCategoria(tg.categorias[borrador.categoria])}
            aria-haspopup="dialog"
            aria-expanded={eligiendo === 'categoria'}
            onClick={() => setEligiendo(eligiendo === 'categoria' ? null : 'categoria')}
          >
            <Icono nombre={iconoDe(borrador.categoria)} medida={24} />
          </button>
          {computador && elegirCategoria}
        </div>
        <input
          id="anotar-titulo"
          className={estilos.descripcion}
          value={borrador.titulo}
          placeholder={t.queFue}
          aria-label={t.queFue}
          aria-invalid={Boolean(errores.titulo)}
          aria-describedby={errores.titulo ? 'anotar-titulo-error' : undefined}
          autoComplete="off"
          enterKeyHint="next"
          autoFocus={computador && !gasto}
          onChange={(e) => cambiar({ titulo: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') document.getElementById('anotar-monto')?.focus()
          }}
        />
      </div>
      {error('anotar-titulo-error', errores.titulo, true)}

      <ConPastilla role="group" aria-label={t.moneda} className={estilos.monedas}>
        {MONEDAS.map((m) => (
          <button key={m} id={`anotar-moneda-${m}`} type="button" aria-pressed={borrador.moneda === m} onClick={() => cambiarMoneda(m)}>
            {t.monedas[m]}
          </button>
        ))}
      </ConPastilla>

      <div className={estilos.monto}>
        <span className={estilos.moneda} aria-hidden="true">
          {pesos ? signoPesos() : 'US$'}
        </span>
        <input
          id="anotar-monto"
          className={estilos.montoCampo}
          value={borrador.monto}
          placeholder={pesos ? t.ceroPesos : t.cero}
          aria-label={pesos ? t.montoPesos : t.monto}
          aria-invalid={Boolean(errores.monto)}
          aria-describedby={describeMonto || undefined}
          inputMode={pesos ? 'numeric' : 'decimal'}
          autoComplete="off"
          maxLength={13}
          onChange={(e) => cambiar({ monto: soloMonto(e.target.value) })}
          onBlur={(e) => {
            const ordenado = ordenarMonto(e.target.value, borrador.moneda)
            if (ordenado !== e.target.value) cambiar({ monto: ordenado }, true)
          }}
        />
      </div>
      {error('anotar-monto-error', errores.monto, !computador)}

      {/* En pesos: cuánto es en dólares y con qué dólar; tocar el dólar abre la hoja para escribirlo a mano */}
      {pesos && (
        <div className={estilos.enPesos}>
          {conDolares && (
            <div id="anotar-en-dolares" className={estilos.enDolares} data-vacio={cuenta.total === null}>
              {plata(cuenta.total ?? 0)}
            </div>
          )}
          <div className={estilos.dolar}>
            <span id="anotar-dolar-tipo">{tipoDolar}</span>
            <button
              id="anotar-dolar"
              type="button"
              className={estilos.dolarBoton}
              aria-labelledby="anotar-dolar-tipo anotar-dolar"
              aria-haspopup="dialog"
              aria-expanded={eligiendo === 'dolar'}
              aria-describedby={errores.dolar && cuenta.dolar === null ? 'anotar-dolar-error' : undefined}
              onClick={() => setEligiendo(eligiendo === 'dolar' ? null : 'dolar')}
            >
              {cuenta.dolar !== null ? valorDolar(cuenta.dolar) : t.escribirlo}
            </button>
            {computador && elegirDolar}
          </div>
          {/* Si llega el dólar del día, el error ya no corresponde */}
          {error('anotar-dolar-error', cuenta.dolar === null ? errores.dolar : undefined, false)}
        </div>
      )}

      <div className={estilos.frase}>
        {t.pagadoPor}{' '}
        <button
          type="button"
          className={estilos.fraseBoton}
          aria-disabled={solo}
          aria-haspopup="dialog"
          aria-expanded={eligiendo === 'pago'}
          onClick={() => {
            if (!solo) setEligiendo(eligiendo === 'pago' ? null : 'pago')
          }}
        >
          {pagador}
        </button>{' '}
        {solo ? t.y : t.yDividido}{' '}
        <span className={estilos.juntos}>
          <button
            type="button"
            className={estilos.fraseBoton}
            aria-haspopup="dialog"
            aria-expanded={eligiendo === 'division'}
            onClick={() => setEligiendo(eligiendo === 'division' ? null : 'division')}
          >
            {t.divisiones[borrador.division]}
          </button>
          .
        </span>
        {/* Los dos menús van bajo la frase; cada uno sabe qué botón lo abrió (el que está abierto) */}
        {computador && elegirPago}
        {computador && elegirDivision}
      </div>

      <AnotarFechaFoto
        computador={computador}
        titulo={borrador.titulo}
        fecha={borrador.fecha}
        boleta={boleta}
        grupo={
          grupos.length > 0
            ? { nombre: grupo?.nombre ?? null, abierto: eligiendo === 'grupo', onAbrir: () => setEligiendo(eligiendo === 'grupo' ? null : 'grupo'), menu: computador && elegirGrupo }
            : null
        }
        onFecha={(fecha) => cambiar({ fecha })}
        onArchivo={(archivo) => void elegirFoto(archivo)}
        onQuitar={() => {
          setFotoMala(false)
          setBoleta({ tipo: 'nada' })
        }}
      />
      {error('anotar-foto-error', fotoMala ? t.noSeAbrio : undefined, false)}

      <AnotarEntreQuienes computador={computador} borrador={borrador} cuenta={cuenta} gente={gente} nombres={nombres} yo={yo.id} ultimo={ultimo} errores={errores} onCambio={cambiar} />
    </div>
  )

  const boton = (
    <BotonPrincipal onClick={() => void guardar()} ocupado={guardando || preparando}>
      {gasto ? t.guardar : t.anotar}
    </BotonPrincipal>
  )
  // Anotar un gasto nuevo sin señal sí se puede: queda en este celular y sube cuando vuelva la conexión. Lo mismo
  // al corregir uno que todavía no sube.
  const seSube = !conectado && (!gasto || sinSubir.has(gasto.id)) && <div className={estilos.seSube}>{t.seSube}</div>
  const noSeGuardo = fallo && (
    <div className={estilos.fallo} role="alert">
      {fallo === 'foto' ? t.sinFoto : textos.noSeGuardo}
    </div>
  )

  if (computador) {
    // La pregunta de los pesos toma el lugar del botón
    const preguntaPesos = (
      <div
        role="alertdialog"
        aria-labelledby={`${idPregunta}-titulo`}
        aria-describedby={`${idPregunta}-explica`}
        className={estilos.pregunta}
        onKeyDown={(e) => {
          if (e.key === 'Escape') corregirMonto()
        }}
      >
        <div id={`${idPregunta}-titulo`} className={estilos.preguntaTitulo}>
          {t.enPesos}
        </div>
        <p id={`${idPregunta}-explica`} className={estilos.preguntaExplica}>
          {explicaPesos}
        </p>
        <div className={estilos.preguntaBotones}>
          <button ref={botonPesos} type="button" className={estilos.si} onClick={esEnPesos}>
            {t.esEnPesos}
          </button>
          <button type="button" className={estilos.no} onClick={() => void guardar(true)}>
            {t.estaEnDolares}
          </button>
          <button type="button" className={estilos.no} onClick={corregirMonto}>
            {t.corregirMonto}
          </button>
        </div>
      </div>
    )
    return (
      <PanelEncima
        etiqueta={titulo}
        onCerrar={onCerrar}
        cabecera={
          <div className={estilos.cabeceraPanel}>
            <h2 className={estilos.tituloPanel}>{titulo}</h2>
            <SinConexion />
          </div>
        }
        pie={
          <div className={estilos.piePanel}>
            {enPesos ? preguntaPesos : boton}
            {seSube}
            {noSeGuardo}
          </div>
        }
      >
        {formulario}
      </PanelEncima>
    )
  }

  return (
    <>
      <PantallaConPie
        encima
        pie={
          <>
            {boton}
            {seSube}
            {noSeGuardo}
          </>
        }
      >
        <div className={estilos.cabeza}>
          <div className={estilos.cabezaFila}>
            <button type="button" className={estilos.cancelar} onClick={onCerrar}>
              {textos.cancelar}
            </button>
            <SinConexion sobrePanel />
          </div>
          <h1 className={estilos.titulo}>{titulo}</h1>
        </div>
        {formulario}
      </PantallaConPie>
      {elegirPago}
      {elegirDivision}
      {elegirCategoria}
      {elegirDolar}
      {elegirGrupo}
      <Hoja abierta={enPesos} etiqueta={t.enPesos} alerta onCerrar={() => setEnPesos(false)}>
        <div ref={pregunta} tabIndex={-1} className={estilos.hojaPregunta}>
          <TituloHoja>{t.enPesos}</TituloHoja>
          <p className={estilos.explica}>{explicaPesos}</p>
          <div className={estilos.hojaBotones}>
            <BotonPrincipal onClick={esEnPesos}>{t.esEnPesos}</BotonPrincipal>
            <BotonBorde onClick={() => void guardar(true)}>{t.estaEnDolares}</BotonBorde>
            <BotonBorde onClick={corregirMonto}>{t.corregirMonto}</BotonBorde>
          </div>
        </div>
      </Hoja>
    </>
  )
}
