// =========================================================================
// videos-iniciar — reserva a evidência (linha 'pendente' + chave temporária)
// após validar o acesso À VISTORIA, e devolve o alvo de upload (TUS resumível
// com JWT e/ou URL de upload assinada). NÃO expõe service_role ao cliente.
// =========================================================================
import { cors, json, BUCKET, getCaller, podeVerVistoria } from "../_shared/videos-common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const c = await getCaller(req);
    if (!c) return json({ error: "Não autenticado" }, 401);

    const b = await req.json().catch(() => ({}));
    const vistoria_id = b?.vistoria_id;
    if (!vistoria_id) return json({ error: "vistoria_id obrigatório" }, 400);
    if (!(await podeVerVistoria(c, vistoria_id))) return json({ error: "Sem acesso à vistoria" }, 403);

    // Cria a linha (service role): triggers calculam empresa_id e as chaves.
    const { data: row, error } = await c.admin.from("videos_vistoria").insert({
      vistoria_id,
      autor_id: c.uid,
      escopo: b.escopo ?? "vistoria",
      ambiente_id: b.ambiente_id ?? null,
      item_id: b.item_id ?? null,
      titulo: b.titulo ?? null,
      descricao: b.descricao ?? null,
      mime: b.mime ?? "video/mp4",
      tamanho_bytes: b.tamanho_bytes ?? null,
      duracao_s: b.duracao_s ?? null,
      sha256_cliente: b.sha256_cliente ?? null,
      capturado_em: b.capturado_em ?? null,
      status: "pendente",
    }).select("id, upload_attempt_id, storage_bucket, storage_key_temp").single();
    if (error) return json({ error: error.message }, 400);

    // URL de upload assinada para a chave temporária (alternativa ao TUS+JWT).
    const { data: su } = await c.admin.storage.from(BUCKET)
      .createSignedUploadUrl(row.storage_key_temp);

    return json({
      ok: true,
      video_id: row.id,
      upload_attempt_id: row.upload_attempt_id,
      bucket: row.storage_bucket,
      storage_key_temp: row.storage_key_temp,
      resumable_endpoint: Deno.env.get("SUPABASE_URL")! + "/storage/v1/upload/resumable",
      signed_upload: su ? { path: su.path, token: su.token, signedUrl: su.signedUrl } : null,
    });
  } catch (e) {
    return json({ error: (e as Error)?.message ?? String(e) }, 500);
  }
});
