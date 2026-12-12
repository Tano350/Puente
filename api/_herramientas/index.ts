import type { Herramienta } from '../_puente/herramienta.ts'
import { contactos } from './contactos.ts'
import { eventos } from './eventos.ts'
import { gastos } from './gastos.ts'
import { perfil } from './perfil.ts'
import { tareas } from './tareas.ts'
import { grupos } from './grupos.ts'

// Todas las herramientas del MCP, sección por sección, en el orden de la app
export const HERRAMIENTAS: Herramienta[] = [...perfil, ...eventos, ...contactos, ...tareas, ...grupos, ...gastos]
