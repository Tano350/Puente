import { useRef, useState } from 'react'
import { BotonBorde, BotonPrincipal } from '../../componentes/Controles.tsx'
import { Icono } from '../../componentes/Icono.tsx'
import { dolarRazonable, type ValorDelDolar } from '../../datos/dolar.ts'
import { diaLargo } from '../../datos/fechas.ts'
import { aCentavos, cifraDolar, signoPesos, valorDolar } from '../../datos/gastos.ts'
import { useTextos } from '../../textos.ts'
import { soloMonto } from './AnotarBorrador.ts'
import { Elegir } from './AnotarElegir.tsx'
import estilos from './AnotarDolar.module.css'

type Props = {
  computador: boolean
  abierto: boolean
  // El dólar que se usa ahora, en centavos de peso, y si es uno escrito a mano
  enUso: number | null
  aMano: boolean
  // El del día del gasto, si se pudo traer
  delDia: ValorDelDolar | null
  buscando: boolean
  // "Listo", con un dólar razonable; "Usar el del día" vuelve al del día
  onListo: (centavos: number) => void
  onDelDia: () => void
  onCerrar: () => void
}

// "Valor del dólar", para escribirlo a mano en un gasto en pesos: en el celular, una hoja con "Cancelar"; en el
// computador, un menú bajo el dólar. El campo parte con el dólar que se usa, marcado para escribir otro encima.
export function AnotarDolar({ computador, abierto, onCerrar, ...resto }: Props) {
  const t = useTextos().gastos.anotar
  return (
    <Elegir computador={computador} abierto={abierto} titulo={t.valorDolar} clase={estilos.menu} onCerrar={onCerrar}>
      {/* Cada vez que se abre parte de nuevo con el dólar que se usa */}
      {abierto && <Contenido computador={computador} {...resto} />}
    </Elegir>
  )
}

function Contenido({ computador, enUso, aMano, delDia, buscando, onListo, onDelDia }: Omit<Props, 'abierto' | 'onCerrar'>) {
  const t = useTextos().gastos.anotar
  const [texto, setTexto] = useState(() => (enUso !== null ? cifraDolar(enUso) : ''))
  const [malo, setMalo] = useState(false)
  const campo = useRef<HTMLInputElement>(null)

  const listo = () => {
    const centavos = aCentavos(texto)
    if (centavos === null || !dolarRazonable(centavos)) {
      setMalo(true)
      campo.current?.focus()
      return
    }
    onListo(centavos)
  }

  const referencia = delDia ? t.dolarDe(diaLargo(delDia.fecha), valorDolar(delDia.centavos)) : buscando ? t.buscandoDolar : `${t.sinDolar}.`
  // Volver al del día, si se puede y no es el que ya se usa
  const ofrecerDelDia = delDia !== null && (aMano || enUso !== delDia.centavos)

  return (
    <div className={estilos.contenido} data-computador={computador}>
      <div className={estilos.fila}>
        <span className={estilos.signo} aria-hidden="true">
          {signoPesos()}
        </span>
        <input
          ref={campo}
          className={estilos.campo}
          value={texto}
          placeholder={cifraDolar(100_000)}
          aria-label={t.dolarEnPesos}
          aria-invalid={malo}
          aria-describedby={malo ? 'anotar-dolar-malo' : 'anotar-dolar-referencia'}
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={9}
          // Se abre para escribir: en el celular, el mismo toque abre el teclado
          autoFocus
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            setTexto(soloMonto(e.target.value))
            setMalo(false)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            listo()
          }}
        />
      </div>
      {malo && (
        <div id="anotar-dolar-malo" className={estilos.error} role="alert">
          <Icono nombre="alerta" medida={15} trazo={2} />
          {t.dolarRaro}
        </div>
      )}
      <p id="anotar-dolar-referencia" className={estilos.referencia}>
        {referencia}
      </p>
      <div className={estilos.botones}>
        {ofrecerDelDia && <BotonBorde onClick={onDelDia}>{t.usarDelDia}</BotonBorde>}
        <BotonPrincipal onClick={listo}>{t.listo}</BotonPrincipal>
      </div>
    </div>
  )
}
