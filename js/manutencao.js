/* =========================================================================
 * manutencao.js — Faixa de aviso de manutenção (ex.: janela de migração).
 *
 * DESLIGADA por padrão. Para LIGAR na janela: troque ATIVO para true
 * (e, se quiser, o texto), suba a versão (APP_VERSION em js/app.js e CACHE
 * em sw.js) e publique. Para desligar depois, volte ATIVO para false e
 * publique de novo.
 * ========================================================================= */
(function () {
  var ATIVO = false; // <-- LIGAR/DESLIGAR aqui
  var TEXTO = 'Sistema em manutenção programada. Suas vistorias ficam salvas no aparelho e sincronizam depois. Evite iniciar novas até o aviso de retorno.';

  if (!ATIVO) return;
  document.addEventListener('DOMContentLoaded', function () {
    if (document.getElementById('faixa-manutencao')) return;
    var f = document.createElement('div');
    f.id = 'faixa-manutencao';
    f.textContent = '🛠 ' + TEXTO;
    f.setAttribute('style',
      'position:fixed;left:0;right:0;bottom:0;z-index:99998;'
      + 'background:#b91c1c;color:#fff;font:600 13px/1.5 system-ui,sans-serif;'
      + 'text-align:center;padding:10px 14px;box-shadow:0 -2px 8px rgba(0,0,0,.25);');
    document.body.appendChild(f);
  });
})();
