// Generated from information_schema.columns after applying 001_dispatch.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];
type Table<T> = {
  Row: T;
  Insert: Partial<T>;
  Update: Partial<T>;
  Relationships: [];
};
export type Database = {
  public: {
    Tables: {
      media: Table<{ path: string; created_at: string; expires_at: string | null }>;
      admin_config: Table<{
        singleton: boolean;
        admin_id: string | null;
        sender: string | null;
        default_image: string | null;
        gpay_no1: string | null;
        gpay_no2: string | null;
        synced_at: string | null;
        sync_error: string | null;
        sync_until: string | null;
        worker: string | null;
        lease: string | null;
        throttle: string | null;
      }>;
      attempts: Table<{
        id: string;
        message_id: string;
        num: number;
        token: string;
        sender: string;
        phone: string;
        state: string;
        request_id: string | null;
        wamid: string | null;
        error: string | null;
        created_at: string | null;
        finished_at: string | null;
      }>;
      campaigns: Table<{
        id: string;
        creator: string;
        template_id: string;
        snapshot: Json;
        total: number;
        state: string;
        reason: string | null;
        created_at: string | null;
        confirmed_at: string | null;
        started_at: string | null;
        finished_at: string | null;
        refreshed_at: string | null;
      }>;
      events: Table<{
        fingerprint: string;
        sender: string;
        request_id: string | null;
        wamid: string | null;
        phone: string;
        status: string;
        provider_at: string | null;
        received_at: string | null;
        attempt_id: string | null;
        anomaly: boolean | null;
      }>;
      limits: Table<{
        key: string;
        hits: number | null;
        expires: string | null;
      }>;
      messages: Table<{
        id: string;
        campaign_id: string;
        phone: string;
        name: string;
        chunk: number;
        row_num: number;
        params: Json;
        rendered: string;
        status: string;
        attempts: number;
        due: string | null;
        token: string | null;
        lease: string | null;
        error: string | null;
        retryable: boolean | null;
        request_id: string | null;
        wamid: string | null;
        report_at: string | null;
        reports: number | null;
        updated_at: string | null;
        accepted_at: string | null;
        sent_at: string | null;
        delivered_at: string | null;
        read_at: string | null;
        failed_at: string | null;
      }>;
      senders: Table<{
        id: string;
        waba: string;
        phone: string;
        connected: boolean;
        synced_at: string | null;
      }>;
      suppressions: Table<{
        phone: string;
        reason: string;
        created_at: string | null;
      }>;
      templates: Table<{
        id: string;
        sender: string;
        meta: string;
        provider: string;
        name: string;
        language: string;
        category: string;
        approval: string;
        variables: number;
        components: Json;
        hash: string;
        label: string | null;
        active: boolean | null;
        mappings: Json | null;
        synced_at: string | null;
      }>;
    };
    Views: {
      summary: {
        Row: {
          id: string | null;
          state: string | null;
          total: number | null;
          created_at: string | null;
          confirmed_at: string | null;
          started_at: string | null;
          finished_at: string | null;
          reason: string | null;
          template: string | null;
          sender: string | null;
          counts: Json | null;
        };
        Relationships: [];
      };
    };
    Functions: { control: { Args: { op: string; p: Json }; Returns: Json }; campaign_action: { Args: { cid: string; action: string }; Returns: boolean } };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
