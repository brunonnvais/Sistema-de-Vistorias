/* =========================================================================
 * supabase-config.js — Endereço e chave PÚBLICA do Supabase.
 *
 * O mesmo arquivo serve produção e desenvolvimento: o backend é escolhido
 * pelo endereço em que o app foi aberto.
 *   - vistoria-vs.vercel.app (ou outro domínio público) → Supabase ONLINE
 *   - localhost, 127.0.0.1 ou IP da rede interna        → Supabase LOCAL
 *     (Docker, `supabase start`), porta 54321 da mesma máquina
 * Assim dá para desenvolver sem gravar nada no banco que a equipe usa.
 *
 * As chaves aqui são públicas (publishable); o acesso é controlado por RLS.
 * A chave local é o padrão do Supabase CLI e só funciona na cópia local.
 * ========================================================================= */
const SUPABASE_AMBIENTES = {
  online: {
    url: 'https://cvyzjyopuptncgkosjvb.supabase.co',
    chave: 'sb_publishable_MaVzuXbd7ae-w1wXOhCSKw_P5ZrkiR8',
  },
  local: {
    // Padrão: Supabase CLI local (porta 54321). Para um stack self-hosted
    // (Docker com outra porta/chave), crie js/supabase-config.local.js com
    //   window.SB_LOCAL = { porta: 8000, chave: '<anon key>' };
    // Ele é carregado só em localhost/rede interna e fica FORA do git
    // (ver .gitignore). Em produção nada disso é usado.
    porta: (window.SB_LOCAL && window.SB_LOCAL.porta) || 54321,
    chave: (window.SB_LOCAL && window.SB_LOCAL.chave) || 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH',
  },
};

// Endereço de rede interna: a própria máquina ou IP privado (celular na
// mesma rede Wi-Fi acessando o computador de desenvolvimento).
function ehEnderecoInterno(host) {
  return host === 'localhost'
    || host === '127.0.0.1'
    || /^10\./.test(host)
    || /^192\.168\./.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

const SUPABASE_AMBIENTE = ehEnderecoInterno(location.hostname) ? 'local' : 'online';

const SUPABASE_URL = SUPABASE_AMBIENTE === 'local'
  ? `http://${location.hostname}:${SUPABASE_AMBIENTES.local.porta}`
  : SUPABASE_AMBIENTES.online.url;

const SUPABASE_ANON_KEY = SUPABASE_AMBIENTE === 'local'
  ? SUPABASE_AMBIENTES.local.chave
  : SUPABASE_AMBIENTES.online.chave;

// No ambiente local, uma faixa fixa no topo evita confundir a cópia de
// desenvolvimento com o sistema que a equipe está usando.
if (SUPABASE_AMBIENTE === 'local') {
  document.title = '[LOCAL] ' + document.title;
  document.addEventListener('DOMContentLoaded', () => {
    const faixa = document.createElement('div');
    faixa.textContent = 'AMBIENTE LOCAL — dados de teste, nada aqui vai para o sistema online';
    faixa.setAttribute('style', 'position:fixed;top:0;left:0;right:0;z-index:99999;'
      + 'background:#f59e0b;color:#1f2937;font:600 12px/1.8 system-ui,sans-serif;'
      + 'text-align:center;pointer-events:none;');
    document.body.appendChild(faixa);
  });
}
