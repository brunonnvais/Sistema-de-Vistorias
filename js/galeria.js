/* =========================================================================
 * galeria.js — Página pública da galeria de fotos da vistoria.
 * Abre por LINK com token (location.hash) + CPF/CNPJ de um signatário.
 * A leitura é feita pela função galeria_abrir(token, documento) no Supabase
 * (SECURITY DEFINER — valida os dois fatores no servidor).
 * ========================================================================= */
(function () {
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const token = decodeURIComponent((location.hash || '').replace(/^#/, '').trim());
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // Máscara leve de CPF/CNPJ no campo.
  function fmtDoc(v) {
    const d = (v || '').replace(/\D/g, '').slice(0, 14);
    if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
    return d.replace(/(\d{2})(\d)/, '$1.$2').replace(/(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/(\d{3})(\d)/, '$1/$2').replace(/(\d{4})(\d{1,2})$/, '$1-$2');
  }
  const doc = $('gal-doc');
  doc.addEventListener('input', () => { doc.value = fmtDoc(doc.value); });

  function erro(m) { $('gal-erro').textContent = m || ''; }

  // Lightbox simples (toque para ampliar).
  function abrirFoto(url) {
    const back = document.createElement('div');
    back.className = 'lightbox-back';
    back.innerHTML = '<div class="lightbox-inner"><img src="' + url + '" alt=""><button type="button" class="lightbox-fechar" aria-label="Fechar">✕</button></div>';
    back.onclick = (e) => { if (e.target === back || e.target.classList.contains('lightbox-fechar')) back.remove(); };
    document.body.appendChild(back);
  }

  function render(g) {
    $('gal-login').classList.add('gal-hidden');
    $('gal-conteudo').classList.remove('gal-hidden');
    $('gal-titulo').textContent = g.titulo || 'Galeria da vistoria';
    const fotos = Array.isArray(g.fotos) ? g.fotos : [];
    $('gal-contagem').textContent = fotos.length + ' foto(s)';
    $('gal-grid').innerHTML = fotos.map((f, i) => `
      <figure class="galeria-item">
        <div class="galeria-foto" data-i="${i}" style="cursor:zoom-in"><img src="${esc(f.url)}" alt=""></div>
        ${f.legenda ? `<figcaption>${esc(f.legenda)}</figcaption>` : ''}
      </figure>`).join('') || '<p class="muted">Sem fotos nesta galeria.</p>';
    $('gal-grid').querySelectorAll('[data-i]').forEach((el) => {
      el.onclick = () => { const f = fotos[Number(el.dataset.i)]; if (f) abrirFoto(f.url); };
    });
  }

  async function entrar() {
    erro('');
    if (!token) return erro('Link inválido (sem código da galeria).');
    const d = (doc.value || '').replace(/\D/g, '');
    if (d.length < 11) return erro('Informe um CPF ou CNPJ válido.');
    const btn = $('gal-entrar');
    btn.disabled = true; btn.textContent = 'Abrindo...';
    try {
      const { data, error } = await sb.rpc('galeria_abrir', { p_token: token, p_doc: d });
      if (error) throw error;
      if (!data) return erro('Documento não confere com os signatários, ou o link expirou.');
      render(data);
    } catch (e) {
      erro('Não foi possível abrir a galeria agora. Tente novamente.');
    } finally {
      btn.disabled = false; btn.textContent = 'Ver fotos';
    }
  }

  $('gal-entrar').onclick = entrar;
  doc.addEventListener('keydown', (e) => { if (e.key === 'Enter') entrar(); });
  if (!token) erro('Link inválido (sem código da galeria).');
})();
