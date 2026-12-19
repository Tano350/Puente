import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icono } from '../../componentes/Icono.tsx'
import { esRutaPdf } from '../../datos/boletaPdf.ts'
import { diaConSemana, hoyEnCalifornia, sumarDias } from '../../datos/fechas.ts'
import { useUrlBoleta } from '../../datos/gastos.ts'
import { useTextos } from '../../textos.ts'
import { VisorBoleta } from './DetalleBoleta.tsx'
import estilos from './AnotarFechaFoto.module.css'

// El comprobante (una foto o un PDF): el que ya tenía el gasto, uno nuevo (todavía sin subir) o ninguno
export type Boleta = { tipo: 'nada' } | { tipo: 'guardada'; ruta: string } | { tipo: 'nueva'; foto: Blob }

type Props = {
  computador: boolean
  titulo: string
  fecha: string
  boleta: Boleta
  // La ficha del grupo (null si no estás en ninguno); "menu", lo que abre en el computador
  grupo: { nombre: string | null; abierto: boolean; onAbrir: () => void; menu: ReactNode } | null
  onFecha: (fecha: string) => void
  onArchivo: (archivo: File) => void
  onQuitar: () => void
}

// "Hoy" abre el calendario del dispositivo; "Comprobante", la cámara, la galería o los archivos; "Grupo", la lista.
// Con comprobante, se ve la miniatura: tocarla lo abre en grande y solo la X lo quita.
export function AnotarFechaFoto({ computador, titulo, fecha, boleta, grupo, onFecha, onArchivo, onQuitar }: Props) {
  const textos = useTextos()
  const t = textos.gastos.anotar
  const d = textos.gastos.detalle
  const archivo = useRef<HTMLInputElement>(null)
  const [viendo, setViendo] = useState(false)
  const nueva = useMemo(() => (boleta.tipo === 'nueva' ? URL.createObjectURL(boleta.foto) : null), [boleta])
  useEffect(() => () => (nueva ? URL.revokeObjectURL(nueva) : undefined), [nueva])
  const { data: guardada, isError: fallo } = useUrlBoleta(boleta.tipo === 'guardada' ? boleta.ruta : null)
  const miniatura = boleta.tipo === 'nueva' ? nueva : boleta.tipo === 'guardada' ? guardada : null
  const pdf = boleta.tipo === 'nueva' ? boleta.foto.type === 'application/pdf' : boleta.tipo === 'guardada' && esRutaPdf(boleta.ruta)
  const hoy = hoyEnCalifornia()
  const dia = fecha === hoy ? t.hoy : fecha === sumarDias(hoy, -1) ? t.ayer : diaConSemana(fecha)

  return (
    <div className={estilos.fila} data-computador={computador}>
      <label className={estilos.ficha}>
        <Icono nombre="agenda" medida={16} trazo={2} />
        {dia}
        <input
          type="date"
          className={estilos.fechaNativa}
          value={fecha}
          aria-label={t.fecha}
          onClick={(e) => e.currentTarget.showPicker?.()}
          onChange={(e) => {
            if (e.target.value) onFecha(e.target.value)
          }}
        />
      </label>
      {boleta.tipo === 'nada' ? (
        <button type="button" className={estilos.ficha} aria-label={t.fotoBoleta} onClick={() => archivo.current?.click()}>
          <Icono nombre="camara" medida={16} trazo={2} />
          {t.boleta}
        </button>
      ) : (
        <span className={`${estilos.ficha} ${estilos.conFoto}`}>
          <button type="button" className={estilos.ver} aria-label={t.verFoto} aria-haspopup="dialog" onClick={() => setViendo(true)}>
            {miniatura && !pdf ? <img className={estilos.miniatura} src={miniatura} alt="" /> : <span className={estilos.miniatura}>{pdf && 'PDF'}</span>}
            {t.boleta}
          </button>
          <button type="button" className={estilos.quitar} aria-label={t.quitarFoto} onClick={onQuitar}>
            <Icono nombre="cerrar" medida={16} trazo={2} />
          </button>
        </span>
      )}
      {grupo && (
        <button
          type="button"
          className={estilos.ficha}
          data-puesta={Boolean(grupo.nombre)}
          aria-label={grupo.nombre ? textos.gastos.grupo.es(grupo.nombre) : undefined}
          aria-haspopup="dialog"
          aria-expanded={grupo.abierto}
          onClick={grupo.onAbrir}
        >
          <Icono nombre="grupo" medida={16} trazo={2} />
          <span className={estilos.texto}>{grupo.nombre ?? textos.gastos.grupo.titulo}</span>
        </button>
      )}
      {grupo?.menu}
      {viendo && boleta.tipo !== 'nada' && <VisorBoleta titulo={titulo.trim() ? d.boletaDe(titulo.trim()) : d.foto} url={miniatura} pdf={pdf} fallo={fallo} onCerrar={() => setViendo(false)} />}
      <input
        ref={archivo}
        id="anotar-foto"
        type="file"
        accept="image/*,application/pdf,.pdf"
        tabIndex={-1}
        aria-hidden="true"
        className={estilos.archivo}
        onChange={(e) => {
          const elegido = e.target.files?.[0]
          e.target.value = ''
          if (elegido) onArchivo(elegido)
        }}
      />
    </div>
  )
}
