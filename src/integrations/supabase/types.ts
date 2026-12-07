export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      connections: {
        Row: {
          checkout_currency: string | null;
          checkout_domain: string;
          created_at: string;
          exit_filter: boolean;
          id: string;
          last_publish_at: string | null;
          last_sync_at: string | null;
          name: string;
          owner_id: string;
          vitrine_currency: string | null;
          vitrine_domain: string;
        };
        Insert: {
          checkout_currency?: string | null;
          checkout_domain: string;
          created_at?: string;
          exit_filter?: boolean;
          id?: string;
          last_publish_at?: string | null;
          last_sync_at?: string | null;
          name: string;
          owner_id?: string;
          vitrine_currency?: string | null;
          vitrine_domain: string;
        };
        Update: {
          checkout_currency?: string | null;
          checkout_domain?: string;
          created_at?: string;
          exit_filter?: boolean;
          id?: string;
          last_publish_at?: string | null;
          last_sync_at?: string | null;
          name?: string;
          owner_id?: string;
          vitrine_currency?: string | null;
          vitrine_domain?: string;
        };
        Relationships: [];
      };
      matches: {
        Row: {
          checkout_variant_id: string;
          connection_id: string;
          created_at: string;
          id: string;
          source: string;
          vitrine_variant_id: string;
        };
        Insert: {
          checkout_variant_id: string;
          connection_id: string;
          created_at?: string;
          id?: string;
          source: string;
          vitrine_variant_id: string;
        };
        Update: {
          checkout_variant_id?: string;
          connection_id?: string;
          created_at?: string;
          id?: string;
          source?: string;
          vitrine_variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "matches_connection_id_fkey";
            columns: ["connection_id"];
            isOneToOne: false;
            referencedRelation: "connections";
            referencedColumns: ["id"];
          },
        ];
      };
      oauth_states: {
        Row: {
          connection_id: string;
          created_at: string;
          expires_at: string;
          id: string;
          side: string;
          state: string;
          used_at: string | null;
        };
        Insert: {
          connection_id: string;
          created_at?: string;
          expires_at: string;
          id?: string;
          side: string;
          state: string;
          used_at?: string | null;
        };
        Update: {
          connection_id?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          side?: string;
          state?: string;
          used_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "oauth_states_connection_id_fkey";
            columns: ["connection_id"];
            isOneToOne: false;
            referencedRelation: "connections";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          email: string | null;
          id: string;
          role: string;
        };
        Insert: {
          created_at?: string;
          email?: string | null;
          id: string;
          role?: string;
        };
        Update: {
          created_at?: string;
          email?: string | null;
          id?: string;
          role?: string;
        };
        Relationships: [];
      };
      shopify_stores: {
        Row: {
          access_token_encrypted: string;
          auth_mode: string;
          client_id: string | null;
          client_secret_encrypted: string | null;
          connected_at: string | null;
          connection_id: string;
          created_at: string;
          currency: string | null;
          id: string;
          last_error: string | null;
          refresh_token_encrypted: string | null;
          scopes: string | null;
          script_installed_at: string | null;
          script_theme_id: string | null;
          script_theme_name: string | null;
          shop_domain: string;
          side: string;
          status: string;
          token_expires_at: string | null;
        };
        Insert: {
          access_token_encrypted: string;
          auth_mode?: string;
          client_id?: string | null;
          client_secret_encrypted?: string | null;
          connected_at?: string | null;
          connection_id: string;
          created_at?: string;
          currency?: string | null;
          id?: string;
          last_error?: string | null;
          refresh_token_encrypted?: string | null;
          scopes?: string | null;
          script_installed_at?: string | null;
          script_theme_id?: string | null;
          script_theme_name?: string | null;
          shop_domain: string;
          side: string;
          status?: string;
          token_expires_at?: string | null;
        };
        Update: {
          access_token_encrypted?: string;
          auth_mode?: string;
          client_id?: string | null;
          client_secret_encrypted?: string | null;
          connected_at?: string | null;
          connection_id?: string;
          created_at?: string;
          currency?: string | null;
          id?: string;
          last_error?: string | null;
          refresh_token_encrypted?: string | null;
          scopes?: string | null;
          script_installed_at?: string | null;
          script_theme_id?: string | null;
          script_theme_name?: string | null;
          shop_domain?: string;
          side?: string;
          status?: string;
          token_expires_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "shopify_stores_connection_id_fkey";
            columns: ["connection_id"];
            isOneToOne: false;
            referencedRelation: "connections";
            referencedColumns: ["id"];
          },
        ];
      };
      signup_codes: {
        Row: {
          code: string;
          created_at: string;
          created_by: string | null;
          expires_at: string;
          id: string;
          note: string | null;
          revoked_at: string | null;
          used_at: string | null;
          used_by: string | null;
        };
        Insert: {
          code: string;
          created_at?: string;
          created_by?: string | null;
          expires_at: string;
          id?: string;
          note?: string | null;
          revoked_at?: string | null;
          used_at?: string | null;
          used_by?: string | null;
        };
        Update: {
          code?: string;
          created_at?: string;
          created_by?: string | null;
          expires_at?: string;
          id?: string;
          note?: string | null;
          revoked_at?: string | null;
          used_at?: string | null;
          used_by?: string | null;
        };
        Relationships: [];
      };
      variants: {
        Row: {
          connection_id: string;
          id: string;
          image_url: string | null;
          option1: string | null;
          option2: string | null;
          option3: string | null;
          price: number | null;
          product_handle: string | null;
          product_id: string;
          product_title: string | null;
          side: string;
          sku: string | null;
          synced_at: string;
          variant_id: string;
          variant_title: string | null;
        };
        Insert: {
          connection_id: string;
          id?: string;
          image_url?: string | null;
          option1?: string | null;
          option2?: string | null;
          option3?: string | null;
          price?: number | null;
          product_handle?: string | null;
          product_id: string;
          product_title?: string | null;
          side: string;
          sku?: string | null;
          synced_at?: string;
          variant_id: string;
          variant_title?: string | null;
        };
        Update: {
          connection_id?: string;
          id?: string;
          image_url?: string | null;
          option1?: string | null;
          option2?: string | null;
          option3?: string | null;
          price?: number | null;
          product_handle?: string | null;
          product_id?: string;
          product_title?: string | null;
          side?: string;
          sku?: string | null;
          synced_at?: string;
          variant_id?: string;
          variant_title?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "variants_connection_id_fkey";
            columns: ["connection_id"];
            isOneToOne: false;
            referencedRelation: "connections";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
