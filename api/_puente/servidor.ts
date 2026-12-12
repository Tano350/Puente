import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { HERRAMIENTAS } from '../_herramientas/index.ts'
import type { Contexto } from './contexto.ts'
import { anotaciones, ejecutar, type Herramienta } from './herramienta.ts'

// Lo que Claude o ChatGPT leen al conectarse, antes de usar las herramientas
export const INSTRUCCIONES = `Puente es la app de los 14 participantes de The Bridge 2027, que pasan enero y febrero de 2027 en California. Aquí actúas como la persona que te conectó: ves lo mismo que ella en la app y haces lo mismo, con sus permisos. Administrar Puente no se puede desde aquí.

- Horas: en hora de California (America/Los_Angeles), salvo que la persona pida las de Chile. Las herramientas reciben horas como "2027-01-12 18:30".
- Plata: en dólares (US$), como números (12.5 son US$ 12,50). Si un monto pasa de US$ 1.000, pregunta si no estará en pesos chilenos.
- Personas, grupos, eventos, contactos, tareas y gastos se nombran por su id: búscalos primero con las herramientas ver_…. Las personas del viaje salen de ver_personas (en la app, la pestaña Grupo); los grupos como Casa Palo Alto o Fintech, de ver_grupos.
- Lo personal de cada uno lo ve solo su dueño. Aquí no hay fotos, correos ni lo de Google Calendar.
- Lo que hagas les llega a los demás igual que desde la app, con sus avisos. Antes de borrar, cancelar o sacar a alguien, confírmalo con la persona.`

export function crearServidor(ctx: Contexto, origen: string, herramientas: Herramienta[] = HERRAMIENTAS): McpServer {
  const servidor = new McpServer(
    {
      name: 'puente',
      title: 'Puente',
      version: '1.0.0',
      websiteUrl: origen,
      icons: [{ src: `${origen}/iconos/icono-192.png`, mimeType: 'image/png', sizes: ['192x192'] }],
    },
    { instructions: INSTRUCCIONES },
  )
  for (const h of herramientas) {
    servidor.registerTool(
      h.nombre,
      { title: h.titulo, description: h.descripcion, inputSchema: h.entrada, annotations: anotaciones(h) },
      (args: unknown) => ejecutar(h, args, ctx),
    )
  }
  return servidor
}
