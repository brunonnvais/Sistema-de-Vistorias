/* =========================================================================
 * pdf.js — Geração do laudo em PDF (client-side, jsPDF) reproduzindo o modelo
 * oficial VS / Centro Logístico VSA Anhanguera:
 *   1. Capa
 *   2. Nota de Confidencialidade
 *   3. Dados do empreendimento (sobre a VS, localização, planta, mapa,
 *      tipo do imóvel, data da vistoria, vistoriador)
 *   4. Introdução
 *   5. Definições (nível de inspeção e grau de risco)
 *   6. Definições — Metodologia de criticidade (matriz de risco)
 *   7. Definições — Níveis de probabilidade e severidade
 *   8. Sistemas construtivos inspecionados
 *   9+ Relatório fotográfico por sistema · Considerações finais · Assinaturas
 * Todas as páginas (exceto a capa) trazem cabeçalho, logo e rodapé padrão.
 * ========================================================================= */

const PDFLaudo = (() => {
  const A4 = { w: 210, h: 297 };
  const M = 16; // margem mm
  const LARG = A4.w - M * 2; // largura útil
  const TOPO = 30; // início do conteúdo (abaixo do cabeçalho)
  const BASE = 281; // limite inferior do conteúdo (acima do rodapé)

  const COR = {
    azul: [15, 40, 80],
    azulLogo: [26, 74, 138],
    azulClaro: [37, 99, 235],
    cianoLogo: [86, 179, 200],
    ciano: [27, 140, 187],       // VS INSPECTA — azul-ciano
    cinza: [100, 110, 120],
    cinzaMed: [150, 158, 166],
    cinzaClaro: [235, 238, 242],
    painel: [242, 244, 247],
    preto: [20, 25, 30],
    verde: [22, 163, 74],
    amarelo: [240, 180, 0],
    vermelho: [214, 40, 40],
    laranja: [230, 126, 34],
    branco: [255, 255, 255],
  };

  function corRisco(g) {
    return g === 'Critico' ? COR.vermelho : g === 'Medio' ? COR.amarelo : COR.verde;
  }
  const labelRisco = (g) =>
    g === 'Critico' ? 'Crítico' : g === 'Medio' ? 'Médio' : 'Mínimo';
  const labelResp = (r) =>
    r === 'Locatario' ? 'Locatário'
      : r === 'Ambos' ? 'Ambos'
      : r === 'VS' ? 'VS'
      : r === 'Swift' ? 'Locatário'
      : (r || '—');

  /* ---------------------- recursos (logo, planta, mapa) ------------- */
  let IMG = { logo: null, planta: null, mapa: null, simbolo: null };

  function carregarImagem(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          c.getContext('2d').drawImage(img, 0, 0);
          resolve({ data: c.toDataURL('image/png'), w: img.naturalWidth, h: img.naturalHeight });
        } catch (e) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  async function carregarAssets(v, empresaLogo) {
    const [logo, planta, mapa, simbolo] = await Promise.all([
      carregarImagem('img/logo-vs.jpg'),
      carregarImagem('img/planta.png'),
      carregarImagem('img/mapa.png'),
      carregarImagem('img/vs-inspecta-simbolo.png'),
    ]);
    IMG = { logo, planta, mapa, simbolo, empresaCustom: false };
    // Empresa com logo própria (ex.: VRI): usa a logo dela no lugar das da VS.
    if (empresaLogo) {
      const el = await carregarImagem(empresaLogo);
      if (el) { IMG.logo = el; IMG.empresaCustom = true; }
    }
    // Se a vistoria tem um local com planta/mapa próprios, usa essas imagens.
    try {
      const local = v && v.localId && typeof DB !== 'undefined' ? await DB.obterLocal(v.localId) : null;
      if (local) {
        if (local.planta) IMG.planta = (await carregarImagem(local.planta)) || IMG.planta;
        if (local.mapa) IMG.mapa = (await carregarImagem(local.mapa)) || IMG.mapa;
      }
    } catch (e) {
      /* mantém as imagens embutidas */
    }
  }

  function logoRatio() {
    return IMG.logo && IMG.logo.h ? IMG.logo.w / IMG.logo.h : 2.5;
  }
  // Desenha a marca centralizada em cx (topo em topY, largura maxW). Fallback: monograma.
  function desenharMarca(doc, cx, topY, maxW) {
    if (IMG.logo && IMG.logo.data) {
      const w = maxW;
      const h = w / logoRatio();
      try {
        doc.addImage(IMG.logo.data, 'PNG', cx - w / 2, topY, w, h, undefined, 'FAST');
        return h;
      } catch (e) {
        /* fallback abaixo */
      }
    }
    const size = Math.min(maxW * 0.48, 30);
    desenharLogo(doc, cx - size / 2, topY, size, { bg: COR.azul, fg: COR.branco });
    return size;
  }

  // Marca VS INSPECTA (símbolo + wordmark) centralizada em cx; retorna o y final.
  function desenharMarcaInspecta(doc, cx, topY, sym) {
    let yy = topY;
    if (IMG.simbolo && IMG.simbolo.data) {
      try {
        doc.addImage(IMG.simbolo.data, 'PNG', cx - sym / 2, yy, sym, sym, undefined, 'FAST');
      } catch (e) {}
    } else {
      doc.setFillColor(...COR.azul);
      doc.roundedRect(cx - sym / 2, yy, sym, sym, sym * 0.22, sym * 0.22, 'F');
    }
    yy += sym + 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    const vs = 'VS ';
    const ins = 'INSPECTA';
    const wVs = doc.getTextWidth(vs);
    const wIns = doc.getTextWidth(ins);
    const x0 = cx - (wVs + wIns) / 2;
    doc.setTextColor(...COR.azul);
    doc.text(vs, x0, yy, { baseline: 'alphabetic' });
    doc.setTextColor(...COR.ciano);
    doc.text(ins, x0 + wVs, yy);
    yy += 5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...COR.cinza);
    textoCS(doc, 'SISTEMA DE VISTORIAS PREDIAIS', cx, yy, 0.6);
    return yy;
  }

  // Texto centralizado com espaçamento entre letras (charSpace), centrado de
  // verdade — jsPDF não considera o charSpace no align:'center'.
  function textoCS(doc, txt, cx, y, cs) {
    const w = doc.getTextWidth(txt) + cs * Math.max(txt.length - 1, 0);
    doc.text(txt, cx - w / 2, y, { charSpace: cs, baseline: 'alphabetic' });
  }

  async function gerar(v, helpers) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const nums = helpers.numerarItens(v);
    const st = helpers.estatisticas(v);
    await carregarAssets(v, helpers.empresaLogo);
    const empNome = helpers.empresaNome || '';

    let y = TOPO;
    const paginaItem = {}; // itemId -> página do PDF onde o item aparece

    /* --------------------------- helpers de layout ------------------ */
    function fmt(iso) {
      if (!iso) return '—';
      const d = new Date(iso + 'T00:00:00');
      return isNaN(d) ? iso : d.toLocaleDateString('pt-BR');
    }
    function cabecalho() {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...COR.azul);
      doc.text('RELATÓRIO DE', M, 13);
      doc.text('INSPEÇÃO', M, 18.5);
      const lw = 24;
      desenharMarca(doc, A4.w - M - lw / 2, 8, lw);
    }
    function novaPagina() {
      doc.addPage();
      y = TOPO;
      cabecalho();
    }
    function garantir(altura) {
      if (y + altura > BASE) novaPagina();
    }
    function tituloCentral(txt, sub) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(22);
      doc.setTextColor(...COR.azul);
      doc.text(txt, A4.w / 2, y, { align: 'center' });
      y += 8;
      if (sub) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.setTextColor(...COR.cinza);
        doc.text(sub, A4.w / 2, y, { align: 'center' });
        y += 8;
      }
      y += 4;
    }
    function paragrafo(txt, size = 10.5, lh = 5.6, cor = COR.preto) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(size);
      doc.setTextColor(...cor);
      const linhas = doc.splitTextToSize(txt, LARG);
      linhas.forEach((ln) => {
        garantir(lh);
        doc.text(ln, M, y);
        y += lh;
      });
      y += 3;
    }
    // Texto com trechos em negrito: segments = [{t, b}]
    function paragrafoRich(segments, size = 10.5, lh = 5.6) {
      doc.setFontSize(size);
      const espaco = () => doc.getTextWidth(' ');
      let linha = [];
      let largura = 0;
      const flush = () => {
        garantir(lh);
        let x = M;
        linha.forEach((tk) => {
          doc.setFont('helvetica', tk.b ? 'bold' : 'normal');
          doc.setTextColor(...COR.preto);
          doc.text(tk.w, x, y);
          x += doc.getTextWidth(tk.w) + espaco();
        });
        y += lh;
        linha = [];
        largura = 0;
      };
      segments.forEach((seg) => {
        const bold = !!seg.b;
        seg.t.split(/\s+/).filter(Boolean).forEach((w) => {
          doc.setFont('helvetica', bold ? 'bold' : 'normal');
          const wpx = doc.getTextWidth(w);
          const add = (linha.length ? espaco() : 0) + wpx;
          if (largura + add > LARG && linha.length) flush();
          linha.push({ w, b: bold });
          largura += add;
        });
      });
      if (linha.length) flush();
      y += 3;
    }
    // Rótulo em negrito seguido de texto normal, com quebra de linha.
    function paragrafoRotulo(rotulo, texto, size = 10.5, lh = 5.6) {
      paragrafoRich([{ t: rotulo + ':', b: true }, { t: ' ' + texto }], size, lh);
    }

    /* ====================== 1 · CAPA ====================== */
    // fundo branco + faixas discretas
    doc.setFillColor(...COR.branco);
    doc.rect(0, 0, A4.w, A4.h, 'F');
    doc.setFillColor(...COR.azul);
    doc.rect(0, 0, A4.w, 6, 'F');
    doc.rect(0, A4.h - 6, A4.w, 6, 'F');

    // marca no topo: logo da empresa (se houver) ou VS INSPECTA
    if (IMG.empresaCustom && IMG.logo) {
      desenharMarca(doc, A4.w / 2, 34, Math.min(90, 60 * logoRatio()));
    } else {
      desenharMarcaInspecta(doc, A4.w / 2, 48, 28);
    }

    const tipoInfo =
      (typeof TIPOS_VISTORIA !== 'undefined'
        ? TIPOS_VISTORIA.find((t) => t.v === v.tipoVistoria)
        : null) || null;
    const tipoLabelCurto = tipoInfo
      ? tipoInfo.label.replace(/^Vistoria\s+/i, '').toUpperCase()
      : 'ANUAL';

    doc.setTextColor(...COR.preto);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(46);
    doc.text('RELATÓRIO', A4.w / 2, 138, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(34);
    doc.text('VISTORIA', A4.w / 2, 158, { align: 'center' });
    doc.setFontSize(20);
    doc.setTextColor(...COR.azulClaro);
    doc.text(tipoLabelCurto, A4.w / 2, 172, { align: 'center' });
    const movLabelCapa = v.movimento === 'entrada' ? 'ENTRADA' : v.movimento === 'saida' ? 'SAÍDA' : '';
    if (movLabelCapa) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...COR.cinza);
      textoCS(doc, 'VISTORIA DE ' + movLabelCapa, A4.w / 2, 182, 0.8);
    }

    // cliente / empreendimento (para saber de quem é o laudo)
    (function clienteCapa() {
      const cli = (v.cliente || '').trim();
      const emp = (v.empreendimento || '').trim();
      if (!cli && !emp) return;
      let cy = 196;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...COR.cinzaMed);
      textoCS(doc, 'CLIENTE', A4.w / 2, cy, 1.2);
      cy += 8;
      doc.setFontSize(18);
      doc.setTextColor(...COR.azul);
      doc.text(cli || emp, A4.w / 2, cy, { align: 'center', maxWidth: LARG });
      if (cli && emp) {
        cy += 7;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.setTextColor(...COR.cinza);
        doc.text(emp, A4.w / 2, cy, { align: 'center', maxWidth: LARG });
      }
    })();

    // co-branding no rodapé da capa: empresa própria (VRI) ou padrão VS
    (function coBrandingCapa() {
      const cbY = 246;
      if (IMG.empresaCustom) {
        // empresa própria: só o nome dela (sem VS)
        if (empNome) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10);
          doc.setTextColor(...COR.cinza);
          doc.text(empNome, A4.w / 2, cbY + 14, { align: 'center', maxWidth: LARG });
        }
        return;
      }
      const lw = 46;
      desenharMarca(doc, A4.w / 2, cbY, lw);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...COR.cinza);
      doc.text('VS Empreendimentos · Grupo Serbom',
        A4.w / 2, cbY + lw / logoRatio() + 6, { align: 'center' });
    })();

    /* ================ 2 · NOTA DE CONFIDENCIALIDADE ============= */
    novaPagina();
    y = 66;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(30);
    doc.setTextColor(...COR.preto);
    doc.text('NOTA DE', M, y);
    y += 12;
    doc.text('CONFIDENCIALIDADE', M, y);
    y += 20;
    MODELO_LAUDO.confidencialidade.forEach((p) => {
      paragrafo(p, 12, 6.5);
      y += 3;
    });

    /* ================= 3 · DADOS DO EMPREENDIMENTO ============== */
    novaPagina();
    (function paginaDados() {
      // ---- coluna esquerda: painel cinza ----
      const px = M;
      const pw = 82;
      const painelY = TOPO;
      const painelH = 232;
      doc.setFillColor(...COR.painel);
      doc.roundedRect(px, painelY, pw, painelH, 2, 2, 'F');

      let ly = painelY + 10;
      const innerX = px + 6;
      const innerW = pw - 12;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...COR.preto);
      doc.splitTextToSize(MODELO_LAUDO.sobreVS, innerW).forEach((ln) => {
        doc.text(ln, innerX, ly);
        ly += 5;
      });
      ly += 4;
      doc.setFont('helvetica', 'bold');
      doc.text('•', innerX, ly);
      doc.setFont('helvetica', 'normal');
      doc.splitTextToSize(MODELO_LAUDO.sobreVSbullet, innerW - 4).forEach((ln, i) => {
        doc.text(ln, innerX + 4, ly + i * 5);
        ly += i === 0 ? 0 : 0;
      });
      ly += doc.splitTextToSize(MODELO_LAUDO.sobreVSbullet, innerW - 4).length * 5 + 8;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...COR.laranja);
      doc.text('CANAIS DE COMUNICAÇÃO', innerX, ly);
      ly += 7;
      doc.setFontSize(9.5);
      doc.setTextColor(...COR.preto);
      MODELO_LAUDO.canais.forEach((c) => {
        doc.setFont('helvetica', 'bold');
        doc.text('•', innerX, ly);
        doc.setFont('helvetica', 'normal');
        doc.splitTextToSize(c, innerW - 4).forEach((ln, i) => {
          doc.text(ln, innerX + 4, ly + i * 5);
        });
        ly += doc.splitTextToSize(c, innerW - 4).length * 5 + 3;
      });

      // ---- coluna direita ----
      const rx = px + pw + 8;
      const rw = A4.w - M - rx;
      let ry = TOPO;

      // planta
      if (IMG.planta && IMG.planta.data) {
        const ph = Math.min((rw * IMG.planta.h) / IMG.planta.w, 62);
        const pwi = (ph * IMG.planta.w) / IMG.planta.h;
        try {
          doc.addImage(IMG.planta.data, 'PNG', rx + (rw - pwi) / 2, ry, pwi, ph, undefined, 'FAST');
        } catch (e) {}
        ry += ph + 6;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...COR.azul);
      doc.text('LOCALIZAÇÃO', rx, ry);
      ry += 6;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...COR.preto);
      doc.splitTextToSize(v.localizacao || PADRAO_VS.localizacao || '—', rw).forEach((ln) => {
        doc.text(ln, rx, ry);
        ry += 5;
      });
      ry += 3;

      // mapa
      if (IMG.mapa && IMG.mapa.data) {
        const mh = Math.min((rw * IMG.mapa.h) / IMG.mapa.w, 52);
        const mwi = (mh * IMG.mapa.w) / IMG.mapa.h;
        try {
          doc.addImage(IMG.mapa.data, 'PNG', rx + (rw - mwi) / 2, ry, mwi, mh, undefined, 'FAST');
        } catch (e) {}
        ry += mh + 8;
      }

      // campos preenchidos
      const campo = (rot, val) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(...COR.azul);
        doc.text(rot, rx, ry);
        ry += 5.5;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(...COR.preto);
        doc.splitTextToSize(val || '—', rw).forEach((ln) => {
          doc.text(ln, rx, ry);
          ry += 5;
        });
        ry += 4;
      };
      campo('TIPO DO IMÓVEL', v.tipoImovel || PADRAO_VS.tipoImovel);
      if (v.movimento === 'entrada' || v.movimento === 'saida')
        campo('MOVIMENTO', v.movimento === 'entrada' ? 'Entrada' : 'Saída');
      const dataVist =
        v.periodoInicio || v.periodoFim
          ? `${fmt(v.periodoInicio)}${v.periodoFim ? ' a ' + fmt(v.periodoFim) : ''}`
          : v.mesAnoRef || '—';
      campo('DATA DA VISTORIA', dataVist);
      campo('VISTORIADOR', v.vistoriador);
    })();

    /* ===================== 4 · INTRODUÇÃO ====================== */
    novaPagina();
    tituloCentral('INTRODUÇÃO', 'Informações gerais sobre o conteúdo do relatório.');
    MODELO_LAUDO.introducao.forEach((p) => {
      if (p && p.rich) paragrafoRich(p.rich, 10.5, 5.8);
      else paragrafo(p, 10.5, 5.8);
    });

    /* ================ 5 · DEFINIÇÕES (grau de risco) =========== */
    novaPagina();
    tituloCentral('DEFINIÇÕES', 'Definições gerais utilizadas no relatório.');
    paragrafoRotulo('NÍVEL DE INSPEÇÃO', MODELO_LAUDO.nivelInspecao, 10, 5.4);
    paragrafoRotulo('GRAU DE RISCO', MODELO_LAUDO.grauRiscoIntro, 10, 5.4);
    y += 2;
    MODELO_LAUDO.grausRisco.forEach((g) => {
      garantir(20);
      const c = corRisco(g.grau);
      doc.setFillColor(...c);
      doc.circle(M + 2, y - 1.4, 1.8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...c);
      doc.text(g.titulo, M + 6, y);
      y += 5.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...COR.preto);
      doc.splitTextToSize(g.texto, LARG - 6).forEach((ln) => {
        garantir(5);
        doc.text(ln, M + 6, y);
        y += 5;
      });
      y += 4;
    });

    /* ============ 6 · DEFINIÇÕES (matriz de criticidade) ======= */
    novaPagina();
    tituloCentral('DEFINIÇÕES', 'Metodologia de criticidade aplicada.');
    MODELO_LAUDO.matrizIntro.forEach((p) => paragrafo(p, 10, 5.4));
    y += 2;
    garantir(96);
    desenharMatrizModelo(doc, M, y, LARG);
    y += 96;

    /* ========== 7 · DEFINIÇÕES (níveis prob. e severidade) ===== */
    novaPagina();
    tituloCentral('DEFINIÇÕES', 'Definições gerais utilizadas no relatório.');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...COR.azul);
    garantir(8);
    doc.text('NÍVEIS DE PROBABILIDADE', M, y);
    y += 5;
    paragrafo(
      'Para a avaliação da probabilidade é necessário levar em consideração as chances de ocorrência do evento.',
      9.5, 5
    );
    tabelaNiveis(doc, MODELO_LAUDO.niveisProbabilidade, COR.azul);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...COR.azul);
    garantir(8);
    doc.text('NÍVEIS DE SEVERIDADE', M, y);
    y += 5;
    paragrafo(
      'Para a avaliação da severidade é necessário levar em consideração o potencial de perdas humanas, ' +
        'patrimônio e danos ao meio ambiente.',
      9.5, 5
    );
    tabelaNiveis(doc, MODELO_LAUDO.niveisSeveridade, COR.laranja);

    /* ============ 8 · SISTEMAS CONSTRUTIVOS INSPECIONADOS ====== */
    novaPagina();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(...COR.azul);
    doc.text('SISTEMAS CONSTRUTIVOS', M, y);
    y += 9;
    doc.text('INSPECIONADOS', M, y);
    y += 8;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(...COR.cinza);
    doc.text('Sistemas que serão abordados neste relatório.', M, y);
    y += 12;
    (function sistemas() {
      const col2X = M + LARG / 2 + 4;
      const colW = LARG / 2 - 6;
      const blocos = MODELO_LAUDO.sistemasInspecionados;
      let colY = [y, y];
      blocos.forEach((b, i) => {
        const col = i % 2;
        const x = col === 0 ? M : col2X;
        let by = colY[col];
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...COR.azul);
        doc.splitTextToSize(b.titulo, colW).forEach((ln) => {
          doc.text(ln, x, by);
          by += 6;
        });
        by += 2;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(...COR.preto);
        b.itens.forEach((it) => {
          doc.setTextColor(...COR.azulClaro);
          doc.text('•', x, by);
          doc.setTextColor(...COR.preto);
          doc.text(it, x + 4, by);
          by += 6;
        });
        by += 8;
        colY[col] = by;
      });
    })();

    /* ================= 9+ · RELATÓRIO FOTOGRÁFICO ============== */
    const imgs = await preCarregar(v);
    const ordem = (typeof ORDEM_SISTEMAS !== 'undefined' ? ORDEM_SISTEMAS : Object.keys(SISTEMAS));
    for (const s of ordem) {
      const itens = v.itens.filter((i) => i.sistema === s);
      if (!itens.length) continue;
      // página divisória do sistema
      dividerFotografico(SISTEMAS[s].label);
      novaPagina();
      for (const it of itens) {
        desenharCardItem(doc, it, nums[it.id], imgs[it.id], {
          garantir,
          novaPagina,
          getY: () => y,
          setY: (nv) => (y = nv),
        });
      }
    }

    /* =============== RESUMO DE NÃO CONFORMIDADES =============== */
    const naoConf = [];
    for (const s of ordem) {
      v.itens.filter((i) => i.sistema === s && i.situacao !== 'Conforme').forEach((i) => naoConf.push(i));
    }
    if (naoConf.length) {
      novaPagina();
      tituloCentral('RESUMO DE NÃO CONFORMIDADES', 'Item e a página onde aparece no relatório.');
      naoConf.forEach((it) => {
        garantir(7);
        const num = nums[it.id] || '';
        const areaSub = it.area && it.subarea ? it.area + ' — ' + it.subarea : it.area || it.subarea || '';
        const pg = paginaItem[it.id] ? 'PG-' + paginaItem[it.id] : '';
        const c = corRisco(it.grauRisco);
        const tag = labelRisco(it.grauRisco).toUpperCase();
        // número (esquerda)
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...COR.azul);
        doc.text(num, M, y);
        const numW = doc.getTextWidth(num) + 3;
        // bloco direito: RISCO · PG-X
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        const dir = pg ? tag + ' · ' + pg : tag;
        const dirW = doc.getTextWidth(dir);
        doc.setTextColor(...c);
        doc.text(dir, A4.w - M, y, { align: 'right' });
        // área — subárea (centro, truncado p/ caber)
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(...COR.preto);
        const maxW = LARG - numW - dirW - 6;
        const txt = doc.splitTextToSize(areaSub || '—', Math.max(maxW, 20))[0] || '';
        doc.text(txt, M + numW, y);
        y += 4.6;
        doc.setDrawColor(...COR.cinzaClaro);
        doc.setLineWidth(0.2);
        doc.line(M, y, A4.w - M, y);
        y += 3.2;
      });
    }

    /* ================== CONSIDERAÇÕES FINAIS =================== */
    novaPagina();
    tituloCentral('CONSIDERAÇÕES FINAIS', '');
    const texto = (v.consideracoesFinais && v.consideracoesFinais.trim()) || 'Não informado.';
    texto.split('\n').forEach((linha) => {
      if (!linha.trim()) {
        y += 3;
        return;
      }
      paragrafo(linha, 10, 5.4);
      y -= 3;
    });

    /* ======================= ASSINATURAS ====================== */
    novaPagina();
    tituloCentral('ASSINATURAS', '');
    paragrafo(TEXTOS_LAUDO.cienciaAssinatura, 9.5, 5);
    y += 4;
    const blocosAss = [
      ['Responsável (Locatária)', v.assinaturas && v.assinaturas.responsavel],
      ['Representante do Locador (VS Empreendimentos)', v.assinaturas && v.assinaturas.locador],
      ['Vistoriador (VS Empreendimentos)', v.assinaturas && v.assinaturas.vistoriador],
    ];
    blocosAss.forEach(([papel, ass]) => {
      garantir(60);
      desenharAssinatura(doc, papel, ass, M, y);
      y += 62;
    });

    /* ------------------------- rodapés ------------------------ */
    const total = doc.getNumberOfPages();
    for (let i = 2; i <= total; i++) {
      doc.setPage(i);
      doc.setDrawColor(...COR.cinzaClaro);
      doc.setLineWidth(0.3);
      doc.line(M, 286, A4.w - M, 286);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...COR.cinza);
      doc.text(MODELO_LAUDO.rodape, A4.w / 2, 290, { align: 'center', maxWidth: LARG });
      doc.setTextColor(...COR.cinzaMed);
      doc.text(`Página ${i} de ${total}`, A4.w - M, 293, { align: 'right' });
    }

    const nome = (v.empreendimento || 'laudo').replace(/[^\w]+/g, '_').toLowerCase();
    doc.save(`laudo_${nome}_${(v.mesAnoRef || '').replace('/', '-')}.pdf`);

    /* ------------- divisória de seção fotográfica ------------- */
    function dividerFotografico(sistemaLabel) {
      novaPagina();
      y = 120;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(30);
      doc.setTextColor(...COR.preto);
      doc.text('RELATÓRIO', A4.w / 2, y, { align: 'center' });
      y += 13;
      doc.text('FOTOGRÁFICO', A4.w / 2, y, { align: 'center' });
      y += 22;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(22);
      doc.setTextColor(...COR.azul);
      doc.text('VISTORIA', A4.w / 2, y, { align: 'center' });
      y += 12;
      doc.text((sistemaLabel || '').toUpperCase(), A4.w / 2, y, { align: 'center' });
    }

    /* --------------------- tabela de níveis ------------------- */
    function tabelaNiveis(doc, linhas, corHeader) {
      const idxW = 12;
      const nomeW = 34;
      const descX = M + idxW + nomeW;
      const descW = LARG - idxW - nomeW;
      // cabeçalho
      garantir(8);
      doc.setFillColor(...corHeader);
      doc.rect(M, y, LARG, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...COR.branco);
      doc.text('NÍVEL', M + idxW / 2 + nomeW / 2, y + 4.7, { align: 'center' });
      doc.text('DESCRIÇÃO', descX + descW / 2, y + 4.7, { align: 'center' });
      y += 7;
      doc.setDrawColor(...COR.cinzaMed);
      doc.setLineWidth(0.2);
      linhas.forEach((r) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        const dl = doc.splitTextToSize(r.desc, descW - 4);
        const rowH = Math.max(dl.length * 4.6 + 3, 10);
        garantir(rowH);
        const y0 = y;
        // bordas
        doc.rect(M, y0, idxW, rowH);
        doc.rect(M + idxW, y0, nomeW, rowH);
        doc.rect(descX, y0, descW, rowH);
        // conteúdo
        doc.setTextColor(...COR.preto);
        doc.text(`(${r.n})`, M + idxW / 2, y0 + rowH / 2 + 1, { align: 'center' });
        doc.splitTextToSize(r.nome, nomeW - 3).forEach((ln, i) => {
          doc.text(ln, M + idxW + 2, y0 + 5 + i * 4.4);
        });
        dl.forEach((ln, i) => doc.text(ln, descX + 2, y0 + 5 + i * 4.6));
        y += rowH;
      });
      y += 4;
    }

    /* -------------------- matriz de risco (modelo) ------------ */
    function desenharMatrizModelo(doc, x, y0, w) {
      const sevLabW = 30;
      const probCols = 5;
      const cellW = (w - sevLabW) / probCols;
      const headH = 7;
      const subH = 9;
      const cellH = 14;
      let yy = y0;

      // título PROBABILIDADE DE RISCO
      doc.setFillColor(...COR.preto);
      doc.rect(x + sevLabW, yy, cellW * probCols, headH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...COR.branco);
      doc.text('PROBABILIDADE DE RISCO', x + sevLabW + (cellW * probCols) / 2, yy + 4.7, { align: 'center' });
      // canto
      doc.setFillColor(...COR.preto);
      doc.rect(x, yy, sevLabW, headH + subH, 'F');
      yy += headH;

      // subcabeçalho prob (1..5)
      const probs = typeof PROBABILIDADE !== 'undefined' ? PROBABILIDADE : [];
      for (let p = 1; p <= probCols; p++) {
        const cx = x + sevLabW + (p - 1) * cellW;
        doc.setFillColor(...COR.branco);
        doc.setDrawColor(...COR.cinzaMed);
        doc.rect(cx, yy, cellW, subH, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...COR.preto);
        doc.text(`(${p})`, cx + cellW / 2, yy + 3.5, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6);
        const nome = (probs.find((q) => q.v === p) || {}).label || '';
        doc.text(doc.splitTextToSize(nome, cellW - 1), cx + cellW / 2, yy + 6.5, { align: 'center' });
      }
      yy += subH;

      // rótulo vertical SEVERIDADE
      const sevs = typeof SEVERIDADE !== 'undefined' ? SEVERIDADE : [];
      const gridH = cellH * sevs.length;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...COR.preto);
      doc.text('SEVERIDADE', x + 3.5, yy + gridH / 2, { align: 'center', angle: 90 });

      // linhas de severidade
      sevs.forEach((sv, r) => {
        const ry = yy + r * cellH;
        // rótulo severidade
        doc.setFillColor(...COR.cinzaClaro);
        doc.setDrawColor(...COR.cinzaMed);
        doc.rect(x + 6, ry, sevLabW - 6, cellH, 'FD');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(...COR.preto);
        doc.text(`(${sv.v}) ${sv.label}`, x + 7, ry + cellH / 2 + 1, { maxWidth: sevLabW - 8 });
        for (let p = 1; p <= probCols; p++) {
          const g = calcularGrauRisco(p, sv.v);
          const cx = x + sevLabW + (p - 1) * cellW;
          doc.setFillColor(...corRisco(g));
          doc.rect(cx, ry, cellW, cellH, 'F');
          doc.setDrawColor(...COR.branco);
          doc.setLineWidth(0.4);
          doc.rect(cx, ry, cellW, cellH, 'S');
          doc.setTextColor(...COR.branco);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7);
          doc.text('Risco', cx + cellW / 2, ry + cellH / 2 - 0.5, { align: 'center' });
          doc.text(labelRisco(g), cx + cellW / 2, ry + cellH / 2 + 3.5, { align: 'center' });
        }
      });
    }

    /* -------------------- card de item (foto) ---------------- */
    // Desenha o bloco de informações do item e, abaixo, TODAS as fotos em grade
    // (com quebra de página automática entre as linhas de fotos).
    function desenharCardItem(doc, it, numero, grupos, ctx) {
      grupos = (grupos || []).filter((g) => g && g.fotos && g.fotos.length);

      // ---------- bloco de informações ----------
      doc.setFontSize(8.5);
      const descLines = doc.splitTextToSize(it.descricao || '—', LARG - 6);
      const nDesc = Math.min(descLines.length, 8);
      const infoH = 20 + nDesc * 4;
      ctx.garantir(infoH + 6);
      let yc = ctx.getY();
      paginaItem[it.id] = doc.getNumberOfPages(); // página onde este item aparece

      doc.setDrawColor(...COR.cinzaClaro);
      doc.setLineWidth(0.3);
      doc.roundedRect(M, yc, LARG, infoH, 1.5, 1.5, 'S');

      doc.setTextColor(...COR.preto);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      const areaSub = it.area && it.subarea ? it.area + ' — ' + it.subarea : it.area || it.subarea || '';
      doc.text(`Item ${numero} · ${areaSub}`, M + 3, yc + 7);

      const c = corRisco(it.grauRisco);
      const tag = labelRisco(it.grauRisco).toUpperCase();
      doc.setFontSize(7.5);
      const tagW = doc.getTextWidth(tag) + 6;
      doc.setFillColor(...c);
      doc.roundedRect(A4.w - M - tagW - 3, yc + 3, tagW, 5, 1, 1, 'F');
      doc.setTextColor(...COR.branco);
      doc.text(tag, A4.w - M - tagW - 3 + tagW / 2, yc + 6.5, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      const sitCor = it.situacao === 'Conforme' ? COR.verde : COR.vermelho;
      doc.setTextColor(...sitCor);
      doc.text(it.situacao === 'Conforme' ? 'CONFORME' : 'NÃO CONFORME', M + 3, yc + 12.5);

      doc.setTextColor(...COR.preto);
      doc.setFontSize(8.5);
      descLines.slice(0, nDesc).forEach((ln, i) => doc.text(ln, M + 3, yc + 17.5 + i * 4));

      ctx.setY(yc + infoH + 3);

      // ---------- fotos agrupadas ----------
      if (!grupos.length) {
        doc.setFontSize(8);
        doc.setTextColor(...COR.cinza);
        ctx.garantir(6);
        doc.text('Sem foto anexada.', M + 3, ctx.getY() + 2);
        ctx.setY(ctx.getY() + 5);
        return;
      }
      const abr = { Critico: 'CRÍTICO', Medio: 'MÉDIO', Minimo: 'MÍNIMO' };
      const gap = 4;
      const umGrupo = grupos.length === 1;

      grupos.forEach((g, gi) => {
        const fotos = g.fotos;
        const cols = fotos.length === 1 ? 1 : fotos.length === 2 ? 2 : 3;
        const cellW = cols === 1 ? 96 : (LARG - (cols - 1) * gap) / cols;
        const cellH = cellW * 0.72;
        const startX = cols === 1 ? M + (LARG - cellW) / 2 : M;
        const linhas = Math.ceil(fotos.length / cols);

        for (let r = 0; r < linhas; r++) {
          ctx.garantir(cellH + gap + 2);
          const ry = ctx.getY();
          for (let cslot = 0; cslot < cols; cslot++) {
            const idx = r * cols + cslot;
            if (idx >= fotos.length) break;
            const fx = startX + cslot * (cellW + gap);
            const foto = fotos[idx];
            const coord = grupos.length > 1 ? gi + 1 + '.' + (idx + 1) : String(idx + 1);
            try {
              doc.addImage(foto.data, foto.fmt, fx, ry, cellW, cellH, undefined, 'FAST');
            } catch (e) {
              doc.setFillColor(...COR.cinzaClaro);
              doc.rect(fx, ry, cellW, cellH, 'F');
            }
            doc.setDrawColor(...COR.cinzaClaro);
            doc.setLineWidth(0.2);
            doc.rect(fx, ry, cellW, cellH, 'S');

            // coordenada (canto superior esquerdo)
            const cw = 4 + coord.length * 2.6;
            doc.setFillColor(...COR.azul);
            doc.roundedRect(fx + 1.5, ry + 1.5, cw, 4.5, 1, 1, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7);
            doc.setTextColor(...COR.branco);
            doc.text(coord, fx + 1.5 + cw / 2, ry + 4.7, { align: 'center' });

            // marcador de criticidade: bolinha colorida (verde/amarelo/vermelho)
            if (g.risco) {
              const cc = corRisco(g.risco);
              const cx = fx + cellW - 4.2;
              const cy = ry + 4.2;
              doc.setFillColor(...COR.branco);
              doc.circle(cx, cy, 3, 'F'); // anel branco p/ contraste
              doc.setDrawColor(...COR.branco);
              doc.setLineWidth(0.4);
              doc.setFillColor(...cc);
              doc.circle(cx, cy, 2.4, 'FD'); // bolinha na cor do risco
            }
          }
          ctx.setY(ry + cellH + gap);
        }

        // ---------- legenda embaixo do grupo ----------
        const desc = (g.descricao || '').trim();
        if (desc || g.risco || g.responsabilidade) {
          const rotulo =
            (umGrupo ? 'Descrição' : 'Grupo ' + (gi + 1)) +
            (g.risco ? ' · ' + abr[g.risco] : '') +
            (g.responsabilidade ? ' · Resp.: ' + labelResp(g.responsabilidade) : '');
          ctx.garantir(6);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.5);
          doc.setTextColor(...(g.risco ? corRisco(g.risco) : COR.azul));
          doc.text(rotulo, M + 3, ctx.getY() + 3.5);
          ctx.setY(ctx.getY() + 5.5);
          if (desc) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            doc.setTextColor(...COR.preto);
            doc.splitTextToSize(desc, LARG - 6).forEach((ln) => {
              ctx.garantir(4.6);
              doc.text(ln, M + 3, ctx.getY() + 3);
              ctx.setY(ctx.getY() + 4.4);
            });
          }
          ctx.setY(ctx.getY() + 3);
        } else {
          ctx.setY(ctx.getY() + 2);
        }
      });
      ctx.setY(ctx.getY() + 2);
    }

    /* --------------------- assinatura no PDF ----------------- */
    function desenharAssinatura(doc, papel, ass, x, yy) {
      ass = ass || {};
      doc.setDrawColor(...COR.cinza);
      doc.setLineWidth(0.4);
      if (ass.imagemAssinatura) {
        try {
          doc.addImage(ass.imagemAssinatura, 'PNG', x + 2, yy, 80, 28);
        } catch (e) {}
      }
      doc.line(x, yy + 32, x + 120, yy + 32);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...COR.preto);
      doc.text(ass.nome || '_______________________________', x, yy + 38);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...COR.cinza);
      const linhas = [papel];
      if (ass.cargo) linhas.push(`Cargo/função: ${ass.cargo}`);
      if (ass.documento) linhas.push(`Documento: ${ass.documento}`);
      if (ass.dataHora) {
        const d = new Date(ass.dataHora);
        linhas.push(`Data/hora: ${isNaN(d) ? ass.dataHora : d.toLocaleString('pt-BR')}`);
      }
      if (ass.geolocalizacao)
        linhas.push(`Geo: ${ass.geolocalizacao.lat.toFixed(5)}, ${ass.geolocalizacao.lng.toFixed(5)}`);
      linhas.forEach((l, i) => doc.text(l, x, yy + 43 + i * 4));
    }
  }

  /* ------------------------- logo VS (vetorial fallback) ---------- */
  function desenharLogo(doc, x, y, size, opts = {}) {
    const bg = opts.bg || COR.azul;
    const fg = opts.fg || COR.azulClaro;
    const r = opts.radius != null ? opts.radius : size * 0.16;
    doc.setFillColor(...bg);
    doc.roundedRect(x, y, size, size, r, r, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(100);
    const w0 = doc.getTextWidth('VS') || 1;
    doc.setFontSize((100 * size * 0.62) / w0);
    doc.setTextColor(...fg);
    doc.text('VS', x + size / 2, y + size / 2, { align: 'center', baseline: 'middle' });
  }

  /* --------------------- utilitários de imagem -------------------- */
  function hex(h) {
    const n = h.replace('#', '');
    return [
      parseInt(n.slice(0, 2), 16),
      parseInt(n.slice(2, 4), 16),
      parseInt(n.slice(4, 6), 16),
    ];
  }

  function rasterizar(dataURL) {
    return new Promise((resolve) => {
      if (dataURL.startsWith('data:image/jpeg') || dataURL.startsWith('data:image/png')) {
        const fmt = dataURL.startsWith('data:image/png') ? 'PNG' : 'JPEG';
        return resolve({ data: dataURL, fmt });
      }
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = img.naturalWidth || 640;
        cv.height = img.naturalHeight || 480;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        resolve({ data: cv.toDataURL('image/jpeg', 0.8), fmt: 'JPEG' });
      };
      img.onerror = () => resolve(null);
      img.src = dataURL;
    });
  }

  // Foto pode ser string (antigo) ou { url, descricao, risco }.
  const _url = (f) => (typeof f === 'string' ? f : (f && f.url) || '');
  const _risco = (f) => (typeof f === 'string' ? null : (f && f.risco) || null);
  const _desc = (f) => (typeof f === 'string' ? '' : (f && f.descricao) || '');

  // Grupos de fotos do item (novo formato item.gruposFoto) com compatibilidade
  // para o formato antigo (item.fotos lista plana → 1 grupo por foto).
  function _grupos(item) {
    if (item && Array.isArray(item.gruposFoto)) {
      return item.gruposFoto.map((g) => ({
        fotos: (g.fotos || []).map(_url),
        descricao: g.descricao || '',
        risco: g.risco || null,
        responsabilidade: g.responsabilidade || null,
      }));
    }
    return (item && item.fotos ? item.fotos : []).map((f) => ({
      fotos: [_url(f)],
      descricao: _desc(f),
      risco: _risco(f),
      responsabilidade: (item && item.responsabilidade) || null,
    }));
  }

  async function preCarregar(v) {
    const mapa = {};
    for (const it of v.itens) {
      mapa[it.id] = [];
      for (const g of _grupos(it)) {
        const imgs = [];
        for (const u of g.fotos) {
          const r = await rasterizar(u);
          if (r) imgs.push(r);
        }
        if (imgs.length) mapa[it.id].push({ fotos: imgs, descricao: g.descricao, risco: g.risco, responsabilidade: g.responsabilidade });
      }
    }
    return mapa;
  }

  /* ===================== RELATÓRIO DE CORRETIVAS ==================== */
  // v é uma vistoria de corretiva (ehCorretiva): cada item tem gruposAntes,
  // corretivaStatus, fotosDepois e notaDepois. Gera um laudo antes × depois.
  async function gerarCorretiva(v, helpers) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    await carregarAssets(v, helpers && helpers.empresaLogo);
    const empNome = (helpers && helpers.empresaNome) || '';
    let y = TOPO;
    const CORR = (helpers && helpers.CORR_LABEL) || { corrigido: 'Corrigido', parcial: 'Parcial', nao: 'Não corrigido' };
    const corStatus = (s) =>
      s === 'corrigido' ? COR.verde : s === 'parcial' ? COR.amarelo : s === 'nao' ? COR.vermelho : COR.cinzaMed;
    const fmt = (iso) => {
      if (!iso) return '—';
      const d = new Date(iso + 'T00:00:00');
      return isNaN(d) ? iso : d.toLocaleDateString('pt-BR');
    };
    function cabecalho() {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...COR.azul);
      doc.text('RELATÓRIO DE', M, 13);
      doc.text('CORRETIVAS', M, 18.5);
      const lw = 24;
      desenharMarca(doc, A4.w - M - lw / 2, 8, lw);
    }
    function novaPagina() { doc.addPage(); y = TOPO; cabecalho(); }
    function garantir(h) { if (y + h > BASE) novaPagina(); }
    async function rast(list) {
      const out = [];
      for (const u of list || []) { const r = await rasterizar(_url(u)); if (r) out.push(r); }
      return out;
    }
    function drawFotoCol(x, yy, w, h, imgs) {
      if (!imgs.length) {
        doc.setFillColor(...COR.cinzaClaro);
        doc.rect(x, yy, w, h, 'F');
        doc.setTextColor(...COR.cinzaMed);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text('sem foto', x + w / 2, yy + h / 2, { align: 'center' });
        return;
      }
      const n = Math.min(imgs.length, 2);
      const gap = 2;
      const iw = (w - (n - 1) * gap) / n;
      for (let i = 0; i < n; i++) {
        const fx = x + i * (iw + gap);
        try { doc.addImage(imgs[i].data, imgs[i].fmt, fx, yy, iw, h, undefined, 'FAST'); }
        catch (e) { doc.setFillColor(...COR.cinzaClaro); doc.rect(fx, yy, iw, h, 'F'); }
        doc.setDrawColor(...COR.cinzaClaro);
        doc.setLineWidth(0.2);
        doc.rect(fx, yy, iw, h, 'S');
      }
    }
    const statusItem = (grupos) => {
      const sts = grupos.map((g) => g.status);
      if (!sts.length || sts.some((s) => !s)) return null;
      if (sts.every((s) => s === 'corrigido')) return 'corrigido';
      if (sts.every((s) => s === 'nao')) return 'nao';
      return 'parcial';
    };
    function desenharItem(it, numero, grupos) {
      const areaSub = it.area && it.subarea ? it.area + ' — ' + it.subarea : it.area || it.subarea || '';
      garantir(14);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...COR.azul);
      const titulo = `${numero}. ${(SISTEMAS[it.sistema] && SISTEMAS[it.sistema].label) || ''} · ${areaSub}`;
      doc.text(doc.splitTextToSize(titulo, LARG - 40)[0] || titulo, M, y + 4);
      const derivado = statusItem(grupos);
      const lab = derivado ? CORR[derivado] : 'Pendente';
      doc.setFontSize(8);
      const w = doc.getTextWidth(lab) + 6;
      doc.setFillColor(...corStatus(derivado));
      doc.roundedRect(A4.w - M - w, y, w, 5.5, 1, 1, 'F');
      doc.setTextColor(...COR.branco);
      doc.setFont('helvetica', 'bold');
      doc.text(lab, A4.w - M - w / 2, y + 3.8, { align: 'center' });
      y += 10;
      const colW = (LARG - 6) / 2;
      const colH = colW * 0.6;
      grupos.forEach((g) => {
        garantir(colH + 18);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(...COR.cinza);
        doc.text('ANTES', M, y + 3);
        doc.text('DEPOIS', M + colW + 6, y + 3);
        doc.setTextColor(...corStatus(g.status));
        doc.text(g.status ? CORR[g.status] : '—', A4.w - M, y + 3, { align: 'right' });
        y += 5;
        drawFotoCol(M, y, colW, colH, g.antes);
        drawFotoCol(M + colW + 6, y, colW, colH, g.depois);
        y += colH + 2;
        const la = doc.splitTextToSize(g.descricao || '—', colW);
        const ld = doc.splitTextToSize((g.nota || '').trim() || '—', colW);
        const nL = Math.max(la.length, ld.length);
        garantir(nL * 3.8 + 5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...COR.preto);
        for (let i = 0; i < nL; i++) {
          if (la[i]) doc.text(la[i], M, y + 3 + i * 3.8);
          if (ld[i]) doc.text(ld[i], M + colW + 6, y + 3 + i * 3.8);
        }
        y += nL * 3.8 + 5;
      });
      doc.setDrawColor(...COR.cinzaClaro);
      doc.setLineWidth(0.3);
      doc.line(M, y, A4.w - M, y);
      y += 5;
    }

    /* capa */
    doc.setFillColor(...COR.branco);
    doc.rect(0, 0, A4.w, A4.h, 'F');
    doc.setFillColor(...COR.azul);
    doc.rect(0, 0, A4.w, 6, 'F');
    doc.rect(0, A4.h - 6, A4.w, 6, 'F');
    if (IMG.empresaCustom && IMG.logo) {
      desenharMarca(doc, A4.w / 2, 34, Math.min(90, 60 * logoRatio()));
    } else {
      desenharMarcaInspecta(doc, A4.w / 2, 48, 28);
    }
    doc.setTextColor(...COR.preto);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(38);
    doc.text('RELATÓRIO DE', A4.w / 2, 136, { align: 'center' });
    doc.text('CORRETIVAS', A4.w / 2, 154, { align: 'center' });
    (function () {
      const cli = (v.cliente || '').trim();
      const emp = (v.empreendimento || '').trim();
      let cy = 184;
      if (cli || emp) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...COR.cinzaMed);
        textoCS(doc, 'CLIENTE', A4.w / 2, cy, 1.2);
        cy += 8;
        doc.setFontSize(18);
        doc.setTextColor(...COR.azul);
        doc.text(cli || emp, A4.w / 2, cy, { align: 'center', maxWidth: LARG });
        if (cli && emp) {
          cy += 7;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(11);
          doc.setTextColor(...COR.cinza);
          doc.text(emp, A4.w / 2, cy, { align: 'center', maxWidth: LARG });
        }
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(...COR.cinza);
      doc.text('Revistoria · ' + fmt(v.periodoInicio || ''), A4.w / 2, cy + 10, { align: 'center' });
    })();
    (function () {
      const cbY = 246;
      if (IMG.empresaCustom) {
        if (empNome) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10);
          doc.setTextColor(...COR.cinza);
          doc.text(empNome, A4.w / 2, cbY + 14, { align: 'center', maxWidth: LARG });
        }
        return;
      }
      const lw = 46;
      desenharMarca(doc, A4.w / 2, cbY, lw);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...COR.cinza);
      doc.text('VS Empreendimentos · Grupo Serbom',
        A4.w / 2, cbY + lw / logoRatio() + 6, { align: 'center' });
    })();

    /* resumo */
    novaPagina();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(...COR.azul);
    doc.text('RESUMO DA CORRETIVA', A4.w / 2, y, { align: 'center' });
    y += 14;
    const cont = { corrigido: 0, parcial: 0, nao: 0, pend: 0 };
    (v.itens || []).forEach((i) => (cont[statusItem((i.gruposAntes || []).map((g) => ({ status: g.statusDepois }))) || 'pend']++));
    [['Corrigidos', cont.corrigido, COR.verde], ['Parciais', cont.parcial, COR.amarelo],
     ['Não corrigidos', cont.nao, COR.vermelho], ['Pendentes', cont.pend, COR.cinzaMed]].forEach(([lab, n, c]) => {
      garantir(9);
      doc.setFillColor(...c);
      doc.circle(M + 2, y - 1.4, 1.9, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(...COR.preto);
      doc.text(`${lab}: ${n}`, M + 7, y);
      y += 8;
    });
    y += 4;

    /* itens antes × depois (por foto/grupo) */
    let idx = 0;
    for (const it of v.itens || []) {
      idx++;
      const grupos = [];
      for (const g of it.gruposAntes || []) {
        grupos.push({
          antes: await rast(g.fotos),
          depois: await rast(g.fotosDepois || []),
          status: g.statusDepois,
          descricao: g.descricao,
          nota: g.notaDepois,
        });
      }
      desenharItem(it, idx, grupos);
    }

    /* rodapés */
    const total = doc.getNumberOfPages();
    for (let i = 2; i <= total; i++) {
      doc.setPage(i);
      doc.setDrawColor(...COR.cinzaClaro);
      doc.setLineWidth(0.3);
      doc.line(M, 286, A4.w - M, 286);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...COR.cinza);
      doc.text(MODELO_LAUDO.rodape, A4.w / 2, 290, { align: 'center', maxWidth: LARG });
      doc.setTextColor(...COR.cinzaMed);
      doc.text(`Página ${i} de ${total}`, A4.w - M, 293, { align: 'right' });
    }

    const nome = (v.empreendimento || 'corretiva').replace(/[^\w]+/g, '_').toLowerCase();
    doc.save(`corretiva_${nome}_${(v.mesAnoRef || '').replace('/', '-')}.pdf`);
  }

  /* ===================== TERMO DE VISTORIA (IMÓVEL/VRI) ============= */
  async function gerarImovel(v, helpers) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    await carregarAssets(v, helpers && helpers.empresaLogo);
    const empNome = (helpers && helpers.empresaNome) || 'VRI';
    let y = TOPO;
    const fmt = (iso) => { if (!iso) return '—'; const d = new Date(iso + 'T00:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('pt-BR'); };
    const corEstadoPdf = (e) => e === 'Novo' ? COR.verde : e === 'Bom' ? [34, 160, 107] : e === 'Regular' ? COR.amarelo : e === 'Ruim' ? COR.vermelho : COR.cinzaMed;
    function cabecalho() {
      if (IMG.logo && IMG.logo.data) { const lw = 22; try { desenharMarca(doc, A4.w - M - lw / 2, 6, lw); } catch (e) {} }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...COR.azul);
      doc.text((empNome || '').toUpperCase(), M, 12);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...COR.cinza);
      doc.text('Termo de Vistoria de Imóvel', M, 16.5);
      doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.3); doc.line(M, 22, A4.w - M, 22);
    }
    function novaPagina() { doc.addPage(); y = TOPO; cabecalho(); }
    function garantir(h) { if (y + h > BASE) novaPagina(); }
    async function rast(u) { return await rasterizar(_url(u)); }
    function campoLinha(label, valor) {
      const vlines = doc.splitTextToSize(valor || '—', LARG - 47);
      const h = Math.max(vlines.length * 4.4, 5) + 2;
      garantir(h + 2);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...COR.azul);
      doc.text(label, M, y + 4);
      doc.setFont('helvetica', 'normal'); doc.setTextColor(...COR.preto);
      vlines.forEach((ln, i) => doc.text(ln, M + 47, y + 4 + i * 4.4));
      y += h;
      doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.2); doc.line(M, y, A4.w - M, y); y += 2;
    }
    function titulo(txt, sub) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...COR.azul);
      garantir(12); doc.text(txt, M, y + 4); y += 9;
      if (sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...COR.cinza); doc.text(sub, M, y); y += 6; }
    }

    /* pré-carrega fotos por ambiente */
    const fotosPorAmb = {};
    for (const amb of v.ambientes || []) {
      const arr = [];
      for (const it of amb.itens || []) {
        for (const u of it.fotos || []) { const r = await rast(u); if (r) arr.push({ img: r, cap: it.nome }); }
      }
      fotosPorAmb[amb.id] = arr;
    }

    /* ---- página 1: cabeçalho do imóvel ---- */
    cabecalho();
    const tipoT = (v.tipoTermo === 'saida' || v.tipoTermo === 'final') ? 'SAÍDA' : v.tipoTermo === 'pontual' ? 'PONTUAL' : 'ENTRADA';
    doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...COR.preto);
    doc.text('TERMO DE VISTORIA — ' + tipoT, M, y + 5); y += 14;
    [['Endereço', v.endereco], ['Tipologia', v.tipologia], ['Área construída', v.areaConstruida],
     ['Locadora', v.locadora], ['Locatária', v.locataria], ['Fiadora', v.fiadora],
     ['Tipo do imóvel', v.tipoLocacao], ['Data da vistoria', fmt(v.dataVistoria)],
     ['Início do contrato', fmt(v.contratoInicio)], ['Final do contrato', fmt(v.contratoFim)]]
      .forEach(([l, val]) => campoLinha(l, val));
    // link do Google Maps com o endereço
    if (v.endereco) {
      garantir(7);
      const url = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(v.endereco);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...COR.azulClaro);
      doc.textWithLink('Ver localização no Google Maps', M, y + 4, { url });
      y += 8;
    }
    y += 3;
    titulo('Parâmetros de avaliação', 'Condição / estado do imóvel');
    [['Novo', 'Nunca foi utilizado / imóvel novo'], ['Bom', 'Apresenta pouco desgaste'],
     ['Regular', 'Apresenta sinais de desgastes aparentes'], ['Ruim', 'Apresenta grandes sinais de deterioração']]
      .forEach(([e, d]) => {
        garantir(7);
        doc.setFillColor(...corEstadoPdf(e)); doc.circle(M + 2, y + 2, 1.8, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...COR.preto); doc.text(e, M + 6, y + 3.2);
        doc.setFont('helvetica', 'normal'); doc.setTextColor(...COR.cinza); doc.text('— ' + d, M + 24, y + 3.2);
        y += 6.5;
      });

    /* ---- resumo ---- */
    const r = v.resumo || {};
    novaPagina();
    titulo('Resumo de vistoria');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...COR.azul);
    garantir(6); doc.text('Chaves', M, y + 3); y += 6;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...COR.preto);
    (r.chavesTexto || '').split('\n').map((s) => s.trim()).filter(Boolean).forEach((l) => { garantir(5); doc.text('• ' + l, M + 2, y + 3); y += 5; });
    if (!(r.chavesTexto || '').trim()) { garantir(5); doc.setTextColor(...COR.cinza); doc.text('—', M + 2, y + 3); y += 5; }
    y += 2;
    const concLabels = { concessionaria: 'Concessionária', codigo: 'Código do cliente', relogio: 'Nº do relógio', leitura: 'Leitura atual', situacao: 'Situação', titularidade: 'Titularidade', documento: 'CPF/CNPJ', classificacao: 'Classificação', debitos: 'Débitos' };
    const blocoConc = (tit, obj) => {
      obj = obj || {};
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...COR.azul);
      garantir(6); doc.text(tit, M, y + 3); y += 5.5;
      Object.keys(concLabels).forEach((k) => {
        garantir(4.6);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...COR.cinza); doc.text(concLabels[k], M + 2, y + 3);
        doc.setFont('helvetica', 'normal'); doc.setTextColor(...COR.preto); doc.text(obj[k] || '—', M + 42, y + 3);
        y += 4.4;
      });
      y += 3;
    };
    blocoConc('Padrão de energia', r.energia);
    blocoConc('Padrão de água', r.agua);
    blocoConc('Padrão de gás', r.gas);

    /* ---- ambientes ---- */
    const cItem = 44, cE = 11, cDesc = LARG - cItem - cE * 4;
    (v.ambientes || []).forEach((amb) => {
      novaPagina();
      titulo(amb.nome || 'Ambiente');
      // cabeçalho da tabela
      garantir(8);
      doc.setFillColor(...COR.azul); doc.rect(M, y, LARG, 7, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...COR.branco);
      doc.text('Item', M + 2, y + 4.7);
      ['Novo', 'Bom', 'Reg.', 'Ruim'].forEach((h, i) => doc.text(h, M + cItem + cE * i + cE / 2, y + 4.7, { align: 'center' }));
      doc.text('Descrição', M + cItem + cE * 4 + 2, y + 4.7);
      y += 7;
      (amb.itens || []).forEach((it) => {
        const dl = doc.splitTextToSize(it.descricao || '', cDesc - 3);
        const nl = doc.splitTextToSize(it.nome || '', cItem - 3);
        const rowH = Math.max(dl.length * 4, nl.length * 4, 8) + 1;
        garantir(rowH);
        doc.setDrawColor(...COR.cinzaMed); doc.setLineWidth(0.15);
        doc.rect(M, y, cItem, rowH);
        for (let i = 0; i < 4; i++) doc.rect(M + cItem + cE * i, y, cE, rowH);
        doc.rect(M + cItem + cE * 4, y, cDesc, rowH);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...COR.preto);
        nl.forEach((ln, i) => doc.text(ln, M + 2, y + 4.3 + i * 3.6));
        const est = ['Novo', 'Bom', 'Regular', 'Ruim'].indexOf(it.estado);
        if (est >= 0) { doc.setFont('helvetica', 'bold'); doc.setTextColor(...corEstadoPdf(it.estado)); doc.text('X', M + cItem + cE * est + cE / 2, y + rowH / 2 + 1.5, { align: 'center' }); doc.setTextColor(...COR.preto); }
        doc.setFont('helvetica', 'normal'); dl.forEach((ln, i) => doc.text(ln, M + cItem + cE * 4 + 2, y + 4.3 + i * 4));
        y += rowH;
      });
      y += 4;
      // fotos do ambiente
      const fotos = fotosPorAmb[amb.id] || [];
      if (fotos.length) {
        const cols = 3, gap = 4, cw = (LARG - (cols - 1) * gap) / cols, ch = cw * 0.72;
        const linhas = Math.ceil(fotos.length / cols);
        for (let rr = 0; rr < linhas; rr++) {
          garantir(ch + 8);
          const ry = y;
          for (let c = 0; c < cols; c++) {
            const idx = rr * cols + c; if (idx >= fotos.length) break;
            const fx = M + c * (cw + gap); const f = fotos[idx];
            try { doc.addImage(f.img.data, f.img.fmt, fx, ry, cw, ch, undefined, 'FAST'); } catch (e) { doc.setFillColor(...COR.cinzaClaro); doc.rect(fx, ry, cw, ch, 'F'); }
            doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.2); doc.rect(fx, ry, cw, ch, 'S');
            doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(...COR.cinza);
            doc.text(doc.splitTextToSize(f.cap || '', cw)[0] || '', fx, ry + ch + 3.3);
          }
          y = ry + ch + 6;
        }
      }
    });

    /* ---- assinaturas ---- */
    novaPagina();
    titulo('Assinaturas');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...COR.preto);
    doc.splitTextToSize('As partes declaram estar cientes do conteúdo deste Termo de Vistoria e o assinam para todos os fins de direito.', LARG).forEach((ln) => { garantir(5); doc.text(ln, M, y + 3); y += 5; });
    y += 4;
    const a = v.assinaturas || {};
    const assDraw = (x, yy, papel, ass) => {
      ass = ass || {};
      if (ass.imagemAssinatura) { try { doc.addImage(ass.imagemAssinatura, 'PNG', x + 2, yy, 70, 24); } catch (e) {} }
      doc.setDrawColor(...COR.cinza); doc.setLineWidth(0.4); doc.line(x, yy + 27, x + 82, yy + 27);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...COR.preto);
      doc.text(ass.nome || '__________________________', x, yy + 32);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...COR.cinza);
      doc.text(papel, x, yy + 37);
      if (ass.documento) doc.text('Doc.: ' + ass.documento, x, yy + 41);
    };
    const pares = [['locadora', 'Locadora'], ['locataria', 'Locatária'], ['vistoriador', 'Vistoriador'], ['testemunha1', 'Testemunha 1'], ['testemunha2', 'Testemunha 2']];
    const colW = (LARG - 10) / 2;
    for (let i = 0; i < pares.length; i += 2) {
      garantir(46);
      assDraw(M, y, pares[i][1], a[pares[i][0]]);
      if (pares[i + 1]) assDraw(M + colW + 10, y, pares[i + 1][1], a[pares[i + 1][0]]);
      y += 46;
    }

    /* ---- rodapés ---- */
    const total = doc.getNumberOfPages();
    for (let i = 1; i <= total; i++) {
      doc.setPage(i);
      doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.3); doc.line(M, 286, A4.w - M, 286);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...COR.cinzaMed);
      doc.text(`Página ${i} de ${total}`, A4.w - M, 291, { align: 'right' });
      doc.setTextColor(...COR.cinza);
      doc.text(empNome || '', M, 291);
    }
    const nome = (v.endereco || v.empreendimento || 'termo').replace(/[^\w]+/g, '_').toLowerCase().slice(0, 40);
    doc.save(`termo_vistoria_${nome}.pdf`);
  }

  return { gerar, gerarCorretiva, gerarImovel };
})();
