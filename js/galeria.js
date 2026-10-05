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

  // Marca d'água (SVG tileável) sobreposta às fotos — igual à galeria interna.
  function marcaDagua(txt) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180">`
      + `<text x="0" y="100" transform="rotate(-30 160 90)" font-family="Arial, sans-serif" font-size="18" `
      + `fill="rgba(255,255,255,0.5)" font-weight="bold">${esc(txt)}</text></svg>`;
    return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
  }

  // Lightbox simples (toque para ampliar) — com a marca d'água por cima.
  function abrirFoto(url, marca) {
    const back = document.createElement('div');
    back.className = 'lightbox-back';
    back.innerHTML = '<div class="lightbox-inner"><span style="position:relative;display:inline-block">'
      + '<img src="' + url + '" alt="">' + (marca ? '<span class="galeria-marca" style="position:absolute;inset:0;background-image:url(\'' + marca + '\')"></span>' : '')
      + '</span><button type="button" class="lightbox-fechar" aria-label="Fechar">✕</button></div>';
    back.onclick = (e) => { if (e.target === back || e.target.classList.contains('lightbox-fechar')) back.remove(); };
    document.body.appendChild(back);
  }

  function render(g) {
    $('gal-login').classList.add('gal-hidden');
    $('gal-conteudo').classList.remove('gal-hidden');
    $('gal-titulo').textContent = g.titulo || 'Galeria da vistoria';
    const fotos = Array.isArray(g.fotos) ? g.fotos : [];
    $('gal-contagem').textContent = fotos.length + ' foto(s)';
    const marca = marcaDagua(((g.titulo || '') + ' · VS INSPECTA').trim().replace(/^· /, ''));
    $('gal-grid').innerHTML = fotos.map((f, i) => `
      <figure class="galeria-item">
        <div class="galeria-foto" data-i="${i}" style="cursor:zoom-in"><img src="${esc(f.url)}" alt=""><span class="galeria-marca" style="background-image:url('${marca}')"></span></div>
        ${f.legenda ? `<figcaption>${esc(f.legenda)}</figcaption>` : ''}
      </figure>`).join('') || '<p class="muted">Sem fotos nesta galeria.</p>';
    $('gal-grid').querySelectorAll('[data-i]').forEach((el) => {
      el.onclick = () => { const f = fotos[Number(el.dataset.i)]; if (f) abrirFoto(f.url, marca); };
    });

    // Vídeos (com marca d'água sobreposta no player) e áudios.
    const videos = Array.isArray(g.videos) ? g.videos : [];
    $('gal-videos').innerHTML = videos.length
      ? '<h2 class="section-title">Vídeos</h2>' + videos.map((v) => `
        <figure class="galeria-item" style="margin-bottom:14px">
          <div style="position:relative;border-radius:10px;overflow:hidden;background:#000">
            <video src="${esc(v.url)}" controls playsinline preload="metadata" style="width:100%;display:block"></video>
            <span class="galeria-marca" style="background-image:url('${marca}');pointer-events:none"></span>
          </div>
          ${v.legenda ? `<figcaption>${esc(v.legenda)}</figcaption>` : ''}
        </figure>`).join('')
      : '';
    const audios = Array.isArray(g.audios) ? g.audios : [];
    $('gal-audios').innerHTML = audios.length
      ? '<h2 class="section-title">Áudios</h2>' + audios.map((a) => `
        <figure class="galeria-item" style="margin-bottom:10px">
          <audio src="${esc(a.url)}" controls preload="none" style="width:100%"></audio>
          ${a.legenda ? `<figcaption>${esc(a.legenda)}</figcaption>` : ''}
        </figure>`).join('')
      : '';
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
