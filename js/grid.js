/* =========================================================================
 * grid.js — Grade com filtro por coluna (padrão da empresa).
 * Cada coluna tem funil → busca (texto) ou seleção com contagem (checkboxes),
 * e o cabeçalho ordena (asc/desc, dinâmico — números/datas/texto). Rolagem
 * horizontal no celular, cabeçalho fixo.
 *
 * Uso:
 *   GridFiltravel.montar(containerEl, {
 *     cols: [{ key, label, get?(row), render?(row), tipo?: 'auto'|'texto'|'selecao'|'data'|'num', align? }],
 *     rows: [...],
 *     onRow?(row),           // clique na linha
 *     rowClass?(row),        // classe extra da linha
 *     vazio?: 'texto quando filtrado some tudo',
 *   });
 * ========================================================================= */
const GridFiltravel = (() => {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const soDigito = (s) => String(s == null ? '' : s);

  function valor(col, row) {
    const v = col.get ? col.get(row) : row[col.key];
    return v == null ? '' : v;
  }
  // Decide se a coluna filtra por SELEÇÃO (poucos valores) ou por BUSCA (texto).
  function modoColuna(col, rows) {
    if (col.tipo === 'selecao') return 'selecao';
    if (col.tipo === 'texto' || col.tipo === 'data' || col.tipo === 'num') return 'texto';
    const distintos = new Set(rows.map((r) => String(valor(col, r))));
    return distintos.size <= 15 ? 'selecao' : 'texto';
  }
  function chaveOrdenacao(col, row) {
    const v = valor(col, row);
    if (col.tipo === 'num') return Number(String(v).replace(/[^\d.-]/g, '')) || 0;
    if (col.tipo === 'data') { const d = new Date(v); return isNaN(d) ? 0 : d.getTime(); }
    const n = Number(v);
    if (v !== '' && !isNaN(n) && /^[\d.,\s-]+$/.test(String(v))) return n; // numérico "puro"
    return String(v).toLowerCase();
  }

  function montar(container, opts) {
    const colsAll = opts.cols || [];
    const rows = opts.rows || [];
    const storeKey = opts.id ? 'vs_grid_' + opts.id : null;   // persiste filtros/colunas
    const pagina = opts.pagina || 0;                           // 0 = sem paginação
    const acoes = opts.acoesLinha || [];                       // botões por linha (ex.: baixar PDF)
    // filtros[key]={modo, texto, sel:Set}; ord={key,dir}; ocultas=Set; ordem=[keys]
    const estado = { filtros: {}, ord: null, ocultas: new Set(), ordem: colsAll.map((c) => c.key), expandido: false };
    let popAberto = null;

    // ---- persistência (por grade, no aparelho) ----
    const carregar = () => {
      if (!storeKey) return;
      try {
        const s = JSON.parse(localStorage.getItem(storeKey) || 'null'); if (!s) return;
        if (s.ord) estado.ord = s.ord;
        if (Array.isArray(s.ocultas)) estado.ocultas = new Set(s.ocultas);
        if (Array.isArray(s.ordem)) {
          const existentes = colsAll.map((c) => c.key);
          estado.ordem = s.ordem.filter((k) => existentes.includes(k)).concat(existentes.filter((k) => !s.ordem.includes(k)));
        }
        if (s.filtros) Object.keys(s.filtros).forEach((k) => { const f = s.filtros[k]; estado.filtros[k] = { modo: f.modo, texto: f.texto || '', sel: new Set(f.sel || []) }; });
        if (typeof s.expandido === 'boolean') estado.expandido = s.expandido;
      } catch (e) {}
    };
    const salvar = () => {
      if (!storeKey) return;
      try {
        const filtros = {};
        Object.keys(estado.filtros).forEach((k) => { const f = estado.filtros[k]; filtros[k] = { modo: f.modo, texto: f.texto || '', sel: f.sel ? [...f.sel] : [] }; });
        localStorage.setItem(storeKey, JSON.stringify({ ord: estado.ord, ocultas: [...estado.ocultas], ordem: estado.ordem, filtros, expandido: estado.expandido }));
      } catch (e) {}
    };
    carregar();

    const colsVis = () => estado.ordem.map((k) => colsAll.find((c) => c.key === k)).filter((c) => c && !estado.ocultas.has(c.key));
    const temFiltro = () => Object.keys(estado.filtros).some((k) => { const f = estado.filtros[k]; return (f.modo === 'texto' && f.texto) || (f.modo === 'selecao' && f.sel && f.sel.size); }) || !!estado.ord;

    const filtrar = () => {
      let out = rows.slice();
      colsAll.forEach((col) => {
        const f = estado.filtros[col.key];
        if (!f) return;
        if (f.modo === 'texto' && f.texto) {
          const q = f.texto.toLowerCase();
          out = out.filter((r) => String(valor(col, r)).toLowerCase().includes(q));
        } else if (f.modo === 'selecao' && f.sel && f.sel.size) {
          out = out.filter((r) => f.sel.has(String(valor(col, r))));
        }
      });
      if (estado.ord) {
        const col = colsAll.find((c) => c.key === estado.ord.key);
        if (col) {
          const dir = estado.ord.dir === 'desc' ? -1 : 1;
          out.sort((a, b) => {
            const ka = chaveOrdenacao(col, a), kb = chaveOrdenacao(col, b);
            if (ka < kb) return -1 * dir; if (ka > kb) return 1 * dir; return 0;
          });
        }
      }
      return out;
    };

    const fecharPop = () => { if (popAberto) { popAberto.remove(); popAberto = null; } };

    const render = () => {
      const cols = colsVis();
      const dados = filtrar();
      const lim = (pagina && !estado.expandido) ? pagina : dados.length;
      const visiveis = dados.slice(0, lim);
      const nCols = cols.length + (acoes.length ? 1 : 0);
      const thAcao = acoes.length ? '<th class="gf-th gf-acoes-th"></th>' : '';
      const thead = thAcao + cols.map((col) => {
        const f = estado.filtros[col.key];
        const ativo = f && ((f.modo === 'texto' && f.texto) || (f.modo === 'selecao' && f.sel && f.sel.size));
        const seta = estado.ord && estado.ord.key === col.key ? (estado.ord.dir === 'desc' ? ' ▼' : ' ▲') : '';
        return `<th class="gf-th${col.align === 'center' ? ' gf-center' : ''}">
          <button type="button" class="gf-lbl" data-ord="${esc(col.key)}">${esc(col.label)}<span class="gf-seta">${seta}</span></button>
          <button type="button" class="gf-funil${ativo ? ' gf-ativo' : ''}" data-funil="${esc(col.key)}" aria-label="Filtrar ${esc(col.label)}">▼</button>
        </th>`;
      }).join('');
      const corpo = visiveis.length ? visiveis.map((row, i) => {
        const tdAcao = acoes.length ? `<td class="gf-td gf-acoes-td">${acoes.map((a, ai) => `<button type="button" class="gf-acao-btn" data-acao="${ai}" title="${esc(a.titulo || '')}">${a.icone || '•'}</button>`).join('')}</td>` : '';
        const tds = cols.map((col) => `<td class="gf-td${col.align === 'center' ? ' gf-center' : ''}">${col.render ? col.render(row) : esc(valor(col, row))}</td>`).join('');
        return `<tr class="gf-tr ${opts.rowClass ? esc(opts.rowClass(row)) : ''}" data-i="${i}">${tdAcao}${tds}</tr>`;
      }).join('') : `<tr><td class="gf-vazio" colspan="${nCols}">${esc(opts.vazio || 'Nada encontrado com esses filtros.')}</td></tr>`;

      const expandir = (pagina && dados.length > pagina)
        ? `<button type="button" class="gf-expandir" data-exp>${estado.expandido ? '▲ Recolher' : '▼ Expandir (ver todas as ' + dados.length + ')'}</button>` : '';

      container.innerHTML = `
        <div class="gf-toolbar">
          <button type="button" class="gf-tb-btn" data-cols>🔧 Editar visualizações</button>
          <button type="button" class="gf-tb-btn${temFiltro() ? ' gf-tb-on' : ''}" data-limpar title="Volta a grade ao começo: filtros, ordenação e colunas">✕ Remover filtros</button>
        </div>
        <div class="gf-wrap"><table class="gf-table">
        <thead><tr>${thead}</tr></thead>
        <tbody>${corpo}</tbody></table></div>
        <div class="gf-rodape muted">${visiveis.length} de ${dados.length} mostrada(s) · ${rows.length} no total ${expandir}</div>`;

      // ordenar pelo cabeçalho
      container.querySelectorAll('[data-ord]').forEach((b) => (b.onclick = () => {
        const k = b.dataset.ord;
        if (!estado.ord || estado.ord.key !== k) estado.ord = { key: k, dir: 'asc' };
        else if (estado.ord.dir === 'asc') estado.ord = { key: k, dir: 'desc' };
        else estado.ord = null;
        salvar(); fecharPop(); render();
      }));
      // funil → popover
      container.querySelectorAll('[data-funil]').forEach((b) => (b.onclick = (e) => {
        e.stopPropagation();
        const k = b.dataset.funil;
        if (popAberto && popAberto.dataset.k === k) { fecharPop(); return; }
        abrirPop(b, colsAll.find((c) => c.key === k));
      }));
      // toolbar
      const bc = container.querySelector('[data-cols]'); if (bc) bc.onclick = (e) => { e.stopPropagation(); if (popAberto && popAberto.dataset.k === '__cols__') { fecharPop(); return; } abrirColunas(bc); };
      const bl = container.querySelector('[data-limpar]'); if (bl) bl.onclick = () => {
        // "Voltar ao começo": zera filtros, ordenação, colunas ocultas/reordenadas e paginação.
        estado.filtros = {}; estado.ord = null; estado.ocultas = new Set(); estado.ordem = colsAll.map((c) => c.key); estado.expandido = false;
        try { if (storeKey) localStorage.removeItem(storeKey); } catch (e) {}
        fecharPop(); render();
      };
      const be = container.querySelector('[data-exp]'); if (be) be.onclick = () => { estado.expandido = !estado.expandido; salvar(); render(); };
      // ações por linha (não abrem a linha)
      container.querySelectorAll('.gf-acao-btn').forEach((b) => (b.onclick = (e) => {
        e.stopPropagation();
        const tr = b.closest('tr'); const row = visiveis[Number(tr.dataset.i)];
        const a = acoes[Number(b.dataset.acao)]; if (a && a.onClick) a.onClick(row);
      }));
      // clique na linha
      if (opts.onRow) container.querySelectorAll('.gf-tr').forEach((tr) => (tr.onclick = () => opts.onRow(visiveis[Number(tr.dataset.i)])));
    };

    // Painel "Editar visualizações": mostra/oculta e reordena colunas (▲▼).
    const abrirColunas = (anchor) => {
      fecharPop();
      const pop = document.createElement('div');
      pop.className = 'gf-pop gf-cols-pop'; pop.dataset.k = '__cols__';
      const linhas = estado.ordem.map((k) => {
        const c = colsAll.find((x) => x.key === k); if (!c) return '';
        const vis = !estado.ocultas.has(k);
        return `<div class="gf-col-row" data-k="${esc(k)}">
          <label class="gf-opt"><input type="checkbox" data-vis ${vis ? 'checked' : ''}><span>${esc(c.label)}</span></label>
          <span class="gf-col-move"><button type="button" data-up title="Subir">▲</button><button type="button" data-down title="Descer">▼</button></span>
        </div>`;
      }).join('');
      pop.innerHTML = `<div class="gf-cols-head">Marque as colunas que quer ver · ▲▼ para reordenar</div>
        <div class="gf-cols-lista">${linhas}</div>
        <div class="gf-pop-acoes"><button type="button" class="gf-cols-todas">Mostrar todas</button><button type="button" class="gf-pop-fechar">Fechar</button></div>`;
      document.body.appendChild(pop);
      const r = anchor.getBoundingClientRect();
      pop.style.top = (window.scrollY + r.bottom + 4) + 'px';
      pop.style.left = Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + window.innerWidth - pop.offsetWidth - 8)) + 'px';
      popAberto = pop;
      const reabrir = () => { salvar(); render(); abrirColunas(container.querySelector('[data-cols]') || anchor); };
      pop.querySelectorAll('[data-vis]').forEach((cb) => (cb.onchange = () => {
        const k = cb.closest('.gf-col-row').dataset.k;
        if (cb.checked) estado.ocultas.delete(k); else estado.ocultas.add(k);
        salvar(); render();
      }));
      pop.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => {
        const k = b.closest('.gf-col-row').dataset.k; const i = estado.ordem.indexOf(k);
        if (i > 0) { estado.ordem.splice(i, 1); estado.ordem.splice(i - 1, 0, k); reabrir(); }
      }));
      pop.querySelectorAll('[data-down]').forEach((b) => (b.onclick = () => {
        const k = b.closest('.gf-col-row').dataset.k; const i = estado.ordem.indexOf(k);
        if (i < estado.ordem.length - 1) { estado.ordem.splice(i, 1); estado.ordem.splice(i + 1, 0, k); reabrir(); }
      }));
      pop.querySelector('.gf-cols-todas').onclick = () => { estado.ocultas.clear(); reabrir(); };
      pop.querySelector('.gf-pop-fechar').onclick = () => fecharPop();
    };

    const abrirPop = (anchor, col) => {
      fecharPop();
      const modo = modoColuna(col, rows);
      const f = estado.filtros[col.key] || (estado.filtros[col.key] = { modo });
      f.modo = modo;
      const pop = document.createElement('div');
      pop.className = 'gf-pop'; pop.dataset.k = col.key;
      if (modo === 'texto') {
        pop.innerHTML = `<div class="gf-pop-busca"><input type="search" class="gf-pop-input" placeholder="Filtrar por ${esc(col.label)}..." value="${esc(f.texto || '')}"></div>
          <div class="gf-pop-acoes"><button type="button" class="gf-pop-limpar">Limpar</button></div>`;
      } else {
        const cont = {};
        rows.forEach((r) => { const v = String(valor(col, r)); cont[v] = (cont[v] || 0) + 1; });
        const vals = Object.keys(cont).sort((a, b) => a.localeCompare(b, 'pt', { numeric: true }));
        f.sel = f.sel || new Set();
        pop.innerHTML = `<div class="gf-pop-lista">
          ${vals.map((v) => `<label class="gf-opt"><input type="checkbox" value="${esc(v)}" ${f.sel.has(v) ? 'checked' : ''}><span>${v === '' ? '(vazio)' : esc(v)} <span class="muted">(${cont[v]})</span></span></label>`).join('')}
          </div><div class="gf-pop-acoes"><button type="button" class="gf-pop-todos">Todos</button><button type="button" class="gf-pop-limpar">Limpar</button></div>`;
      }
      document.body.appendChild(pop);
      const r = anchor.getBoundingClientRect();
      pop.style.top = (window.scrollY + r.bottom + 4) + 'px';
      pop.style.left = Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + window.innerWidth - pop.offsetWidth - 8)) + 'px';
      popAberto = pop;
      if (modo === 'texto') {
        const inp = pop.querySelector('.gf-pop-input');
        inp.focus();
        inp.oninput = () => { f.texto = inp.value; salvar(); render(); reposiciona(anchor); };
        pop.querySelector('.gf-pop-limpar').onclick = () => { f.texto = ''; salvar(); fecharPop(); render(); };
      } else {
        pop.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.onchange = () => { if (cb.checked) f.sel.add(cb.value); else f.sel.delete(cb.value); salvar(); render(); reposiciona(anchor); }));
        pop.querySelector('.gf-pop-todos').onclick = () => { pop.querySelectorAll('input').forEach((cb) => { cb.checked = true; f.sel.add(cb.value); }); salvar(); render(); reposiciona(anchor); };
        pop.querySelector('.gf-pop-limpar').onclick = () => { f.sel.clear(); salvar(); fecharPop(); render(); };
      }
    };
    // Mantém o popover alinhado ao mesmo funil após um re-render.
    const reposiciona = (oldAnchor) => {
      if (!popAberto) return;
      const k = popAberto.dataset.k;
      const nb = container.querySelector(`[data-funil="${CSS.escape(k)}"]`);
      if (nb) { const r = nb.getBoundingClientRect(); popAberto.style.top = (window.scrollY + r.bottom + 4) + 'px'; }
    };

    document.addEventListener('click', (e) => { if (popAberto && !popAberto.contains(e.target)) fecharPop(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharPop(); });

    render();
  }

  return { montar };
})();
