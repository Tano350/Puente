export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      asignados: {
        Row: {
          asignado_en: string
          hecha_en: string | null
          persona: string
          tarea: string
          tomada: boolean
        }
        Insert: {
          asignado_en?: string
          hecha_en?: string | null
          persona: string
          tarea: string
          tomada?: boolean
        }
        Update: {
          asignado_en?: string
          hecha_en?: string | null
          persona?: string
          tarea?: string
          tomada?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "asignados_persona_fkey"
            columns: ["persona"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asignados_tarea_fkey"
            columns: ["tarea"]
            isOneToOne: false
            referencedRelation: "tareas"
            referencedColumns: ["id"]
          },
        ]
      }
      asistentes: {
        Row: {
          desde: string
          estado: string
          evento: string
          persona: string
        }
        Insert: {
          desde?: string
          estado: string
          evento: string
          persona: string
        }
        Update: {
          desde?: string
          estado?: string
          evento?: string
          persona?: string
        }
        Relationships: [
          {
            foreignKeyName: "asistentes_evento_fkey"
            columns: ["evento"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asistentes_persona_fkey"
            columns: ["persona"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      avisos: {
        Row: {
          contacto: string | null
          creado_en: string
          datos: Json | null
          descartado: string | null
          enviado_en: string | null
          evento: string | null
          id: string
          intentos: number
          pago: string | null
          persona: string
          reclamado_hasta: string | null
          sale_en: string
          tarea: string | null
          tema: string | null
          tipo: string
          ultimo_error: string | null
        }
        Insert: {
          contacto?: string | null
          creado_en?: string
          datos?: Json | null
          descartado?: string | null
          enviado_en?: string | null
          evento?: string | null
          id?: string
          intentos?: number
          pago?: string | null
          persona: string
          reclamado_hasta?: string | null
          sale_en?: string
          tarea?: string | null
          tema?: string | null
          tipo: string
          ultimo_error?: string | null
        }
        Update: {
          contacto?: string | null
          creado_en?: string
          datos?: Json | null
          descartado?: string | null
          enviado_en?: string | null
          evento?: string | null
          id?: string
          intentos?: number
          pago?: string | null
          persona?: string
          reclamado_hasta?: string | null
          sale_en?: string
          tarea?: string | null
          tema?: string | null
          tipo?: string
          ultimo_error?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "avisos_contacto_fkey"
            columns: ["contacto"]
            isOneToOne: false
            referencedRelation: "contactos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "avisos_evento_fkey"
            columns: ["evento"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "avisos_pago_fkey"
            columns: ["pago"]
            isOneToOne: false
            referencedRelation: "pagos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "avisos_persona_fkey"
            columns: ["persona"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "avisos_tarea_fkey"
            columns: ["tarea"]
            isOneToOne: false
            referencedRelation: "tareas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "avisos_tema_fkey"
            columns: ["tema"]
            isOneToOne: false
            referencedRelation: "temas"
            referencedColumns: ["id"]
          },
        ]
      }
      calendarios: {
        Row: {
          google_id: string
          nombre: string
          permiso: string
          persona: string | null
          visto_en: string
        }
        Insert: {
          google_id: string
          nombre: string
          permiso: string
          persona?: string | null
          visto_en?: string
        }
        Update: {
          google_id?: string
          nombre?: string
          permiso?: string
          persona?: string | null
          visto_en?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendarios_persona_fkey"
            columns: ["persona"]
            isOneToOne: true
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      contactos: {
        Row: {
          asignado_por: string | null
          canal: Database["public"]["Enums"]["canal"] | null
          creado_en: string
          creado_por: string
          dato: string | null
          etapa: Database["public"]["Enums"]["etapa"]
          etapa_en: string
          id: string
          nombre: string
          organizacion: string | null
          personal: boolean
          responsable: string
          siguiente_fecha: string | null
          siguiente_paso: string | null
        }
        Insert: {
          asignado_por?: string | null
          canal?: Database["public"]["Enums"]["canal"] | null
          creado_en?: string
          creado_por?: string
          dato?: string | null
          etapa?: Database["public"]["Enums"]["etapa"]
          etapa_en?: string
          id?: string
          nombre: string
          organizacion?: string | null
          personal?: boolean
          responsable: string
          siguiente_fecha?: string | null
          siguiente_paso?: string | null
        }
        Update: {
          asignado_por?: string | null
          canal?: Database["public"]["Enums"]["canal"] | null
          creado_en?: string
          creado_por?: string
          dato?: string | null
          etapa?: Database["public"]["Enums"]["etapa"]
          etapa_en?: string
          id?: string
          nombre?: string
          organizacion?: string | null
          personal?: boolean
          responsable?: string
          siguiente_fecha?: string | null
          siguiente_paso?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contactos_asignado_por_fkey"
            columns: ["asignado_por"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contactos_creado_por_fkey"
            columns: ["creado_por"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contactos_responsable_fkey"
            columns: ["responsable"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      eventos: {
        Row: {
          abierto_en: string | null
          cambiado_en: string
          cancelado_en: string | null
          contacto: string | null
          creado_en: string
          creado_por: string | null
          cupos: number | null
          desde_google: boolean
          direccion: string | null
          fin: string
          google_id: string | null
          id: string
          inicio: string
          lugar: string | null
          modo: Database["public"]["Enums"]["modo_evento"]
          notas: string | null
          organizador: string | null
          tema: string | null
          tipo: Database["public"]["Enums"]["tipo_evento"]
          titulo: string
        }
        Insert: {
          abierto_en?: string | null
          cambiado_en?: string
          cancelado_en?: string | null
          contacto?: string | null
          creado_en?: string
          creado_por?: string | null
          cupos?: number | null
          desde_google?: boolean
          direccion?: string | null
          fin: string
          google_id?: string | null
          id?: string
          inicio: string
          lugar?: string | null
          modo?: Database["public"]["Enums"]["modo_evento"]
          notas?: string | null
          organizador?: string | null
          tema?: string | null
          tipo?: Database["public"]["Enums"]["tipo_evento"]
          titulo: string
        }
        Update: {
          abierto_en?: string | null
          cambiado_en?: string
          cancelado_en?: string | null
          contacto?: string | null
          creado_en?: string
          creado_por?: string | null
          cupos?: number | null
          desde_google?: boolean
          direccion?: string | null
          fin?: string
          google_id?: string | null
          id?: string
          inicio?: string
          lugar?: string | null
          modo?: Database["public"]["Enums"]["modo_evento"]
          notas?: string | null
          organizador?: string | null
          tema?: string | null
          tipo?: Database["public"]["Enums"]["tipo_evento"]
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "eventos_contacto_fkey"
            columns: ["contacto"]
            isOneToOne: false
            referencedRelation: "contactos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eventos_creado_por_fkey"
            columns: ["creado_por"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eventos_organizador_fkey"
            columns: ["organizador"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eventos_tema_fkey"
            columns: ["tema"]
            isOneToOne: false
            referencedRelation: "temas"
            referencedColumns: ["id"]
          },
        ]
      }
      eventos_mapa: {
        Row: {
          evento: string
          latitud: number
          longitud: number
        }
        Insert: {
          evento: string
          latitud: number
          longitud: number
        }
        Update: {
          evento?: string
          latitud?: number
          longitud?: number
        }
        Relationships: [
          {
            foreignKeyName: "eventos_mapa_evento_fkey"
            columns: ["evento"]
            isOneToOne: true
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
        ]
      }
      gastos: {
        Row: {
          boleta: string | null
          boleta_por: string | null
          borrado_en: string | null
          cambiado_en: string
          categoria: string
          creado_en: string
          creado_por: string
          division: string
          dolar: number | null
          dolar_a_mano: boolean
          fecha: string
          id: string
          monto: number
          pagado_por: string
          pesos: number | null
          tema: string | null
          titulo: string
        }
        Insert: {
          boleta?: string | null
          boleta_por?: string | null
          borrado_en?: string | null
          cambiado_en?: string
          categoria?: string
          creado_en?: string
          creado_por?: string
          division: string
          dolar?: number | null
          dolar_a_mano?: boolean
          fecha: string
          id?: string
          monto: number
          pagado_por: string
          pesos?: number | null
          tema?: string | null
          titulo: string
        }
        Update: {
          boleta?: string | null
          boleta_por?: string | null
          borrado_en?: string | null
          cambiado_en?: string
          categoria?: string
          creado_en?: string
          creado_por?: string
          division?: string
          dolar?: number | null
          dolar_a_mano?: boolean
          fecha?: string
          id?: string
          monto?: number
          pagado_por?: string
          pesos?: number | null
          tema?: string | null
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "gastos_boleta_por_fkey"
            columns: ["boleta_por"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gastos_creado_por_fkey"
            columns: ["creado_por"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gastos_pagado_por_fkey"
            columns: ["pagado_por"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gastos_tema_fkey"
            columns: ["tema"]
            isOneToOne: false
            referencedRelation: "temas"
            referencedColumns: ["id"]
          },
        ]
      }
      google_personal_connections: {
        Row: {
          background_after: string
          destination: string | null
          encrypted_refresh_token: string
          persona: string
          sync_lock: string | null
          sync_until: string
          visible_calendars: string[]
          write_enabled: boolean
        }
        Insert: {
          background_after?: string
          destination?: string | null
          encrypted_refresh_token: string
          persona: string
          sync_lock?: string | null
          sync_until?: string
          visible_calendars?: string[]
          write_enabled?: boolean
        }
        Update: {
          background_after?: string
          destination?: string | null
          encrypted_refresh_token?: string
          persona?: string
          sync_lock?: string | null
          sync_until?: string
          visible_calendars?: string[]
          write_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "google_personal_connections_persona_fkey"
            columns: ["persona"]
            isOneToOne: true
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      google_personal_exports: {
        Row: {
          calendar: string
          event: string
          google_id: string
          pending: boolean
          persona: string
          queued_at: string
          remove: boolean
          revision: string
        }
        Insert: {
          calendar: string
          event: string
          google_id?: string
          pending?: boolean
          persona: string
          queued_at?: string
          remove?: boolean
          revision?: string
        }
        Update: {
          calendar?: string
          event?: string
          google_id?: string
          pending?: boolean
          persona?: string
          queued_at?: string
          remove?: boolean
          revision?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_personal_exports_persona_fkey"
            columns: ["persona"]
            isOneToOne: false
            referencedRelation: "google_personal_connections"
            referencedColumns: ["persona"]
          },
        ]
      }
      interesados: {
        Row: {
          desde: string
          persona: string
          sumado_por: string | null
          tema: string
        }
        Insert: {
          desde?: string
          persona: string
          sumado_por?: string | null
          tema: string
        }
        Update: {
          desde?: string
          persona?: string
          sumado_por?: string | null
          tema?: string
        }
        Relationships: [
          {
            foreignKeyName: "interesados_persona_fkey"
            columns: ["persona"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interesados_sumado_por_fkey"
            columns: ["sumado_por"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interesados_tema_fkey"
            columns: ["tema"]
            isOneToOne: false
            referencedRelation: "temas"
            referencedColumns: ["id"]
          },
        ]
      }
      notas: {
        Row: {
          autor: string
          contacto: string
          creada_en: string
          id: string
          personal: boolean
          texto: string
        }
        Insert: {
          autor?: string
          contacto: string
          creada_en?: string
          id?: string
          personal?: boolean
          texto: string
        }
        Update: {
          autor?: string
          contacto?: string
          creada_en?: string
          id?: string
          personal?: boolean
          texto?: string
        }
        Relationships: [
          {
            foreignKeyName: "notas_autor_fkey"
            columns: ["autor"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notas_contacto_fkey"
            columns: ["contacto"]
            isOneToOne: false
            referencedRelation: "contactos"
            referencedColumns: ["id"]
          },
        ]
      }
      notas_reunion: {
        Row: {
          aprendi: string | null
          autor: string
          escrita_en: string
          evento: string
          sigue: string | null
        }
        Insert: {
          aprendi?: string | null
          autor?: string
          escrita_en?: string
          evento: string
          sigue?: string | null
        }
        Update: {
          aprendi?: string | null
          autor?: string
          escrita_en?: string
          evento?: string
          sigue?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notas_reunion_autor_fkey"
            columns: ["autor"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notas_reunion_evento_fkey"
            columns: ["evento"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
        ]
      }
      ocupados: {
        Row: {
          fin: string
          id: string
          inicio: string
          persona: string
          privado: boolean
          titulo: string
        }
        Insert: {
          fin: string
          id?: string
          inicio: string
          persona?: string
          privado?: boolean
          titulo: string
        }
        Update: {
          fin?: string
          id?: string
          inicio?: string
          persona?: string
          privado?: boolean
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "ocupados_persona_fkey"
            columns: ["persona"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      ocupados_google: {
        Row: {
          evento: string | null
          fin: string
          inicio: string
          persona: string
          privado_en_google: boolean
          serie: string | null
          titulo: string | null
        }
        Insert: {
          evento?: string | null
          fin: string
          inicio: string
          persona: string
          privado_en_google?: boolean
          serie?: string | null
          titulo?: string | null
        }
        Update: {
          evento?: string | null
          fin?: string
          inicio?: string
          persona?: string
          privado_en_google?: boolean
          serie?: string | null
          titulo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ocupados_google_persona_fkey"
            columns: ["persona"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      pagos: {
        Row: {
          a: string
          borrado_en: string | null
          creado_en: string
          de: string
          id: string
          marcado_por: string
          monto: number
        }
        Insert: {
          a: string
          borrado_en?: string | null
          creado_en?: string
          de?: string
          id?: string
          marcado_por?: string
          monto: number
        }
        Update: {
          a?: string
          borrado_en?: string | null
          creado_en?: string
          de?: string
          id?: string
          marcado_por?: string
          monto?: number
        }
        Relationships: [
          {
            foreignKeyName: "pagos_a_fkey"
            columns: ["a"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_de_fkey"
            columns: ["de"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      partes: {
        Row: {
          gasto: string
          monto: number
          persona: string
          pesos: number | null
        }
        Insert: {
          gasto: string
          monto: number
          persona: string
          pesos?: number | null
        }
        Update: {
          gasto?: string
          monto?: number
          persona?: string
          pesos?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "partes_gasto_fkey"
            columns: ["gasto"]
            isOneToOne: false
            referencedRelation: "gastos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partes_persona_fkey"
            columns: ["persona"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      personas: {
        Row: {
          administra: boolean
          aviso_agenda_en: string | null
          avisos: Json
          bienvenida_en: string | null
          carrera: string | null
          correo: string
          emprendimiento: string | null
          emprendimiento_texto: string | null
          entro_en: string | null
          foto: string | null
          foto_google: string | null
          id: string
          idioma: string
          invitada_en: string
          invitada_por: string | null
          linkedin: string | null
          llega: string | null
          nombre: string | null
          objetivos: string | null
          sacada_en: string | null
          usuario: string | null
          vuelve: string | null
        }
        Insert: {
          administra?: boolean
          aviso_agenda_en?: string | null
          avisos?: Json
          bienvenida_en?: string | null
          carrera?: string | null
          correo: string
          emprendimiento?: string | null
          emprendimiento_texto?: string | null
          entro_en?: string | null
          foto?: string | null
          foto_google?: string | null
          id?: string
          idioma?: string
          invitada_en?: string
          invitada_por?: string | null
          linkedin?: string | null
          llega?: string | null
          nombre?: string | null
          objetivos?: string | null
          sacada_en?: string | null
          usuario?: string | null
          vuelve?: string | null
        }
        Update: {
          administra?: boolean
          aviso_agenda_en?: string | null
          avisos?: Json
          bienvenida_en?: string | null
          carrera?: string | null
          correo?: string
          emprendimiento?: string | null
          emprendimiento_texto?: string | null
          entro_en?: string | null
          foto?: string | null
          foto_google?: string | null
          id?: string
          idioma?: string
          invitada_en?: string
          invitada_por?: string | null
          linkedin?: string | null
          llega?: string | null
          nombre?: string | null
          objetivos?: string | null
          sacada_en?: string | null
          usuario?: string | null
          vuelve?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "personas_invitada_por_fkey"
            columns: ["invitada_por"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      privados_google: {
        Row: {
          calendario: string
          evento: string
          pedido_en: string
          privado: boolean
          solo_puente: boolean
        }
        Insert: {
          calendario: string
          evento: string
          pedido_en?: string
          privado: boolean
          solo_puente?: boolean
        }
        Update: {
          calendario?: string
          evento?: string
          pedido_en?: string
          privado?: boolean
          solo_puente?: boolean
        }
        Relationships: []
      }
      rendiciones: {
        Row: {
          gasto: string
          marcado_en: string
          persona: string
        }
        Insert: {
          gasto: string
          marcado_en?: string
          persona?: string
        }
        Update: {
          gasto?: string
          marcado_en?: string
          persona?: string
        }
        Relationships: [
          {
            foreignKeyName: "rendiciones_gasto_fkey"
            columns: ["gasto"]
            isOneToOne: false
            referencedRelation: "gastos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rendiciones_persona_fkey"
            columns: ["persona"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      sincronizacion: {
        Row: {
          activa: boolean
          buscada_en: string | null
          cuenta: string | null
          errores: number
          ultima_vez: string | null
          unica: boolean
        }
        Insert: {
          activa?: boolean
          buscada_en?: string | null
          cuenta?: string | null
          errores?: number
          ultima_vez?: string | null
          unica?: boolean
        }
        Update: {
          activa?: boolean
          buscada_en?: string | null
          cuenta?: string | null
          errores?: number
          ultima_vez?: string | null
          unica?: boolean
        }
        Relationships: []
      }
      suscripciones: {
        Row: {
          auth: string
          creada_en: string
          endpoint: string
          p256dh: string
          persona: string
        }
        Insert: {
          auth: string
          creada_en?: string
          endpoint: string
          p256dh: string
          persona: string
        }
        Update: {
          auth?: string
          creada_en?: string
          endpoint?: string
          p256dh?: string
          persona?: string
        }
        Relationships: [
          {
            foreignKeyName: "suscripciones_persona_fkey"
            columns: ["persona"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      tareas: {
        Row: {
          borrada_en: string | null
          cada_uno: boolean
          creada_en: string
          creada_por: string
          id: string
          notas: string | null
          para: string | null
          personal: boolean
          tema: string | null
          titulo: string
        }
        Insert: {
          borrada_en?: string | null
          cada_uno?: boolean
          creada_en?: string
          creada_por?: string
          id?: string
          notas?: string | null
          para?: string | null
          personal?: boolean
          tema?: string | null
          titulo: string
        }
        Update: {
          borrada_en?: string | null
          cada_uno?: boolean
          creada_en?: string
          creada_por?: string
          id?: string
          notas?: string | null
          para?: string | null
          personal?: boolean
          tema?: string | null
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "tareas_creada_por_fkey"
            columns: ["creada_por"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tareas_tema_fkey"
            columns: ["tema"]
            isOneToOne: false
            referencedRelation: "temas"
            referencedColumns: ["id"]
          },
        ]
      }
      temas: {
        Row: {
          borrado_en: string | null
          creado_en: string
          creado_por: string
          de_que_trata: string | null
          id: string
          nombre: string
        }
        Insert: {
          borrado_en?: string | null
          creado_en?: string
          creado_por?: string
          de_que_trata?: string | null
          id?: string
          nombre: string
        }
        Update: {
          borrado_en?: string | null
          creado_en?: string
          creado_por?: string
          de_que_trata?: string | null
          id?: string
          nombre?: string
        }
        Relationships: [
          {
            foreignKeyName: "temas_creado_por_fkey"
            columns: ["creado_por"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      administro: { Args: never; Returns: boolean }
      agendas: {
        Args: { desde: string; hasta: string }
        Returns: {
          cambiable: boolean
          fin: string
          id: string
          inicio: string
          origen: string
          persona: string
          privado: boolean
          titulo: string
        }[]
      }
      anotar_gasto: {
        Args: {
          categoria: string
          division: string
          dolar?: number
          dolar_a_mano?: boolean
          fecha: string
          grupo?: string
          id?: string
          monto: number
          pagado_por: string
          partes: Json
          pesos?: number
          titulo: string
        }
        Returns: {
          boleta: string | null
          boleta_por: string | null
          borrado_en: string | null
          cambiado_en: string
          categoria: string
          creado_en: string
          creado_por: string
          division: string
          dolar: number | null
          dolar_a_mano: boolean
          fecha: string
          id: string
          monto: number
          pagado_por: string
          pesos: number | null
          tema: string | null
          titulo: string
        }
        SetofOptions: {
          from: "*"
          to: "gastos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      antes_de_crear_usuario: { Args: { event: Json }; Returns: Json }
      asignar_calendario: {
        Args: { google_id: string; persona: string }
        Returns: undefined
      }
      avisos_en_pausa: { Args: never; Returns: boolean }
      borrar_gasto: { Args: { gasto: string }; Returns: undefined }
      borrar_tarea: { Args: { tarea: string }; Returns: undefined }
      borrar_tema: { Args: { tema: string }; Returns: number }
      buscar_calendarios: { Args: never; Returns: undefined }
      calendario_conectado: { Args: never; Returns: boolean }
      calendarios_del_viaje: {
        Args: never
        Returns: {
          google_id: string
          nombre: string
          permiso: string
          persona: string | null
          visto_en: string
        }[]
        SetofOptions: {
          from: "*"
          to: "calendarios"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      calendarios_libres: {
        Args: never
        Returns: {
          google_id: string
          nombre: string
        }[]
      }
      cambiar_gasto: {
        Args: {
          actualizar_grupo?: boolean
          categoria: string
          division: string
          dolar?: number
          dolar_a_mano?: boolean
          fecha: string
          gasto: string
          grupo?: string
          monto: number
          pagado_por: string
          partes: Json
          pesos?: number
          titulo: string
        }
        Returns: {
          boleta: string | null
          boleta_por: string | null
          borrado_en: string | null
          cambiado_en: string
          categoria: string
          creado_en: string
          creado_por: string
          division: string
          dolar: number | null
          dolar_a_mano: boolean
          fecha: string
          id: string
          monto: number
          pagado_por: string
          pesos: number | null
          tema: string | null
          titulo: string
        }
        SetofOptions: {
          from: "*"
          to: "gastos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cambiar_tarea: {
        Args: {
          cada_uno: boolean
          cambia_tema?: boolean
          notas?: string
          para?: string
          personal: boolean
          personas: string[]
          tarea: string
          tema?: string
          titulo: string
        }
        Returns: {
          borrada_en: string | null
          cada_uno: boolean
          creada_en: string
          creada_por: string
          id: string
          notas: string | null
          para: string | null
          personal: boolean
          tema: string | null
          titulo: string
        }
        SetofOptions: {
          from: "*"
          to: "tareas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cambiar_tema: {
        Args: { de_que_trata?: string; nombre: string; tema: string }
        Returns: {
          borrado_en: string | null
          creado_en: string
          creado_por: string
          de_que_trata: string | null
          id: string
          nombre: string
        }
        SetofOptions: {
          from: "*"
          to: "temas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cambio_boleta: { Args: { gasto: string }; Returns: boolean }
      cambio_gasto: { Args: { gasto: string }; Returns: boolean }
      cambio_tarea: { Args: { tarea: string }; Returns: boolean }
      cambio_tema: { Args: { tema: string }; Returns: boolean }
      crear_tarea: {
        Args: {
          cada_uno: boolean
          id?: string
          notas?: string
          para?: string
          personal: boolean
          personas: string[]
          tema?: string
          titulo: string
        }
        Returns: {
          borrada_en: string | null
          cada_uno: boolean
          creada_en: string
          creada_por: string
          id: string
          notas: string | null
          para: string | null
          personal: boolean
          tema: string | null
          titulo: string
        }
        SetofOptions: {
          from: "*"
          to: "tareas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crear_tema: {
        Args: { de_que_trata?: string; id?: string; nombre: string }
        Returns: {
          borrado_en: string | null
          creado_en: string
          creado_por: string
          de_que_trata: string | null
          id: string
          nombre: string
        }
        SetofOptions: {
          from: "*"
          to: "temas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      desde_ia: { Args: never; Returns: boolean }
      deshacer_pago: { Args: { pago: string }; Returns: undefined }
      deshacer_sumar: {
        Args: { personas: string[]; tema: string }
        Returns: undefined
      }
      despertar_avisos: { Args: never; Returns: undefined }
      devolver: { Args: { persona: string }; Returns: undefined }
      devolver_gasto: { Args: { gasto: string }; Returns: undefined }
      devolver_tarea: { Args: { tarea: string }; Returns: undefined }
      devolver_tema: { Args: { tema: string }; Returns: undefined }
      elegir_mi_calendario: { Args: { google_id: string }; Returns: undefined }
      encolar_aviso: {
        Args: {
          contacto?: string
          datos?: Json
          evento?: string
          pago?: string
          persona: string
          tarea?: string
          tema?: string
          tipo: string
        }
        Returns: boolean
      }
      encolar_recordatorios_de_tareas: {
        Args: { ahora: string }
        Returns: number
      }
      esperar: { Args: { evento: string }; Returns: number }
      esta_alla: {
        Args: { momento: string; persona: string }
        Returns: boolean
      }
      estado_sincronizacion: {
        Args: never
        Returns: {
          activa: boolean
          buscada_en: string | null
          cuenta: string | null
          errores: number
          ultima_vez: string | null
          unica: boolean
        }[]
        SetofOptions: {
          from: "*"
          to: "sincronizacion"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      gasto_de_ruta: { Args: { ruta: string }; Returns: string }
      gente_de_tarea: { Args: { personas: string[] }; Returns: string[] }
      guardar_acceso_google: { Args: { llave: string }; Returns: undefined }
      guardar_partes: {
        Args: {
          division: string
          gasto: string
          monto: number
          pagado_por: string
          partes: Json
        }
        Returns: undefined
      }
      invitar: {
        Args: { correo_nuevo: string; nombre?: string }
        Returns: {
          administra: boolean
          aviso_agenda_en: string | null
          avisos: Json
          bienvenida_en: string | null
          carrera: string | null
          correo: string
          emprendimiento: string | null
          emprendimiento_texto: string | null
          entro_en: string | null
          foto: string | null
          foto_google: string | null
          id: string
          idioma: string
          invitada_en: string
          invitada_por: string | null
          linkedin: string | null
          llega: string | null
          nombre: string | null
          objetivos: string | null
          sacada_en: string | null
          usuario: string | null
          vuelve: string | null
        }
        SetofOptions: {
          from: "*"
          to: "personas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ir: { Args: { evento: string }; Returns: string }
      le_interesa: { Args: { persona: string; tema: string }; Returns: boolean }
      libres: {
        Args: { desde: string; hasta: string; tema?: string }
        Returns: {
          alla: number
          libres: number
        }[]
      }
      llenar_cupos: { Args: { evento: string }; Returns: undefined }
      marcar_pagado: {
        Args: { a: string; monto: number; visto_hasta?: string }
        Returns: {
          a: string
          borrado_en: string | null
          creado_en: string
          de: string
          id: string
          marcado_por: string
          monto: number
        }
        SetofOptions: {
          from: "*"
          to: "pagos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      marcar_privado_google: {
        Args: { evento: string; privado: boolean }
        Returns: undefined
      }
      marcar_recibido: {
        Args: { de: string; monto: number; visto_hasta?: string }
        Returns: {
          a: string
          borrado_en: string | null
          creado_en: string
          de: string
          id: string
          marcado_por: string
          monto: number
        }
        SetofOptions: {
          from: "*"
          to: "pagos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      marcar_tarea: {
        Args: { hecha: boolean; tarea: string }
        Returns: undefined
      }
      me_interesa: { Args: { tema: string }; Returns: undefined }
      mi_calendario: {
        Args: never
        Returns: {
          activa: boolean
          cuenta: string
          encontrado: boolean
          google_id: string
          nombre: string
          permiso: string
        }[]
      }
      mi_persona: { Args: never; Returns: string }
      no_ir: { Args: { evento: string }; Returns: undefined }
      pedir_vuelta: {
        Args: { calendario?: string; corta: boolean }
        Returns: undefined
      }
      poner_boleta: {
        Args: { gasto: string; ruta?: string }
        Returns: undefined
      }
      puedo_etiquetar_gasto: {
        Args: { grupo: string; persona: string }
        Returns: boolean
      }
      pulso: { Args: never; Returns: string }
      quiere_aviso: {
        Args: { persona: string; tipo: string }
        Returns: boolean
      }
      reloj_de_avisos: { Args: never; Returns: undefined }
      sacar: { Args: { persona: string }; Returns: undefined }
      sacar_de_evento: {
        Args: { evento: string; persona: string }
        Returns: undefined
      }
      sincronizar_calendarios: { Args: { activa: boolean }; Returns: undefined }
      solo_para_tema: {
        Args: {
          abierto_en: string
          modo: Database["public"]["Enums"]["modo_evento"]
          tema: string
        }
        Returns: boolean
      }
      soltar_tarea: { Args: { tarea: string }; Returns: undefined }
      sumar_a_evento: {
        Args: { avisar?: boolean; evento: string; persona: string }
        Returns: undefined
      }
      sumar_a_tema: {
        Args: { personas: string[]; tema: string }
        Returns: string[]
      }
      take_personal_calendar_background_batch: {
        Args: never
        Returns: {
          destination: string
          encrypted_refresh_token: string
          persona: string
          visible_calendars: string[]
          write_enabled: boolean
        }[]
      }
      tomar_tarea: { Args: { tarea: string }; Returns: undefined }
      veo_gasto: { Args: { gasto: string }; Returns: boolean }
      ya_no_me_interesa: { Args: { tema: string }; Returns: undefined }
    }
    Enums: {
      canal: "correo" | "linkedin" | "telefono"
      etapa:
        | "por_contactar"
        | "contactado"
        | "respondio"
        | "reunion_agendada"
        | "reunion_hecha"
        | "descartado"
      modo_evento: "para_todos" | "con_cupo" | "cerrado"
      tipo_evento: "visita" | "reunion" | "comida" | "otro"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      canal: ["correo", "linkedin", "telefono"],
      etapa: [
        "por_contactar",
        "contactado",
        "respondio",
        "reunion_agendada",
        "reunion_hecha",
        "descartado",
      ],
      modo_evento: ["para_todos", "con_cupo", "cerrado"],
      tipo_evento: ["visita", "reunion", "comida", "otro"],
    },
  },
} as const
