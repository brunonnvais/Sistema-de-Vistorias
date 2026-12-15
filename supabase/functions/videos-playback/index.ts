// =========================================================================
// videos-playback — ÚNICA via de leitura. Valida acesso À VISTORIA + estado
// 'disponivel' e então emite URL assinada de TTL curto. O cliente nunca lê
// bytes direto nem assina sozinho (bucket privado, sem SELECT de cliente).
// =========================================================================
import { cors, json, BUCKET, getCaller, podeVerVistoria } from "../_shared/videos-common.ts";

const TTL = 300; // 5 min

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const c = await getCaller(req);
    if (!c) return json({ error: "Não autenticado" }, 401);
    const { video_id } = await req.json().catch(() => ({}));
    if (!video_id) return json({ error: "video_id obrigatório" }, 400);

    const { data: row } = await c.admin.from("videos_vistoria")
      .select("vistoria_id, storage_key_final, status, excluido_em").eq("id", video_id).single();
    if (!row) return json({ error: "evidência inexistente" }, 404);
    if (row.excluido_em) return json({ error: "evidência excluída" }, 410);
    if (row.status !== "disponivel") return json({ error: `status ${row.status}` }, 409);
    if (!(await podeVerVistoria(c, row.vistoria_id))) return json({ error: "Sem acesso" }, 403);

    const { data, error } = await c.admin.storage.from(BUCKET)
      .createSignedUrl(row.storage_key_final, TTL);
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true, url: data.signedUrl, expires_in: TTL });
  } catch (e) {
    return json({ error: (e as Error)?.message ?? String(e) }, 500);
  }
});
