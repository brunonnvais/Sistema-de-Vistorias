// =========================================================================
// _shared/videos-common.ts — utilidades das Edge Functions de vídeo.
// Reaproveita o padrão real do projeto (ver functions/admin-usuarios):
// cliente "asUser" (JWT do chamador) p/ identidade + "admin" (service_role).
// =========================================================================
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status, headers: { ...cors, "Content-Type": "application/json" },
  });
}

export const BUCKET = "evidencias-video";

export interface Caller { uid: string; admin: SupabaseClient; perfil: Perfil | null; }
export interface Perfil { papel: string; empresa_id: string | null; plataforma: boolean; }

export async function getCaller(req: Request): Promise<Caller | null> {
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = req.headers.get("Authorization") ?? "";
  const asUser = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
  const { data } = await asUser.auth.getUser();
  const uid = data?.user?.id;
  if (!uid) return null;
  const admin = createClient(url, svc);
  const { data: perfil } = await admin
    .from("perfis").select("papel, empresa_id, plataforma").eq("id", uid).single();
  return { uid, admin, perfil: perfil as Perfil | null };
}

// Espelha public.pode_ver_vistoria (autorização POR VISTORIA), mas aqui no
// código porque a function roda com service_role (auth.uid() é nulo no SQL).
export async function podeVerVistoria(c: Caller, vistoriaId: string): Promise<boolean> {
  if (!c.perfil) return false;
  if (c.perfil.plataforma) return true;
  const { data: v } = await c.admin
    .from("vistorias").select("empresa_id, vistoriador_id").eq("id", vistoriaId).single();
  if (!v) return false;
  if (v.empresa_id !== c.perfil.empresa_id) return false;
  if (v.vistoriador_id === c.uid) return true;
  if (c.perfil.papel === "dev") return true;
  if (c.perfil.papel === "admin") {
    const { data: criados } = await c.admin.from("perfis").select("id").eq("criado_por", c.uid);
    return !!criados?.some((p: { id: string }) => p.id === v.vistoriador_id);
  }
  return false;
}

export function ehAdmin(c: Caller): boolean {
  return !!c.perfil && (c.perfil.plataforma || c.perfil.papel === "admin" || c.perfil.papel === "dev");
}
