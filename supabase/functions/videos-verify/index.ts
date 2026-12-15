// =========================================================================
// videos-verify — recomputa SHA-256 INTEGRAL do objeto temporário (streaming),
// compara com o hash do cliente, move temp→definitivo (write-once) e libera
// como 'disponivel'. TUS "sucesso" NÃO basta: só libera após o hash bater.
// =========================================================================
import { createSHA256 } from "https://esm.sh/hash-wasm@4";
import { cors, json, BUCKET, getCaller, podeVerVistoria } from "../_shared/videos-common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const c = await getCaller(req);
    if (!c) return json({ error: "Não autenticado" }, 401);
    const { video_id } = await req.json().catch(() => ({}));
    if (!video_id) return json({ error: "video_id obrigatório" }, 400);

    const { data: row } = await c.admin.from("videos_vistoria")
      .select("*").eq("id", video_id).single();
    if (!row) return json({ error: "evidência inexistente" }, 404);
    if (!(await podeVerVistoria(c, row.vistoria_id))) return json({ error: "Sem acesso" }, 403);
    if (["verificado", "disponivel"].includes(row.status))
      return json({ ok: true, status: row.status, sha256: row.sha256_servidor });
    if (!["enviando", "enviado"].includes(row.status))
      return json({ error: `status ${row.status} não verificável` }, 409);
    if (!row.sha256_cliente) return json({ error: "sha256_cliente ausente" }, 400);

    // Download do temporário em streaming (service role, bucket privado)
    const url = Deno.env.get("SUPABASE_URL")!;
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const r = await fetch(`${url}/storage/v1/object/authenticated/${BUCKET}/${row.storage_key_temp}`,
      { headers: { Authorization: `Bearer ${key}`, apikey: key } });
    if (!r.ok || !r.body) return json({ error: `download ${r.status}` }, 500);

    const hasher = await createSHA256(); hasher.init();
    let size = 0; const t0 = performance.now();
    const reader = r.body.getReader();
    for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; hasher.update(value); }
    const sha = hasher.digest("hex");
    const ms = Math.round(performance.now() - t0);

    if (sha !== row.sha256_cliente) {
      await c.admin.from("videos_vistoria").update({
        status: "erro", erro_msg: "hash divergente (cliente != servidor)",
      }).eq("id", video_id);
      return json({ ok: false, status: "erro", motivo: "hash divergente", sha256_servidor: sha });
    }

    // Move temp -> definitivo (copy falha se já existir => sem sobrescrita)
    const { error: eCopy } = await c.admin.storage.from(BUCKET)
      .copy(row.storage_key_temp, row.storage_key_final);
    if (eCopy && !/exists/i.test(eCopy.message)) return json({ error: "copy: " + eCopy.message }, 500);

    await c.admin.from("videos_vistoria").update({
      status: "disponivel", sha256_servidor: sha, tamanho_bytes: size,
      verificado_em: new Date().toISOString(), disponivel_em: new Date().toISOString(),
    }).eq("id", video_id);
    await c.admin.storage.from(BUCKET).remove([row.storage_key_temp]);

    return json({ ok: true, status: "disponivel", sha256: sha, tamanho_bytes: size, hash_ms: ms });
  } catch (e) {
    return json({ error: (e as Error)?.message ?? String(e) }, 500);
  }
});
