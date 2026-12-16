// Generated offline for migration tests. Use live.ts for deployed public types.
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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      cloud_item_state: {
        Row: {
          accessed_at: string | null
          favorite: boolean
          item_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accessed_at?: string | null
          favorite?: boolean
          item_id: string
          user_id: string
        }
        Update: {
          accessed_at?: string | null
          favorite?: boolean
          item_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cloud_item_state_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "cloud_items"
            referencedColumns: ["id"]
          },
        ]
      }
      cloud_items: {
        Row: {
          created_at: string
          id: string
          kind: string
          mime_type: string | null
          modified_at: string
          name: string
          owner_id: string
          parent_id: string | null
          size_bytes: number
          trashed_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          mime_type?: string | null
          modified_at?: string
          name: string
          owner_id: string
          parent_id?: string | null
          size_bytes?: number
          trashed_at?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          mime_type?: string | null
          modified_at?: string
          name?: string
          owner_id?: string
          parent_id?: string | null
          size_bytes?: number
          trashed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cloud_items_owner_id_parent_id_fkey"
            columns: ["owner_id", "parent_id"]
            isOneToOne: false
            referencedRelation: "cloud_items"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      cloud_notifications: {
        Row: {
          created_at: string
          id: string
          message: string
          read_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message: string
          read_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          read_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      cloud_objects: {
        Row: {
          b2_version: string | null
          deleting_at: string | null
          item_id: string
          object_key: string
          provider: string
          stored_bytes: number | null
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          b2_version?: string | null
          deleting_at?: string | null
          item_id: string
          object_key: string
          provider: string
          stored_bytes?: number | null
          verified_at?: string | null
        }
        Update: {
          b2_version?: string | null
          deleting_at?: string | null
          item_id?: string
          object_key?: string
          provider?: string
          stored_bytes?: number | null
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cloud_objects_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: true
            referencedRelation: "cloud_items"
            referencedColumns: ["id"]
          },
        ]
      }
      cloud_preferences: {
        Row: {
          auto_backup: boolean
          include_videos: boolean
          layout: string
          locale: string
          notify_shares: boolean
          notify_storage: boolean
          notify_uploads: boolean
          theme: string
          user_id: string
          wifi_only: boolean
        }
        ComputedFields: never
        Insert: {
          auto_backup?: boolean
          include_videos?: boolean
          layout?: string
          locale?: string
          notify_shares?: boolean
          notify_storage?: boolean
          notify_uploads?: boolean
          theme?: string
          user_id: string
          wifi_only?: boolean
        }
        Update: {
          auto_backup?: boolean
          include_videos?: boolean
          layout?: string
          locale?: string
          notify_shares?: boolean
          notify_storage?: boolean
          notify_uploads?: boolean
          theme?: string
          user_id?: string
          wifi_only?: boolean
        }
        Relationships: []
      }
      cloud_profiles: {
        Row: {
          created_at: string
          display_name: string
          quota_bytes: number
          storage_band: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          quota_bytes?: number
          storage_band?: number
          user_id: string
        }
        Update: {
          created_at?: string
          display_name?: string
          quota_bytes?: number
          storage_band?: number
          user_id?: string
        }
        Relationships: []
      }
      cloud_shares: {
        Row: {
          created_at: string
          expires_at: string | null
          item_id: string
          owner_id: string
          permission: string
          recipient_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          item_id: string
          owner_id: string
          permission: string
          recipient_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          item_id?: string
          owner_id?: string
          permission?: string
          recipient_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cloud_shares_owner_id_item_id_fkey"
            columns: ["owner_id", "item_id"]
            isOneToOne: false
            referencedRelation: "cloud_items"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      cloud_transfers: {
        Row: {
          created_at: string
          direction: string
          id: string
          item_id: string | null
          status: string
          total_bytes: number
          transferred_bytes: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          direction: string
          id?: string
          item_id?: string | null
          status: string
          total_bytes: number
          transferred_bytes?: number
          user_id: string
        }
        Update: {
          created_at?: string
          direction?: string
          id?: string
          item_id?: string | null
          status?: string
          total_bytes?: number
          transferred_bytes?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cloud_transfers_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "cloud_items"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const

// SQL adapter rows, never exposed through PostgREST. Treat view fields as nullable.
export type PrivateRows = {
  parts: {
    etag: string
    part_no: number
    stored_bytes: string
    transfer_id: string
  }
  platform_usage: {
    allocated_bytes: string | null
    committed_bytes: string | null
    known_object_bytes: string | null
    pending_provider_bytes: string | null
    reserved_bytes: string | null
    unmeasured_objects: string | null
  }
  quota_admins: {
    user_id: string
  }
  quota_history: {
    actor_id: string
    changed_at: string
    new_bytes: string
    old_bytes: string
    reason: string
    request_id: string
    target_id: string | null
  }
  settings: {
    default_bytes: string
    singleton: boolean
    thresholds: number[]
    uploads_enabled: boolean
  }
  uploads: {
    cleanup_pending: boolean
    expected_stored_bytes: string
    expires_at: string
    filename: string
    kind: string
    multipart_id: string | null
    object_key: string
    parent_id: string | null
    transfer_id: string
    verified_version: string | null
  }
  usage: {
    available_bytes: string | null
    committed_bytes: string | null
    display_name: string | null
    over_limit: boolean | null
    quota_bytes: string | null
    reserved_bytes: string | null
    user_id: string | null
    utilization_pct: string | null
  }
}
