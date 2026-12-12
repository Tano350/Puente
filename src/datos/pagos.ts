// Lo que acompaña a marcar un pago, aparte para poder probarlo sin la base.
//
// Para no marcar dos veces la misma transferencia (la marcan quien paga y quien recibe, o alguien con los saldos de
// hace un rato en pantalla), la base recibe el pago más nuevo que se tiene a la vista: si entre esas dos personas hay
// uno posterior, no lo marca y avisa con la pista 'ya_marcado'.

// El pago más nuevo a la vista, tal como lo mandó la base ("2027-01-12T10:00:00.123456+00:00"): pasarlo por Date lo
// dejaría en milisegundos, un poco antes que el de la base, y ese mismo pago parecería posterior. Los textos se comparan
// como texto: todos vienen en UTC y con el mismo formato. Sin pagos a la vista, '-infinity'.
export function vistoHasta(pagos: readonly { creado_en: string }[] | undefined): string {
  return (pagos ?? []).reduce((ultimo, p) => (p.creado_en > ultimo ? p.creado_en : ultimo), '-infinity')
}

// La base no lo marcó porque ya estaba marcado
export function esYaMarcado(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { hint?: unknown }).hint === 'ya_marcado'
}
