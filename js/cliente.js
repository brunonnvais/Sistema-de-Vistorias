/* =========================================================================
 * cliente.js — Portal do cliente por CNPJ.
 * O cliente digita SÓ o CNPJ (ou CPF) e o sistema lista as vistorias e as
 * ordens de serviço atreladas àquele documento. A leitura roda pela função
 * portal_por_cnpj(documento) no Supabase (SECURITY DEFINER): só devolve o que
 * bate exatamente com o documento informado — não dá para listar o banco.
 * ========================================================================= */
(function () {
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function fmtDoc(v) {
    const d = (v || '').replace(/\D/g, '').slice(0, 14);
    if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
    return d.replace(/(\d{2})(\d)/, '$1.$2').replace(/(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/(\d{3})(\d)/, '$1/$2').replace(/(\d{4})(\d{1,2})$/, '$1-$2');
  }
  function fmtData(s) {
    if (!s) return '';
    try { const d = new Date(s); if (!isNaN(d)) return d.toLocaleDateString('pt-BR'); } catch (e) {}
    return '';
  }
  const campo = $('cli-doc');
  campo.addEventListener('input', () => { campo.value = fmtDoc(campo.value); });

  function erro(m) { $('cli-erro').textContent = m || ''; }

  function itemVistoria(v) {
    const gal = 'galeria.html#' + encodeURIComponent(v.token);
    const pdf = v.pdf
      ? `<a class="cli-a-pdf" href="${esc(v.pdf)}" target="_blank" rel="noopener">📄 Ver vistoria (PDF)</a>`
      : '<span class="cli-vazio" style="align-self:center">PDF em preparação</span>';
    return `<div class="cli-item">
      <div class="cli-info">
        <div class="cli-nome">${esc(v.titulo || 'Vistoria')}</div>
        <div class="cli-meta">${esc(fmtData(v.data))}</div>
      </div>
      <div class="cli-acoes">
        <a class="cli-a-gal" href="${gal}" target="_blank" rel="noopener">🖼️ Ver galeria</a>
        ${pdf}
      </div>
    </div>`;
  }

  function itemOS(o) {
    const pdf = o.pdf ? `<a class="cli-a-pdf" href="${esc(o.pdf)}" target="_blank" rel="noopener">📄 Baixar PDF</a>` : '';
    const st = o.status ? `<span class="cli-tag">${esc(o.status)}</span>` : '';
    return `<div class="cli-item">
      <div class="cli-info">
        <div class="cli-nome">${esc(o.titulo || 'Ordem de serviço')} ${o.codigo ? '<span class="cli-meta">#' + esc(o.codigo) + '</span>' : ''}</div>
        <div class="cli-meta">${esc(fmtData(o.data))} ${st}</div>
      </div>
      <div class="cli-acoes">${pdf}</div>
    </div>`;
  }

  function render(doc, dados) {
    $('cli-login').classList.add('cli-hidden');
    $('cli-conteudo').classList.remove('cli-hidden');
    $('cli-doc-label').textContent = fmtDoc(doc);
    const vist = Array.isArray(dados.vistorias) ? dados.vistorias : [];
    const os = Array.isArray(dados.os) ? dados.os : [];
    $('cli-vist-n').textContent = vist.length;
    $('cli-os-n').textContent = os.length;
    $('cli-vistorias').innerHTML = vist.length ? vist.map(itemVistoria).join('') : '<p class="cli-vazio">Nenhuma vistoria encontrada para este documento.</p>';
    $('cli-os').innerHTML = os.length ? os.map(itemOS).join('') : '<p class="cli-vazio">Nenhuma ordem de serviço encontrada para este documento.</p>';
  }

  async function consultar() {
    const d = (campo.value || '').replace(/\D/g, '');
    erro('');
    if (d.length < 11) return erro('Informe o CNPJ (ou CPF) completo.');
    const btn = $('cli-entrar');
    btn.disabled = true; btn.textContent = 'Consultando...';
    try {
      const { data, error } = await sb.rpc('portal_por_cnpj', { p_doc: d });
      if (error) throw error;
      const dados = data || { vistorias: [], os: [] };
      if ((!dados.vistorias || !dados.vistorias.length) && (!dados.os || !dados.os.length)) {
        erro('Nada encontrado para este documento. Confira o número e tente de novo.');
      } else {
        render(d, dados);
      }
    } catch (e) {
      erro('Não foi possível consultar agora. Tente novamente em instantes.');
    } finally {
      btn.disabled = false; btn.textContent = 'Consultar';
    }
  }

  $('cli-entrar').onclick = consultar;
  campo.addEventListener('keydown', (e) => { if (e.key === 'Enter') consultar(); });
  $('cli-trocar').onclick = () => {
    $('cli-conteudo').classList.add('cli-hidden');
    $('cli-login').classList.remove('cli-hidden');
    campo.value = ''; erro(''); campo.focus();
  };
})();
