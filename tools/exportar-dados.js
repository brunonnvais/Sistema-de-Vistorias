#!/usr/bin/env node
/* =========================================================================
 * exportar-dados.js — Baixa TODO o conteúdo do banco de vistorias para
 * arquivos JSON locais, usando apenas um login de usuário do próprio app.
 *
 * Existe porque o acesso ao painel do Supabase se perdeu: sem service_role
 * não dá para tirar um dump, mas o RLS libera a leitura completa para quem
 * tem perfil de admin/dev. Todo o conteúdo do app (inclusive as fotos das
 * vistorias) mora em colunas de texto/jsonb, então isto captura tudo.
 *
 * Uso:
 *   node tools/exportar-dados.js
 *   node tools/exportar-dados.js --saida "C:/caminho/da/pasta"
 *
 * A senha é pedida no terminal, não fica em arquivo nem em variável.
 * ========================================================================= */
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const URL_BASE = 'https://cvyzjyopuptncgkosjvb.supabase.co';
const ANON = 'sb_publishable_MaVzuXbd7ae-w1wXOhCSKw_P5ZrkiR8';

// Tabelas do app. 'vistorias' carrega as fotos dentro da coluna 'dados'.
const TABELAS = ['empresas', 'perfis', 'departamentos', 'locais', 'vistorias', 'demandas'];
const PAGINA = 200; // o payload de vistorias é pesado; lotes pequenos evitam timeout

function argumento(nome, padrao) {
  const i = process.argv.indexOf(nome);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : padrao;
}

let _rl = null;
const _fila = [];      // linhas ja recebidas e ainda nao consumidas
const _esperando = []; // perguntas aguardando linha
let _fim = false;

function leitor() {
  if (_rl) return _rl;
  _rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  _rl.on('line', (linha) => {
    const proximo = _esperando.shift();
    if (proximo) proximo(linha);
    else _fila.push(linha);
  });
  _rl.on('close', () => {
    _fim = true;
    while (_esperando.length) _esperando.shift()('');
  });
  return _rl;
}

function perguntar(texto, oculto) {
  const rl = leitor();
  // Esconder o que e digitado so funciona num terminal de verdade.
  const escondido = oculto && process.stdin.isTTY;
  process.stdout.write(texto);
  if (escondido) rl._writeToOutput = () => {};
  return new Promise((resolve) => {
    const entregar = (linha) => {
      if (escondido) { rl._writeToOutput = (str) => process.stdout.write(str); process.stdout.write('\n'); }
      resolve(String(linha == null ? '' : linha).trim());
    };
    if (_fila.length) return entregar(_fila.shift());
    if (_fim) return entregar('');
    _esperando.push(entregar);
  });
}

function fecharLeitor() {
  if (_rl) { _rl.close(); _rl = null; }
  try { process.stdin.pause(); process.stdin.unref(); } catch (e) {}
}

async function entrar(email, senha) {
  const r = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: senha }),
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) {
    throw new Error('Login recusado: ' + (j.error_description || j.msg || j.error || r.status));
  }
  return j.access_token;
}

// Lê a tabela inteira, paginando via Range (o PostgREST limita a resposta).
async function baixarTabela(tabela, token) {
  const linhas = [];
  for (let de = 0; ; de += PAGINA) {
    const ate = de + PAGINA - 1;
    const r = await fetch(`${URL_BASE}/rest/v1/${tabela}?select=*`, {
      headers: {
        apikey: ANON,
        Authorization: `Bearer ${token}`,
        Range: `${de}-${ate}`,
        'Range-Unit': 'items',
      },
    });
    if (!r.ok) {
      const txt = await r.text();
      throw new Error(`${tabela}: HTTP ${r.status} ${txt.slice(0, 160)}`);
    }
    const lote = await r.json();
    linhas.push(...lote);
    process.stdout.write(`\r  ${tabela}: ${linhas.length} linha(s)...`);
    if (lote.length < PAGINA) break;
  }
  process.stdout.write(`\r  ${tabela}: ${linhas.length} linha(s)   \n`);
  return linhas;
}

(async () => {
  const carimbo = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const saida = path.resolve(argumento('--saida', path.join(require('os').homedir(), 'backup-vistoria-vs', carimbo)));

  console.log('Export do banco de vistorias');
  console.log('Projeto :', URL_BASE);
  console.log('Destino :', saida);
  console.log('\nUse um login com perfil admin/dev — o RLS limita o que cada perfil enxerga.\n');

  const email = await perguntar('E-mail: ');
  const senha = await perguntar('Senha: ', true);

  fecharLeitor();

  console.log('\nEntrando...');
  const token = await entrar(email, senha);
  console.log('Login OK.\n');

  fs.mkdirSync(saida, { recursive: true });
  const resumo = {};
  let bytes = 0;

  for (const t of TABELAS) {
    try {
      const linhas = await baixarTabela(t, token);
      const arquivo = path.join(saida, t + '.json');
      const conteudo = JSON.stringify(linhas, null, 2);
      fs.writeFileSync(arquivo, conteudo, 'utf8');
      resumo[t] = linhas.length;
      bytes += Buffer.byteLength(conteudo);
    } catch (e) {
      console.log(`  ${t}: FALHOU — ${e.message}`);
      resumo[t] = 'erro: ' + e.message;
    }
  }

  fs.writeFileSync(path.join(saida, '_resumo.json'), JSON.stringify({
    projeto: URL_BASE,
    exportadoEm: new Date().toISOString(),
    exportadoPor: email,
    tabelas: resumo,
    observacao: 'auth.users (senhas) nao sai por aqui: exige service_role. '
      + 'Schema versionado em supabase/*.sql. O app nao usa Storage — todo o '
      + 'conteudo, fotos incluidas, esta nestas tabelas.',
  }, null, 2), 'utf8');

  console.log('\n---------------------------------------------');
  Object.entries(resumo).forEach(([t, n]) => console.log(`  ${t.padEnd(15)} ${n}`));
  console.log(`  ${'total'.padEnd(15)} ${(bytes / 1024 / 1024).toFixed(1)} MB`);
  console.log('---------------------------------------------');
  console.log('\nSalvo em:', saida);
  console.log('Guarde esta pasta fora da maquina tambem (drive/pendrive).');
})().catch((e) => {
  fecharLeitor();
  console.error('\nERRO:', e.message);
  process.exitCode = 1;
});
