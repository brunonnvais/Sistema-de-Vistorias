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
    const cols = opts.cols || [];
    const rows = opts.rows || [];
    const estado = { filtros: {}, ord: null }; // filtros[key]={modo, texto, sel:Set}; ord={key,dir}
    let popAberto = null;

    const filtrar = () => {
      let out = rows.slice();
      cols.forEach((col) => {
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
        const col = cols.find((c) => c.key === estado.ord.key);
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
      const dados = filtrar();
      const thead = cols.map((col) => {
        const f = estado.filtros[col.key];
        const ativo = f && ((f.modo === 'texto' && f.texto) || (f.modo === 'selecao' && f.sel && f.sel.size));
        const seta = estado.ord && estado.ord.key === col.key ? (estado.ord.dir === 'desc' ? ' ▼' : ' ▲') : '';
        return `<th class="gf-th${col.align === 'center' ? ' gf-center' : ''}">
          <button type="button" class="gf-lbl" data-ord="${esc(col.key)}">${esc(col.label)}<span class="gf-seta">${seta}</span></button>
          <button type="button" class="gf-funil${ativo ? ' gf-ativo' : ''}" data-funil="${esc(col.key)}" aria-label="Filtrar ${esc(col.label)}">▼</button>
        </th>`;
      }).join('');
      const corpo = dados.length ? dados.map((row, i) => {
        const tds = cols.map((col) => `<td class="gf-td${col.align === 'center' ? ' gf-center' : ''}">${col.render ? col.render(row) : esc(valor(col, row))}</td>`).join('');
        return `<tr class="gf-tr ${opts.rowClass ? esc(opts.rowClass(row)) : ''}" data-i="${i}">${tds}</tr>`;
      }).join('') : `<tr><td class="gf-vazio" colspan="${cols.length}">${esc(opts.vazio || 'Nada encontrado com esses filtros.')}</td></tr>`;

      container.innerHTML = `<div class="gf-wrap"><table class="gf-table">
        <thead><tr>${thead}</tr></thead>
        <tbody>${corpo}</tbody></table></div>
        <div class="gf-rodape muted">${dados.length} de ${rows.length} registro(s)</div>`;

      // ordenar pelo cabeçalho
      container.querySelectorAll('[data-ord]').forEach((b) => (b.onclick = () => {
        const k = b.dataset.ord;
        if (!estado.ord || estado.ord.key !== k) estado.ord = { key: k, dir: 'asc' };
        else if (estado.ord.dir === 'asc') estado.ord = { key: k, dir: 'desc' };
        else estado.ord = null;
        fecharPop(); render();
      }));
      // funil → popover
      container.querySelectorAll('[data-funil]').forEach((b) => (b.onclick = (e) => {
        e.stopPropagation();
        const k = b.dataset.funil;
        if (popAberto && popAberto.dataset.k === k) { fecharPop(); return; }
        abrirPop(b, cols.find((c) => c.key === k));
      }));
      // clique na linha
      if (opts.onRow) container.querySelectorAll('.gf-tr').forEach((tr) => (tr.onclick = () => opts.onRow(dados[Number(tr.dataset.i)])));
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
        inp.oninput = () => { f.texto = inp.value; render(); reposiciona(anchor); };
        pop.querySelector('.gf-pop-limpar').onclick = () => { f.texto = ''; fecharPop(); render(); };
      } else {
        pop.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.onchange = () => { if (cb.checked) f.sel.add(cb.value); else f.sel.delete(cb.value); render(); reposiciona(anchor); }));
        pop.querySelector('.gf-pop-todos').onclick = () => { pop.querySelectorAll('input').forEach((cb) => { cb.checked = true; f.sel.add(cb.value); }); render(); reposiciona(anchor); };
        pop.querySelector('.gf-pop-limpar').onclick = () => { f.sel.clear(); fecharPop(); render(); };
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
