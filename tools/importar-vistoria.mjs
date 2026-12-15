// =========================================================================
// importar-vistoria.mjs — Importa uma vistoria/corretiva (JSON) para o Supabase
// online, associando ao vistoriador informado (pega vistoriador_id/empresa_id
// de uma vistoria existente dele). Conexão via ~/.segredos/vistorias-supabase.env.
//
// Uso: node tools/importar-vistoria.mjs <arquivo.json> "<Nome do Vistoriador>"
//   ex: node tools/importar-vistoria.mjs ~/Downloads/corretiva_swift_g3_eletrica.json "Raphael Ramos"
// =========================================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';

const jsonArg = process.argv[2];
const nomeArg = process.argv[3] || 'Raphael Ramos';
if (!jsonArg) { console.error('Uso: node tools/importar-vistoria.mjs <arquivo.json> "<Nome>"'); process.exit(1); }

const envTxt = fs.readFileSync(path.join(os.homedir(), '.segredos', 'vistorias-supabase.env'), 'utf8');
const url = envTxt.match(/^\s*(?:export\s+)?SUPABASE_DB_URL\s*=\s*(.+)\s*$/m)[1].trim().replace(/^["']|["']$/g, '');
const v = JSON.parse(fs.readFileSync(path.resolve(jsonArg.replace(/^~/, os.homedir())), 'utf8'));

const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await c.connect();
// Descobre vistoriador_id/empresa_id/nome. Preferência: id explícito no JSON
// (v.vistoriadorId) → cadastro (perfis); senão, por nome no cadastro; senão, por
// nome numa vistoria existente (compatibilidade). Assim dá p/ importar para um
// usuário que ainda NÃO tem nenhuma vistoria.
let vistoriador_id, empresa_id, nomePerfil;
if (v.vistoriadorId) {
  const p = await c.query('select id, empresa_id, nome from perfis where id = $1', [v.vistoriadorId]);
  if (!p.rows.length) { console.error('vistoriadorId nao encontrado em perfis: ' + v.vistoriadorId); process.exit(1); }
  ({ id: vistoriador_id, empresa_id, nome: nomePerfil } = p.rows[0]);
} else {
  let who = await c.query('select id as vistoriador_id, empresa_id, nome from perfis where nome ilike $1 limit 2', ['%' + nomeArg + '%']);
  if (who.rows.length > 1) { console.error('Mais de um usuario com esse nome em perfis: ' + nomeArg + ' (seja mais especifico)'); process.exit(1); }
  if (!who.rows.length) who = await c.query('select vistoriador_id, empresa_id, vistoriador_nome as nome from vistorias where vistoriador_nome ilike $1 order by atualizado_em desc limit 1', ['%' + nomeArg + '%']);
  if (!who.rows.length) { console.error('Vistoriador nao encontrado: ' + nomeArg); process.exit(1); }
  ({ vistoriador_id, empresa_id, nome: nomePerfil } = who.rows[0]);
}

const row = {
  id: v.id, vistoriador_id, empresa_id: v.empresaId || empresa_id, vistoriador_nome: v.vistoriador || nomePerfil || nomeArg,
  cliente: v.cliente || null, empreendimento: v.empreendimento || null, tipo_vistoria: v.tipoVistoria || null,
  tipo_imovel: v.tipoImovel || null, localizacao: v.localizacao || null, periodo_inicio: v.periodoInicio || null,
  periodo_fim: v.periodoFim || null, mes_ano_ref: v.mesAnoRef || null, status: v.status || 'em_andamento',
  consideracoes_finais: v.consideracoesFinais || '', assinaturas: JSON.stringify(v.assinaturas || null),
  dados: JSON.stringify(v), atualizado_em: new Date().toISOString(),
};
const sql = `insert into vistorias (id,vistoriador_id,empresa_id,vistoriador_nome,cliente,empreendimento,tipo_vistoria,tipo_imovel,localizacao,periodo_inicio,periodo_fim,mes_ano_ref,status,consideracoes_finais,assinaturas,dados,atualizado_em)
 values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16::jsonb,$17)
 on conflict (id) do update set dados=excluded.dados, status=excluded.status, atualizado_em=excluded.atualizado_em returning id`;
const vals = [row.id, row.vistoriador_id, row.empresa_id, row.vistoriador_nome, row.cliente, row.empreendimento, row.tipo_vistoria, row.tipo_imovel, row.localizacao, row.periodo_inicio, row.periodo_fim, row.mes_ano_ref, row.status, row.consideracoes_finais, row.assinaturas, row.dados, row.atualizado_em];
const r = await c.query(sql, vals);
console.log('IMPORTADO id=', r.rows[0].id, '| vistoriador_id=', vistoriador_id, '| empresa_id=', row.empresa_id);
const chk = await c.query("select empreendimento, status, dados->>'ehCorretiva' ec, jsonb_array_length(dados->'itens') nitens from vistorias where id=$1", [row.id]);
console.log('VERIFICA:', JSON.stringify(chk.rows[0]));
await c.end();
