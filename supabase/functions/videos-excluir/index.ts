// =========================================================================
// videos-excluir — exclusão LÓGICA de evidência (nunca física). Só admin/dev
// da MESMA empresa (ou plataforma). O objeto no Storage é preservado.
// =========================================================================
import { cors, json, getCaller, podeVerVistoria, ehAdmin } from "../_shared/videos-common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const c = await getCaller(req);
    if (!c) return json({ error: "Não autenticado" }, 401);
    if (!ehAdmin(c)) return json({ error: "Sem permissão (requer admin/dev)" }, 403);
    const { video_id, motivo } = await req.json().catch(() => ({}));
    if (!video_id) return json({ error: "video_id obrigatório" }, 400);

    const { data: row } = await c.admin.from("videos_vistoria")
      .select("vistoria_id, empresa_id, excluido_em").eq("id", video_id).single();
    if (!row) return json({ error: "evidência inexistente" }, 404);
    if (row.excluido_em) return json({ ok: true, ja_excluida: true });
    if (!(await podeVerVistoria(c, row.vistoria_id))) return json({ error: "Sem acesso" }, 403);
    if (!c.perfil?.plataforma && row.empresa_id !== c.perfil?.empresa_id)
      return json({ error: "Evidência de outra empresa" }, 403);

    // Exclusão lógica (service role conduz; objeto no Storage é preservado).
    const { error } = await c.admin.from("videos_vistoria").update({
      status: "excluido", excluido_em: new Date().toISOString(),
      excluido_por: c.uid, erro_msg: motivo ?? null,
    }).eq("id", video_id);
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true, status: "excluido" });
  } catch (e) {
    return json({ error: (e as Error)?.message ?? String(e) }, 500);
  }
});
