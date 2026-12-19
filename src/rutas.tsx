import { createBrowserRouter, Navigate, useLocation, useParams } from 'react-router'
import { Marco } from './componentes/Marco.tsx'
import { Puerta } from './componentes/Puerta.tsx'

// Mientras se carga la primera sección al abrir la app (un instante: ya está guardada en el dispositivo) no se muestra nada
function Nada() {
  return null
}

// Antes de los grupos, esa vista de Grupo se llamaba Intereses: sus direcciones viejas (enlaces, avisos) llevan a las nuevas
function DeIntereses() {
  const resto = useParams()['*']
  const { search, hash } = useLocation()
  return <Navigate to={`${resto ? `/grupo/grupos/${resto}` : '/grupo/grupos'}${search}${hash}`} replace />
}

// Acerca y Privacidad no están aquí: son páginas fijas (public/acerca.html y public/privacidad.html)
export const rutas = createBrowserRouter([
  // «Permitir», al conectar Claude o ChatGPT: fuera de Puerta y de Marco (revisa la sesión por su cuenta)
  { path: 'conectar', HydrateFallback: Nada, lazy: () => import('./pantallas/Conectar.tsx').then((m) => ({ Component: m.Conectar })) },
  {
    element: <Puerta />,
    HydrateFallback: Nada,
    children: [
      {
        element: <Marco />,
        children: [
          { index: true, element: <Navigate to="/hoy" replace /> },
          { path: 'hoy', lazy: () => import('./pantallas/hoy/Hoy.tsx').then((m) => ({ Component: m.Hoy })) },
          // /agenda, /agenda/nuevo, /agenda/mapa, /agenda/:id y /agenda/:id/editar: una sola ruta, para no perder la vista ni la semana
          { path: 'agenda/:id?/:accion?', lazy: () => import('./pantallas/agenda/Agenda.tsx').then((m) => ({ Component: m.Agenda })) },
          // /contactos, /contactos/nuevo, /contactos/:id y /contactos/:id/editar: una sola ruta, para no perder la búsqueda
          { path: 'contactos/:id?/:accion?', lazy: () => import('./pantallas/contactos/Contactos.tsx').then((m) => ({ Component: m.Contactos })) },
          // /tareas, /tareas/nueva, /tareas/:id y /tareas/:id/editar: una sola ruta, para no perder lo elegido
          { path: 'tareas/:id?/:accion?', lazy: () => import('./pantallas/tareas/Tareas.tsx').then((m) => ({ Component: m.Tareas })) },
          { path: 'gastos/:id?/:accion?', lazy: () => import('./pantallas/gastos/Gastos.tsx').then((m) => ({ Component: m.Gastos })) },
          // Una sola ruta, para que elegir a alguien no reinicie la búsqueda
          { path: 'grupo/:id?', lazy: () => import('./pantallas/grupo/Grupo.tsx').then((m) => ({ Component: m.Grupo })) },
          // Grupos, dentro de Grupo: /grupo/grupos, /grupo/grupos/nuevo, /grupo/grupos/:tema y /grupo/grupos/:tema/editar
          { path: 'grupo/grupos/:tema?/:accion?', lazy: () => import('./pantallas/grupo/Grupo.tsx').then((m) => ({ Component: m.Grupo })) },
          { path: 'grupo/intereses/*', element: <DeIntereses /> },
          { path: 'perfil', lazy: () => import('./pantallas/perfil/TuPerfil.tsx').then((m) => ({ Component: m.TuPerfil })) },
          { path: 'perfil/invitados', lazy: () => import('./pantallas/perfil/Invitados.tsx').then((m) => ({ Component: m.Invitados })) },
          // Tu calendario: elegirlo y darle permiso a Puente (se abre desde Tu perfil y desde el aviso de la Agenda)
          { path: 'perfil/calendario', lazy: () => import('./pantallas/perfil/TuCalendario.tsx').then((m) => ({ Component: m.TuCalendario })) },
          { path: '*', element: <Navigate to="/hoy" replace /> },
        ],
      },
    ],
  },
])
