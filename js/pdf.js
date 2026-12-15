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
      if (v.codigo) { doc.setFontSize(8.5); doc.setTextColor(...COR.cinza); doc.text('ID: ' + v.codigo, A4.w / 2, 13, { align: 'center' }); }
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

    // ID de identificação da vistoria (ex.: ID: VSA0001)
    if (v.codigo) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...COR.azul);
      doc.text('ID: ' + v.codigo, A4.w / 2, 190, { align: 'center' });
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
    doc.save(`${v.codigo || 'laudo_' + nome + '_' + (v.mesAnoRef || '').replace('/', '-')}.pdf`);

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
  // Carimbo de rastreabilidade para o laudo (texto puro; a fonte do jsPDF não tem emoji).
  function carimboFotoPDF(f) {
    if (!f || typeof f === 'string') return '';
    const p = [];
    if (f.capturadaEm) { const d = new Date(f.capturadaEm); if (!isNaN(d)) p.push('Reg. ' + d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })); }
    if (f.geo && f.geo.latitude != null && f.geo.longitude != null) p.push('GPS ' + Number(f.geo.latitude).toFixed(5) + ', ' + Number(f.geo.longitude).toFixed(5));
    return p.join('  |  ');
  }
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
    doc.save(`${v.codigo || 'corretiva_' + nome + '_' + (v.mesAnoRef || '').replace('/', '-')}.pdf`);
  }

  /* ===================== TERMO DE VISTORIA (IMÓVEL/VRI) =============
   * Reproduz o modelo aprovado pela VRI (documento do Antonio Augusto).
   * O documento flui continuamente e só quebra página nos 4 pontos em que o
   * modelo quebra:
   *   [1] RESUMO DA VISTORIA...   [2] RELATÓRIO FOTOGRÁFICO
   *   [3] ASSINATURAS IN LOCO     [4] cláusulas + campos de assinatura
   * ================================================================= */
  async function gerarImovel(v, helpers) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    await carregarAssets(v, helpers && helpers.empresaLogo);
    const empNome = (helpers && helpers.empresaNome) || 'VRI';
    const MOD = (typeof MODELO_VRI !== 'undefined') ? MODELO_VRI : null;

    const tipoInfo = (helpers && helpers.infoTipo)
      || (MOD && MOD.tiposTermo[v.tipoTermo])
      || { chave: 'inicial', titulo: 'TERMO DE VISTORIA', subtitulo: '', rotuloResumo: '', objetivo: '' };
    const tipoKey = tipoInfo.chave || 'inicial';
    // Escala em vigor (conservação, risco ou nenhuma) e cláusulas do tipo.
    const escala = (helpers && helpers.escala) || { id: 'conservacao', rotulo: '', titulo: '', valores: [] };
    const clausulas = (helpers && helpers.textoFinal) || [];

    const num = (helpers && helpers.numerarImovel) ? helpers.numerarImovel(v) : { mapa: {}, sistemas: ['GERAL'] };
    const st = (helpers && helpers.estatisticasImovel) ? helpers.estatisticasImovel(v)
      : { total: 0, conforme: 0, naoConforme: 0, porClasse: {}, escala };
    // Unidades avaliadas: cada foto conta como um item (decisão da reunião).
    const unidades = (helpers && helpers.unidadesImovel) ? helpers.unidadesImovel(v) : [];
    const pc = (n) => (st.total ? Math.round((n / st.total) * 100) : 0);
    const corDe = (chave) => {
      const x = escala.valores.find((e) => e.chave === chave);
      return x ? hex(x.cor) : COR.cinzaMed;
    };
    const rotuloDe = (chave) => {
      const x = escala.valores.find((e) => e.chave === chave);
      return x ? x.nome : (chave || '');
    };

    let y = TOPO;
    const paginaItem = {};

    // O modelo escreve as datas com ano de 2 dígitos (04/08/26).
    const fmt = (iso) => {
      if (!iso) return '';
      const d = new Date(iso + 'T00:00:00');
      if (isNaN(d)) return iso;
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      return dd + '/' + mm + '/' + String(d.getFullYear()).slice(-2);
    };
    const val = (x) => { const t = (x == null ? '' : String(x)).trim(); return t || 'N/A'; };
    const periodo = () => {
      const a = fmt(v.dataVistoria);
      if (!a) return '';
      return 'de ' + a + ' a ' + (fmt(v.dataVistoriaFim) || a);
    };
    // "Geral", "Elétrico" — no título do item o modelo usa caixa de título.
    const capital = (t) => String(t || '').toLowerCase().replace(/(^|[\s/])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase());

    /* ------------------------- layout base ------------------------- */
    function cabecalho() {
      // Marca do sistema (VS INSPECTA) à esquerda — símbolo + wordmark.
      let lx = M;
      if (IMG.simbolo && IMG.simbolo.data) { try { doc.addImage(IMG.simbolo.data, 'PNG', M, 5, 7, 7, undefined, 'FAST'); lx = M + 9; } catch (e) {} }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
      doc.setTextColor(...COR.azul); doc.text('VS', lx, 10);
      const wvs = doc.getTextWidth('VS ');
      doc.setTextColor(...COR.ciano); doc.text('INSPECTA', lx + wvs, 10);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...COR.cinzaMed);
      doc.text((v.codigo ? 'ID: ' + v.codigo + ' · ' : '') + 'Laudo ' + (v.codigoImovel || v.endereco || ''), lx, 15);
      // Logo do locador (empresa) à direita, maior.
      if (IMG.logo && IMG.logo.data) { const lw = 24; try { desenharMarca(doc, A4.w - M - lw / 2, 5, lw); } catch (e) {} }
      doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.3); doc.line(M, 20, A4.w - M, 20);
    }
    function novaPagina() { doc.addPage(); y = TOPO; cabecalho(); }
    function garantir(h) { if (y + h > BASE) novaPagina(); }
    async function rast(u) { return await rasterizar(_url(u)); }

    // Título de seção em caixa alta, como no modelo.
    function secao(txt, size) {
      const fs = size || 13;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(fs);
      const linhas = doc.splitTextToSize(txt, LARG);
      garantir(linhas.length * (fs * 0.45) + 6);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(fs); doc.setTextColor(...COR.preto);
      linhas.forEach((ln) => { doc.text(ln, M, y + 4); y += fs * 0.45; });
      y += 4;
    }
    function paragrafo(txt, size, lh, cor) {
      size = size || 10; lh = lh || 5.2;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(size);
      doc.splitTextToSize(txt, LARG).forEach((ln) => {
        garantir(lh);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(size); doc.setTextColor(...(cor || COR.preto));
        doc.text(ln, M, y + 3); y += lh;
      });
      y += 3;
    }
    // Linha "Rótulo: valor" — formato do resumo e da capa no modelo.
    function linhaRotulo(rotulo, valor, size) {
      const fs = size || 10;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(fs);
      const wR = doc.getTextWidth(rotulo + ':') + doc.getTextWidth('  ');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(fs);
      const linhas = doc.splitTextToSize(String(valor == null ? '' : valor), LARG - wR);
      const lh = fs * 0.52;
      garantir(Math.max(linhas.length, 1) * lh + 1);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(fs); doc.setTextColor(...COR.preto);
      doc.text(rotulo + ':', M, y + 3);
      linhas.forEach((ln, i) => {
        if (i > 0) { y += lh; garantir(lh); }
        doc.setFont('helvetica', 'normal'); doc.setFontSize(fs); doc.setTextColor(...COR.preto);
        doc.text(ln, i === 0 ? M + wR : M, y + 3);
      });
      y += lh + 1;
    }

    // Linha separadora do resumo (divide o quadro em 3 blocos).
    function linhaSeparadora() {
      garantir(4);
      y += 1.5;
      doc.setDrawColor(...COR.cinzaMed); doc.setLineWidth(0.3);
      doc.line(M, y, M + LARG, y);
      y += 2.5;
    }

    /* Tabela genérica com quebra de página.
     * cols: [{ w, label, align }] · linhas: [[celula, ...]]
     * célula: string ou { t, cor, bold, fill, span } */
    function tabela(cols, linhas, opts) {
      opts = opts || {};
      const fs = opts.fonte || 8;
      const desenharHead = () => {
        if (opts.semHeader) return;
        garantir(7);
        doc.setFillColor(...(opts.corHeader || COR.azul)); doc.rect(M, y, LARG, 7, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(fs); doc.setTextColor(...COR.branco);
        let x = M;
        cols.forEach((c) => {
          const cx = c.align === 'center' ? x + c.w / 2 : x + 2;
          doc.text(c.label, cx, y + 4.7, { align: c.align === 'center' ? 'center' : 'left' });
          x += c.w;
        });
        y += 7;
      };
      desenharHead();
      linhas.forEach((row) => {
        // Linha de span único (ex.: "Medidor de Energia 1").
        const span = row.length === 1 && typeof row[0] === 'object' && row[0].span;
        const larguras = span ? [LARG] : cols.map((c) => c.w);
        const cells = row.map((cel, i) => {
          const t = typeof cel === 'object' && cel !== null ? cel.t : cel;
          return doc.splitTextToSize(String(t == null ? '' : t), larguras[i] - 3);
        });
        const h = Math.max.apply(null, cells.map((c) => c.length * 3.9)) + 3.2;
        if (y + h > BASE) { novaPagina(); desenharHead(); }
        let x = M;
        doc.setDrawColor(...COR.cinzaMed); doc.setLineWidth(0.15);
        row.forEach((cel, i) => {
          const o = typeof cel === 'object' && cel !== null ? cel : {};
          const w = larguras[i];
          const align = span ? 'left' : (cols[i].align || 'left');
          if (o.fill) { doc.setFillColor(...o.fill); doc.rect(x, y, w, h, 'F'); }
          doc.rect(x, y, w, h);
          doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(fs);
          doc.setTextColor(...(o.cor || COR.preto));
          cells[i].forEach((ln, j) => {
            const cx = align === 'center' ? x + w / 2 : x + 1.5;
            doc.text(ln, cx, y + 4 + j * 3.9, { align: align === 'center' ? 'center' : 'left' });
          });
          x += w;
        });
        y += h;
      });
      y += 4;
    }

    /* pré-carrega imagens */
    const fotosItem = {};
    for (const amb of v.ambientes || []) {
      for (const it of amb.itens || []) {
        const arr = [];
        // Vistoria FINAL comparativa: a foto da inicial entra como "Antes".
        if (it.fotoRef && it.fotoRef.url) {
          const r0 = await rast(it.fotoRef.url);
          if (r0) arr.push({ img: r0, antes: true, origem: it.fotoRef.origem || 'inicial', descricao: it.fotoRef.descricao || '' });
        }
        for (const f of it.fotos || []) {
          const r = await rast(_url(f));
          if (r) arr.push({
            img: r, depois: !!it.fotoRef,
            conformidade: (f && f.conformidade) || it.conformidade,
            responsavel: (f && f.responsavel) || it.responsavel || '',
            classificacao: (f && f.classificacao) || it.classificacao || it.estado || '',
            descricao: (f && f.descricao) || '',
            carimbo: carimboFotoPDF(f),
          });
        }
        fotosItem[it.id] = arr;
      }
    }
    const primeiraFoto = () => {
      for (const amb of v.ambientes || []) for (const it of amb.itens || []) {
        if ((fotosItem[it.id] || []).length) return fotosItem[it.id][0].img;
      }
      return null;
    };
    const capaImg = v.fotoCapa ? await rast(v.fotoCapa) : primeiraFoto();
    const plantaImg = v.plantaBaixa ? await rast(v.plantaBaixa) : null;
    const mapaImg = v.mapaImagem ? await rast(v.mapaImagem) : null;

    // Encaixa uma imagem numa largura máxima, respeitando a proporção.
    function imagemAjustada(img, maxW, maxH) {
      let w = maxW, h = maxH;
      try {
        const pr = doc.getImageProperties(img.data);
        if (pr && pr.width && pr.height) {
          const k = Math.min(maxW / pr.width, maxH / pr.height);
          w = pr.width * k; h = pr.height * k;
        }
      } catch (e) {}
      return { w, h };
    }

    /* ============ CAPA (flui direto para o corpo) ============ */
    cabecalho();
    if (IMG.logo && IMG.logo.data) {
      try {
        const hLogo = desenharMarca(doc, A4.w / 2, y, Math.min(60, 34 * logoRatio()));
        y += (hLogo || 26) + 10;
      } catch (e) { y += 4; }
    }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...COR.preto);
    doc.splitTextToSize(tipoInfo.titulo, LARG).forEach((ln) => { doc.text(ln, A4.w / 2, y + 6, { align: 'center' }); y += 9; });
    y += 2;
    // ID de identificação da vistoria (ex.: ID: VSA0001)
    if (v.codigo) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...COR.azul);
      doc.text('ID: ' + v.codigo, A4.w / 2, y + 4, { align: 'center' }); y += 9;
    }
    if (capaImg) {
      const { w, h } = imagemAjustada(capaImg, LARG, 108); // reunião 29/09: foto da capa maior
      garantir(h + 6);
      try { doc.addImage(capaImg.data, capaImg.fmt, M + (LARG - w) / 2, y, w, h, undefined, 'FAST'); } catch (e) {}
      y += h + 6;
    }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...COR.preto);
    doc.splitTextToSize(tipoInfo.subtitulo, LARG).forEach((ln) => { garantir(7); doc.text(ln, A4.w / 2, y + 4, { align: 'center' }); y += 7; });
    y += 3;
    linhaRotulo('LOCATÁRIO(A)', v.locataria || '');
    linhaRotulo('IMÓVEL', v.codigoImovel || v.endereco || '');
    linhaRotulo('ÁREA LOCADA', v.areaLocada || '');
    linhaRotulo('DATA DA VISTORIA', periodo());
    y += 6;

    /* ============ OBJETIVO (pág. 2 em diante) ============ */
    // Reunião 29/09: a partir do Objetivo, começa na página 2.
    novaPagina();
    secao((MOD && MOD.tituloObjetivo) || 'OBJETIVO DA VISTORIA');
    paragrafo(tipoInfo.objetivo, 10.5, 5.6);
    y += 2;

    /* ============ PARÂMETROS + CONFORMIDADE ============ */
    if (escala.valores.length) {
      secao(escala.titulo || 'PARÂMETROS DE AVALIAÇÃO', 11);
      tabela(
        [{ w: 34, label: '', align: 'center' }, { w: LARG - 34, label: '' }],
        escala.valores.map((g) => [
          { t: g.nome, bold: true, cor: COR.branco, fill: hex(g.cor) },
          g.desc,
        ]), { semHeader: true, fonte: 9 });
    }

    secao((MOD && MOD.tituloConformidade) || 'CONFORMIDADE', 11);
    tabela(
      [{ w: 34, label: '', align: 'center' }, { w: LARG - 34, label: '' }],
      ((MOD && MOD.conformidades) || []).map((c) => [
        { t: c.nome, bold: true, cor: COR.branco, fill: c.nome === 'CONFORME' ? COR.verde : COR.vermelho },
        c.desc,
      ]), { semHeader: true, fonte: 9 });

    // Os exemplos combinados citam NOVA/BOM/RUIM: só fazem sentido na escala
    // de conservação (inicial/final), não na de risco.
    if (escala.id === 'conservacao') ((MOD && MOD.exemplosAvaliacao) || []).forEach((t) => paragrafo(t, 9.5, 5));
    y += 2;

    /* ============ SISTEMAS CONSTRUTIVOS ============ */
    secao((MOD && MOD.tituloSistemas) || 'SISTEMAS CONSTRUTIVOS INSPECIONADOS', 11);
    const sistemasDoc = (MOD && MOD.sistemas) || [];
    const escolhidos = (helpers && helpers.sistemas) || v.sistemas || [];
    // Só entram no relatório os sistemas escolhidos que têm ambiente lançado.
    const usados = (escolhidos.length ? escolhidos.filter((x) => num.sistemas.includes(x)) : num.sistemas);
    if (!usados.length) usados.push(num.sistemas[0] || 'GERAL');
    usados.forEach((nome, i) => {
      const info = sistemasDoc.find((x) => x.nome === nome) || { nome, desc: '' };
      const extra = (i === 0 && MOD && MOD.sistemasAlternativas) ? ' ' + MOD.sistemasAlternativas : '';
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
      const wL = doc.getTextWidth(info.nome + ':') + doc.getTextWidth('  ');
      doc.setFont('helvetica', 'normal');
      const linhas = doc.splitTextToSize(info.desc + extra, LARG - wL);
      garantir(Math.max(linhas.length, 1) * 5.2 + 2);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...COR.preto);
      doc.text(info.nome + ':', M, y + 3);
      linhas.forEach((ln, j) => {
        if (j > 0) { y += 5.2; garantir(5.2); }
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...COR.preto);
        doc.text(ln, j === 0 ? M + wL : M, y + 3);
      });
      y += 7;
    });

    /* ---- NOTA DE CONFIDENCIALIDADE (após os Sistemas Construtivos, pág. 2) ---- */
    // Reunião 29/09: a nota vem logo depois dos sistemas construtivos.
    {
      const notaConfidP2 = (MOD && MOD.confidencialidade) || [];
      if (notaConfidP2.length) {
        y += 2;
        secao((MOD && MOD.tituloConfidencialidade) || 'NOTA DE CONFIDENCIALIDADE', 11);
        notaConfidP2.forEach((t) => paragrafo(t, 9.5, 5));
      }
    }

    // Acesso à galeria de fotos (e vídeos) na web, pelos signatários (pág. 2).
    if (helpers && helpers.galeriaWebUrl) {
      y += 2;
      secao('GALERIA DE FOTOS (ACESSO ONLINE)', 11);
      paragrafo('As fotos (e, quando houver, os vídeos) desta vistoria podem ser consultadas em definição original na internet pelos signatários. Acesse o endereço abaixo e informe o seu CPF/CNPJ (o mesmo usado na assinatura deste termo).', 9.5, 5);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...COR.azulClaro);
      garantir(7);
      doc.textWithLink(helpers.galeriaWebUrl, M, y + 4, { url: helpers.galeriaWebUrl });
      y += 9;
    }

    /* ====== [1] QUEBRA · RESUMO DA VISTORIA / IMÓVEL / CONTRATO ====== */
    novaPagina();
    secao((MOD && MOD.tituloResumo) || 'RESUMO DA VISTORIA, DO IMÓVEL, DA ÁREA LOCADA E DO CONTRATO', 12);
    const a = v.assinaturas || {};
    const testem = (k) => {
      const t = a[k] || {};
      if (!t.nome) return 'Não se aplica';
      return t.nome + (t.documento ? ' (' + t.documento + ')' : '');
    };
    const vistTexto = () => {
      const partes = [];
      if (v.vistoriadorTel) partes.push('tel ' + v.vistoriadorTel);
      if (v.vistoriadorCel) partes.push('cel ' + v.vistoriadorCel);
      if (v.vistoriadorEmail) partes.push(v.vistoriadorEmail);
      return (v.vistoriador || '') + (partes.length ? ' (' + partes.join(' / ') + ')' : '');
    };
    [
      ['Locadora', v.locadora],
      ['Locatária(o)', v.locataria],
      ['Fiador(a)', (v.fiadora || '').trim() || 'Não se aplica'],
      ['Início do Contrato', fmt(v.contratoInicio)],
      ['Final do Contrato', fmt(v.contratoFim)],
      ['Imóvel', v.codigoImovel],
      ['Área Locada', v.areaLocada],
      ['--sep--'],
      ['Endereço do Imóvel', v.endereco],
      ['Tipo de Locação', v.tipoLocacao],
      ['Tipo da Área Locada', v.tipoAreaLocada || v.tipologia],
      ['Construção da Área Locada (m2)', v.areaConstruida],
      ['Terreno da Área Locada (m2)', v.areaTerreno],
      ['--sep--'],
      ['Tipo da Vistoria', tipoInfo.rotuloResumo],
      ['Data da Vistoria', periodo()],
      ['Vistoriador', vistTexto()],
      ['Representante do Locador(a) na vistoria', v.repLocador || 'ausente'],
      ['Representante do Locatário(a) na vistoria', v.repLocatario || 'ausente'],
      ['Observações', v.observacoes],
    ].forEach(([l, valor]) => (l === '--sep--' ? linhaSeparadora() : linhaRotulo(l, valor)));

    // Localização: imagem do mapa (se houver) e link clicável.
    y += 3;
    if (mapaImg) {
      const { w, h } = imagemAjustada(mapaImg, LARG, 90);
      garantir(h + 4);
      try { doc.addImage(mapaImg.data, mapaImg.fmt, M + (LARG - w) / 2, y, w, h, undefined, 'FAST'); } catch (e) {}
      y += h + 4;
    }
    if (v.geoLink || v.endereco) {
      garantir(8);
      const url = (v.geoLink && /^https?:/i.test(v.geoLink.trim()))
        ? v.geoLink.trim()
        : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(v.geoLink || v.endereco);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...COR.azulClaro);
      doc.textWithLink(v.geoLink || 'Ver localização no Google Maps', M, y + 4, { url });
      y += 8;
    }
    // Link para a galeria de fotos (com marca d'água) dentro do app.
    if (helpers && helpers.galeriaUrl) {
      garantir(8);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...COR.azulClaro);
      doc.textWithLink('Ver galeria de fotos (com marca d’água)', M, y + 4, { url: helpers.galeriaUrl });
      y += 8;
    }
    // Aprovação oficial do documento (VRI): quem aprovou e quando.
    if (Array.isArray(v.aprovacoes) && v.aprovacoes.length) {
      garantir(8 + v.aprovacoes.length * 5);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...COR.preto);
      doc.text('Documento aprovado por:', M, y + 4); y += 6;
      doc.setFont('helvetica', 'normal');
      v.aprovacoes.forEach((a) => {
        let quando = '';
        try { quando = a.em ? new Date(a.em).toLocaleString('pt-BR') : ''; } catch (e) {}
        doc.text('• ' + (a.nome || 'Aprovador') + (quando ? ' — ' + quando : ''), M, y + 4);
        y += 5;
      });
      y += 3;
    }

    /* ---- planta baixa ---- */
    y += 2;
    // A planta precisa de espaço de verdade: com menos de 90 mm sobrando,
    // leva o título junto para a próxima página.
    if (plantaImg && BASE - y < 90 + 14) novaPagina();
    secao((MOD && MOD.tituloPlanta) || 'PLANTA BAIXA / CROQUI DO IMÓVEL OU ÁREA LOCADA', 12);
    if (plantaImg) {
      const { w, h } = imagemAjustada(plantaImg, LARG, BASE - y - 4);
      try { doc.addImage(plantaImg.data, plantaImg.fmt, M + (LARG - w) / 2, y, w, h, undefined, 'FAST'); } catch (e) {}
      y += h + 4;
    } else {
      paragrafo('N/A (Não Aplicável)', 10, 5, COR.cinza);
    }

    /* ====== [2] QUEBRA · RELATÓRIO FOTOGRÁFICO ====== */
    novaPagina();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.setTextColor(...COR.preto);
    ((MOD && MOD.tituloFotografico) || 'RELATÓRIO FOTOGRÁFICO').split(' ').forEach((palavra) => {
      doc.text(palavra, M, y + 7); y += 10;
    });
    y += 6; // "Vistoria – <Sistema>" foi movido para o início dos itens

    /* --- chaves --- */
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...COR.preto);
    garantir(8); doc.text((MOD && MOD.tituloChaves) || 'Chave do imóvel', M, y + 4); y += 7;
    const chaves = (v.resumo && v.resumo.chaves) || [];
    const colChaves = (MOD && MOD.colunasChaves) || ['Quantidade de chave', 'Local da chave'];
    tabela(
      [{ w: 44, label: colChaves[0], align: 'center' }, { w: LARG - 44, label: colChaves[1] }],
      chaves.length
        ? chaves.map((c) => [{ t: c.quantidade || '1', align: 'center' }, c.descricao || ''])
        : [[{ t: 'N/A', align: 'center' }, 'N/A (Não Aplicável)']],
      { fonte: 9 });

    // Fotos (opcionais) das chaves, logo abaixo da tabela.
    for (const c of chaves) {
      const frCh = [];
      for (const f of (c.fotos || [])) { const r = await rast(f); if (r) frCh.push(r); }
      if (!frCh.length) continue;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...COR.cinzaMed);
      garantir(5); doc.text('Chave: ' + (c.descricao || ''), M, y + 3); y += 5;
      const fw = 42, fh = 32, gap = 4; let fx = M;
      garantir(fh + 4);
      frCh.forEach((img) => {
        if (fx + fw > M + LARG) { y += fh + 3; fx = M; garantir(fh + 3); }
        const rt = img.h ? img.w / img.h : 1.33; let iw = fw, ih = iw / rt; if (ih > fh) { ih = fh; iw = ih * rt; }
        doc.setFillColor(...COR.cinzaClaro); doc.rect(fx, y, fw, fh, 'F');
        try { doc.addImage(img.data, img.fmt, fx + (fw - iw) / 2, y + (fh - ih) / 2, iw, ih, undefined, 'FAST'); } catch (e) {}
        doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.2); doc.rect(fx, y, fw, fh, 'S');
        fx += fw + gap;
      });
      y += fh + 5;
    }

    /* --- medidores (AA1 / AA2 / AA3) --- */
    const medidores = (v.resumo && v.resumo.medidores) || [];
    // Pré-carrega as fotos dos medidores (evidência da leitura).
    const medFoto = {};
    for (const m of medidores) {
      if (m && Array.isArray(m.fotos) && m.fotos.length) {
        medFoto[m.id] = [];
        for (const f of m.fotos) { const r = await rast(f); if (r) medFoto[m.id].push(r); }
      }
    }
    const TIPOS_MED = [['energia', 'Energia'], ['agua', 'Água'], ['gas', 'Gás']];
    const colsMed = [{ w: 78, label: '' }, { w: LARG - 78, label: '' }];
    TIPOS_MED.forEach(([k, rotulo]) => {
      const lista = medidores.filter((m) => m.tipo === k);
      // AA2/AA3: sem input de dados o bloco continua no documento, com N/A.
      const blocos = lista.length ? lista : [null];
      blocos.forEach((m, i) => {
        const priv = m && m.origem === 'privativo';
        const linhas = [[{ t: 'Medidor de ' + rotulo + ' ' + (i + 1), span: true, bold: true, fill: COR.cinzaClaro }]];
        linhas.push([{ t: 'Tipo Medidor', bold: true },
          m ? (priv ? 'Medidor privado interno dedicado à área locada' : 'Concessionária') : 'N/A']);
        // AA1: medidor privativo não abre concessionária nem código do cliente.
        if (!priv) {
          linhas.push([{ t: 'Concessionária', bold: true }, m ? val(m.concessionaria) : 'N/A']);
          linhas.push([{ t: 'Código do Cliente', bold: true }, m ? val(m.codigo) : 'N/A']);
        }
        linhas.push([{ t: 'Nº do Medidor', bold: true }, m ? val(m.numero) : 'N/A']);
        const unLeit = k === 'energia' ? ' kWh' : (k === 'agua' || k === 'gas') ? ' m³' : '';
        const leit = m && (m.leitura || '').toString().trim() ? m.leitura + (unLeit && !/[a-zA-Z³]/.test(m.leitura) ? unLeit : '') : (m ? val(m.leitura) : 'N/A');
        linhas.push([{ t: 'Leitura do Medidor na Data da Vistoria', bold: true }, leit]);
        linhas.push([{ t: 'Classificação', bold: true }, m ? val(m.classificacao) : 'N/A']);
        linhas.push([{ t: 'Situação', bold: true }, m ? val(m.situacao) : 'N/A']);
        tabela(colsMed, linhas, { semHeader: true, fonte: 9 });
        // Fotos do medidor logo abaixo da tabela.
        const fr = (m && medFoto[m.id]) || [];
        if (fr.length) {
          const fw = 56, fh = 42, gap = 5; // reunião: fotos dos relógios maiores
          let fx = M;
          garantir(fh + 4);
          fr.forEach((img) => {
            if (fx + fw > M + LARG) { y += fh + 3; fx = M; garantir(fh + 3); }
            const rt = img.h ? img.w / img.h : 1.33; let iw = fw, ih = iw / rt; if (ih > fh) { ih = fh; iw = ih * rt; }
            doc.setFillColor(...COR.cinzaClaro); doc.rect(fx, y, fw, fh, 'F');
            try { doc.addImage(img.data, img.fmt, fx + (fw - iw) / 2, y + (fh - ih) / 2, iw, ih, undefined, 'FAST'); } catch (e) {}
            doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.2); doc.rect(fx, y, fw, fh, 'S');
            fx += fw + gap;
          });
          y += fh + 5;
        }
      });
    });

    /* --- itens: fluxo contínuo, 2 por linha, sem título de ambiente --- */
    const todosItens = [];
    usados.forEach((sistema) => {
      (v.ambientes || []).filter((amb) => (amb.sistema || 'GERAL') === sistema).forEach((amb) => {
        (amb.itens || []).forEach((it) => todosItens.push({ ...it, _sistema: sistema, _amb: amb.nome }));
      });
    });

    const GAP = 6;
    const cardW = (LARG - GAP) / 2;
    const MAX_DESC = 6;

    // Linha "GRAU  CONFORME/NÃO CONFORME (Responsável)" de uma foto/item.
    function desenharAvaliacao(x, yy, larg, aval) {
      const nc = aval.conformidade === 'NaoConforme';
      let cx = x + 1.5;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5);
      const rot = rotuloDe(aval.classificacao);
      if (rot) {
        doc.setTextColor(...corDe(aval.classificacao));
        doc.text(rot, cx, yy + 4);
        cx += doc.getTextWidth(rot) + 3;
      }
      // Reunião: "CONFORME/NÃO CONFORME" em letra PRETA sobre fundo verde/vermelho
      // (grifado), para não confundir com a escala NOVO/BOM (que pinta a letra).
      const palavra = nc ? 'NÃO CONFORME' : 'CONFORME';
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5);
      const wp = doc.getTextWidth(palavra);
      doc.setFillColor(...(nc ? COR.vermelho : COR.verde));
      doc.rect(cx - 0.8, yy + 0.6, wp + 1.6, 4.4, 'F');
      doc.setTextColor(...COR.preto);
      doc.text(palavra, cx, yy + 4);
      cx += wp + 2.5;
      if (nc && aval.responsavel) {
        doc.setFont('helvetica', 'normal'); doc.setTextColor(...COR.preto);
        doc.text(doc.splitTextToSize('(' + aval.responsavel + ')', Math.max(larg - (cx - x) - 2, 8))[0], cx, yy + 4);
      }
    }

    function tituloItem(it) {
      // Em uma Final comparativa, item sem "antes" foi acrescentado na final.
      const novo = v.comparaVistoriaId && !it.fotoRef ? '  [NOVO]' : '';
      return 'Item ' + (num.mapa[it.id] || '') + ' – ' + capital(it._sistema) + ' / ' + (it._amb || '') + ' / ' + (it.nome || '') + novo;
    }
    // Um bloco por item: largura total quando tem 2+ fotos, meia quando não.
    function medirBloco(it, larg) {
      const fotos = fotosItem[it.id] || [];
      const n = Math.max(fotos.length, 1);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
      const tit = doc.splitTextToSize(tituloItem(it), larg - 4);
      const colW = (larg - (n - 1) * 3) / n;
      const fotoH = Math.min(colW * 0.75, 66); // reunião: encher melhor a página (~6 fotos/pág)
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
      // altura da maior legenda entre as fotos da linha
      let hLegenda = 0;
      (fotos.length ? fotos : [null]).forEach((f) => {
        const txt = (f && f.descricao) || (fotos.length ? '' : (it.descricao || ''));
        const ls = txt ? doc.splitTextToSize(txt, colW - 2).slice(0, MAX_DESC).length : 0;
        // + linha do carimbo (data/GPS), que pode quebrar em 2 na coluna estreita
        const cLs = (f && f.carimbo) ? doc.splitTextToSize(f.carimbo, colW - 2).length : 0;
        hLegenda = Math.max(hLegenda, ls * 3.2 + cLs * 3);
      });
      // observação do item entra abaixo das fotos quando há mais de uma
      doc.setFontSize(7.5);
      const obs = (fotos.length >= 1 && it.descricao) ? doc.splitTextToSize('Observação: ' + it.descricao, larg - 4).slice(0, MAX_DESC) : [];
      const hTit = tit.length * 3.9 + 3;
      const temAntes = fotos.some((f) => f.antes);
      return { tit, hTit, n, colW, fotoH, hLegenda, obs, larg, temAntes,
        total: hTit + 1 + fotoH + 1 + 5 + (hLegenda ? hLegenda + 1 : 0) + (obs.length ? obs.length * 3.6 + 2 : 0) + 5 };
    }
    function desenharBloco(it, x, yy, m) {
      const fotos = fotosItem[it.id] || [];
      let cy = yy;
      doc.setFillColor(...COR.azul); doc.rect(x, cy, m.larg, m.hTit, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...COR.branco);
      m.tit.forEach((ln, i) => doc.text(ln, x + 2, cy + 4.2 + i * 3.9));
      cy += m.hTit + 1;

      if (!fotos.length) {
        // Item sem foto: a moldura vira o registro da avaliação do item.
        doc.setFillColor(...COR.cinzaClaro); doc.rect(x, cy, m.larg, m.fotoH, 'F');
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...COR.cinzaMed);
        doc.text('sem foto', x + m.larg / 2, cy + m.fotoH / 2, { align: 'center' });
        doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.2); doc.rect(x, cy, m.larg, m.fotoH, 'S');
        cy += m.fotoH + 1;
        desenharAvaliacao(x, cy, m.larg, it);
        cy += 5;
        if (it.descricao) {
          doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...COR.preto);
          doc.splitTextToSize(it.descricao, m.larg - 2).slice(0, MAX_DESC)
            .forEach((ln, i) => doc.text(ln, x + 1.5, cy + 2.6 + i * 3.2));
        }
        return;
      }

      fotos.forEach((f, i) => {
        const fx = x + i * (m.colW + 3);
        doc.setFillColor(...COR.cinzaClaro); doc.rect(fx, cy, m.colW, m.fotoH, 'F');
        const { w, h } = imagemAjustada(f.img, m.colW, m.fotoH);
        try { doc.addImage(f.img.data, f.img.fmt, fx + (m.colW - w) / 2, cy + (m.fotoH - h) / 2, w, h, undefined, 'FAST'); } catch (e) {}
        doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.2); doc.rect(fx, cy, m.colW, m.fotoH, 'S');
        if (f.antes) {
          // Foto de referência da anterior: rótulo "ANTES", sem avaliação.
          doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...COR.cinza);
          doc.text('ANTES (' + (f.origem === 'intermediaria' ? 'intermediária' : 'inicial') + ')', fx + 1.5, cy + m.fotoH + 1 + 4);
        } else {
          if (m.temAntes) { doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(...COR.cinza); doc.text('DEPOIS', fx + 1.5, cy + m.fotoH - 1); }
          desenharAvaliacao(fx, cy + m.fotoH + 1, m.colW, f);
        }
        let baseLeg = cy + m.fotoH + 1 + 5 + 2.6;
        if (f.descricao) {
          doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...COR.preto);
          const dl = doc.splitTextToSize(f.descricao, m.colW - 2).slice(0, MAX_DESC);
          dl.forEach((ln, j) => doc.text(ln, fx + 1.5, baseLeg + j * 3.2));
          baseLeg += dl.length * 3.2;
        }
        if (f.carimbo) {
          doc.setFont('helvetica', 'italic'); doc.setFontSize(6); doc.setTextColor(...COR.cinzaMed);
          doc.splitTextToSize(f.carimbo, m.colW - 2).forEach((ln, j) => doc.text(ln, fx + 1.5, baseLeg + j * 3));
        }
      });
      cy += m.fotoH + 1 + 5 + (m.hLegenda ? m.hLegenda + 1 : 0);
      if (m.obs.length) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...COR.preto);
        m.obs.forEach((ln, i) => doc.text(ln, x + 1.5, cy + 3 + i * 3.6));
      }
    }

    // Reunião: a vistoria (itens) começa em página nova, com o rótulo "Vistoria – <Sistema>".
    novaPagina();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...COR.preto);
    doc.text((MOD && MOD.subtituloFotografico ? capital(MOD.subtituloFotografico) : 'Vistoria') + ' – ' + usados.map(capital).join(' · '), M, y + 6);
    y += 14;

    // Itens com até 1 foto vão 2 por linha; com 2+ fotos ocupam a linha toda.
    const fila = todosItens.slice();
    while (fila.length) {
      const a = fila.shift();
      const nA = (fotosItem[a.id] || []).length;
      let par = null;
      if (nA <= 1 && fila.length && (fotosItem[fila[0].id] || []).length <= 1) par = fila.shift();
      if (par) {
        const mA = medirBloco(a, cardW);
        const mB = medirBloco(par, cardW);
        const h = Math.max(mA.total, mB.total);
        garantir(h);
        desenharBloco(a, M, y, mA); paginaItem[a.id] = doc.getNumberOfPages();
        desenharBloco(par, M + cardW + GAP, y, mB); paginaItem[par.id] = doc.getNumberOfPages();
        y += h;
      } else {
        const m = medirBloco(a, nA > 1 ? LARG : cardW);
        garantir(m.total);
        desenharBloco(a, M, y, m); paginaItem[a.id] = doc.getNumberOfPages();
        y += m.total;
      }
    }

    /* ============ RESUMO DE NÃO CONFORMIDADES ============ */
    novaPagina(); // reunião: começa em página nova (por tópico)
    secao((MOD && MOD.tituloNaoConformidades) || 'RESUMO DE NÃO CONFORMIDADES', 13);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...COR.preto);
    garantir(6); doc.text('Total de registros avaliados = ' + st.total, M, y + 3); y += 6;
    garantir(6);
    doc.text('CONFORME = ' + st.conforme + ' (' + pc(st.conforme) + '%) / NÃO CONFORME = ' + st.naoConforme + ' (' + pc(st.naoConforme) + '%)', M, y + 3);
    y += 6;
    // Distribuição pela escala do tipo; some quando o tipo não tem escala.
    if (escala.valores.length) {
      garantir(6);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...COR.preto);
      const linha = escala.valores
        .map((e) => e.nome + ' ' + ((st.porClasse || {})[e.chave] || 0) + ' (' + pc((st.porClasse || {})[e.chave] || 0) + '%)')
        .join(' / ');
      doc.splitTextToSize(linha, LARG).forEach((ln) => { garantir(5); doc.text(ln, M, y + 3); y += 5; });
    }
    y += 4;

    const rotNC = (MOD && MOD.colunasNaoConformidades) || ['CÓD', 'ÁREA/AMB.', 'SUBÁREA/ITEM', 'GRAU', 'CONFORMIDADE', 'RESPONSABILIDADE', 'PÁG.'];
    const wNC = [17, 30, 36, 19, 28, 34, 14];
    const colsNC = rotNC.map((label, i) => ({ w: wNC[i], label, align: i === 0 || i === 3 || i === 4 || i === 6 ? 'center' : 'left' }));
    usados.forEach((sistema) => {
      // Uma linha por UNIDADE avaliada (foto), como conta o resumo estatístico.
      const ncs = unidades.filter((u) => (u.amb.sistema || 'GERAL') === sistema && u.conformidade === 'NaoConforme');
      garantir(24);
      // Só rotula "Sistema X" quando há mais de um sistema (Valinhos = só GERAL).
      if (usados.length > 1) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...COR.preto);
        doc.text('Sistema ' + sistema, M, y + 4); y += 8;
      }
      if (!ncs.length) { paragrafo('Nenhuma não conformidade registrada neste sistema.', 9.5, 5, COR.cinza); return; }
      tabela(colsNC, ncs.map((u) => [
        { t: num.mapa[u.it.id] || '' },
        u.amb.nome || '',
        u.it.nome || '',
        rotuloDe(u.classificacao),
        { t: 'Não', bold: true, cor: COR.vermelho },
        u.responsavel || '',
        { t: paginaItem[u.it.id] ? String(paginaItem[u.it.id]) : '' },
      ]), { fonte: 7.5 });
    });

    /* ====== [3] QUEBRA · ASSINATURAS IN LOCO ====== */
    // Os rabiscos feitos na hora (dedo) ficam TODOS aqui. A página de cláusulas
    // (campos para DocuSign / assinatura física) fica em branco.
    novaPagina();
    secao((MOD && MOD.tituloAssinaturas) || 'ASSINATURAS IN LOCO', 14);
    paragrafo('Os registros abaixo são apenas um VISTO de acompanhamento da vistoria (quem esteve presente) e NÃO substituem a assinatura do termo. A assinatura com validade é a eletrônica, feita na página seguinte (DocuSign/QualiSign).', 9.5, 5, COR.cinza);
    paragrafo((MOD && MOD.cienciaInLoco) || '', 10.5, 5.6);
    (function assinaturasInLoco() {
      const inloco = [
        { ass: a.locadora, papel: 'Representante da Locadora' },
        { ass: a.locataria, papel: 'Representante da Locatária' },
        { ass: a.vistoriador, papel: 'Vistoriador', nome: (a.vistoriador && a.vistoriador.nome) || v.vistoriador },
        { ass: a.testemunha1, papel: 'Testemunha 1' },
        { ass: a.testemunha2, papel: 'Testemunha 2' },
      ].filter((p) => p.ass && p.ass.imagemAssinatura);
      if (!inloco.length) { paragrafo('Sem assinatura in loco registrada nesta vistoria.', 10, 5.2, COR.cinza); return; }
      y += 4;
      const colIL = (LARG - 12) / 2;
      for (let i = 0; i < inloco.length; i += 2) {
        garantir(38);
        [inloco[i], inloco[i + 1]].forEach((p, c) => {
          if (!p) return;
          const x = M + c * (colIL + 12); const ass = p.ass || {};
          try { doc.addImage(ass.imagemAssinatura, 'PNG', x + 2, y, 60, 20); } catch (e) {}
          doc.setDrawColor(...COR.preto); doc.setLineWidth(0.4); doc.line(x, y + 23, x + colIL, y + 23);
          doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...COR.preto);
          doc.text(doc.splitTextToSize(String(p.nome || ass.nome || p.papel), colIL)[0], x, y + 27.5);
          doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
          doc.text(p.papel + (ass.documento ? '  ·  CPF: ' + ass.documento : ''), x, y + 31.5);
        });
        y += 38;
      }
    })();

    /* ====== [4] QUEBRA · CLÁUSULAS + CAMPOS DE ASSINATURA ====== */
    novaPagina();
    const termoNome = tipoInfo.titulo;
    const sub = (t) => String(t || '')
      .replace(/\{TERMO\}/g, termoNome)
      .replace(/\{CONTRATO\}/g, v.contratoNumero || 'XXXXXXX')
      .replace(/\{DATA_CONTRATO\}/g, fmt(v.contratoData || v.contratoInicio) || 'xx/xx/xxxx');
    // AA4: estas cláusulas são exclusivas do TERMO DE VISTORIA INICIAL.
    // Cláusulas do tipo de vistoria, configuráveis por empresa.
    clausulas.forEach((t) => paragrafo(sub(t), 10, 5.3));
    if (MOD && MOD.clausulaContrato) paragrafo(sub(MOD.clausulaContrato), 10, 5.3);
    if (MOD && MOD.clausulaVias) paragrafo(sub(MOD.clausulaVias), 10, 5.3);

    // Fecho "Cidade, data." (reunião 29/09: aparece na página de assinaturas).
    (function fecho() {
      const meses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
      const cidade = (v.cidadeAssinatura || '').trim()
        || (v.endereco || '').split(',').slice(-1)[0].replace(/^[\s\d.\-–—]+/, '').trim()
        || 'XXXXXXX';
      let dtxt = 'xx de xxxxx de xxxx';
      const base = v.dataAssinatura || v.dataVistoriaFim || v.dataVistoria;
      if (base) { const d = new Date(base + 'T00:00:00'); if (!isNaN(d)) dtxt = d.getDate() + ' de ' + meses[d.getMonth()] + ' de ' + d.getFullYear(); }
      y += 6; garantir(10);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(...COR.preto);
      doc.text(cidade + ', ' + dtxt + '.', M, y + 4); y += 14;
    })();

    // Campos de assinatura FINAL (DocuSign/QualiSign): linhas EM BRANCO.
    // Usa a LISTA de signatários (quantos forem) — cada um com Nome, Título e
    // CPF/CNPJ. Mantém compatibilidade com o formato antigo se a lista não existir.
    const colW = (LARG - 12) / 2;
    // Cada bloco = uma PARTE (empresa ou pessoa física):
    //   NOME DA PARTE (negrito) / "Representante: X" (só se houver) / papel · CPF/CNPJ.
    const drawParte = (x, yy, p) => {
      const ass = p.ass || {};
      doc.setDrawColor(...COR.preto); doc.setLineWidth(0.4); doc.line(x, yy + 23, x + colW, yy + 23);
      let ty = yy + 28;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...COR.preto);
      doc.splitTextToSize(String(p.nome || '').toUpperCase(), colW).slice(0, 2).forEach((ln) => { doc.text(ln, x, ty); ty += 3.9; });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
      if (p.representante) { doc.text(doc.splitTextToSize('Representante: ' + p.representante, colW)[0], x, ty); ty += 3.9; }
      const papelMai = (p.papel || '').toUpperCase();
      const papelDoc = papelMai + (ass.documento ? (papelMai ? '  ·  ' : '') + 'CPF/CNPJ: ' + ass.documento : '');
      if (papelDoc) doc.text(doc.splitTextToSize(papelDoc, colW)[0], x, ty);
    };
    // Normaliza cada signatário (qualquer versão salva) para { nome(parte), representante, papel, doc }.
    const mapPapel = (t) => { t = t || ''; if (/representante da locat/i.test(t)) return 'Locatária'; if (/representante da locad/i.test(t)) return 'Locadora'; if (/representante da empresa/i.test(t)) return ''; return t; };
    const sig = Array.isArray(v.signatarios) ? v.signatarios.filter((s) => s && (s.nome || s.parte || s.empresa || s.titulo || s.documento || s.representante)) : [];
    let blocos;
    if (sig.length) {
      blocos = sig.map((s) => {
        const parte = s.empresa ? s.empresa : (s.parte || s.nome || '');
        const representante = s.representante || (s.empresa ? (s.nome || '') : '');
        return { nome: parte, representante, papel: mapPapel(s.titulo) || 'Signatário', ass: { documento: s.documento || '' } };
      });
      blocos.push({ nome: (a.vistoriador && a.vistoriador.nome) || v.vistoriador || '', papel: 'Vistoriador', ass: { documento: (a.vistoriador && a.vistoriador.documento) || '' } });
    } else {
      blocos = [
        { ass: a.locadora, nome: (a.locadora && a.locadora.nome) || '', papel: 'Representante da Locadora' },
        { ass: a.locataria, nome: (a.locataria && a.locataria.nome) || '', papel: 'Representante da Locatária' },
        { ass: a.vistoriador, nome: (a.vistoriador && a.vistoriador.nome) || v.vistoriador || '', papel: 'Vistoriador' },
        { ass: a.testemunha1, nome: (a.testemunha1 && a.testemunha1.nome) || '', papel: 'Testemunha 1' },
        { ass: a.testemunha2, nome: (a.testemunha2 && a.testemunha2.nome) || '', papel: 'Testemunha 2' },
      ];
    }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...COR.preto);
    garantir(10);
    doc.text('ASSINATURAS:', M, y + 4);
    y += 10;
    for (let i = 0; i < blocos.length; i += 2) {
      garantir(48);
      if (blocos[i]) drawParte(M, y, blocos[i]);
      if (blocos[i + 1]) drawParte(M + colW + 12, y, blocos[i + 1]);
      y += 48;
    }

    /* ---- rodapés ---- */
    const total = doc.getNumberOfPages();
    const notaRodape = (MOD && MOD.confidencialidadeRodape) || '';
    for (let i = 1; i <= total; i++) {
      doc.setPage(i);
      // Nota de confidencialidade no rodapé de todas as páginas.
      if (notaRodape) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(6); doc.setTextColor(...COR.cinzaMed);
        doc.text(doc.splitTextToSize(notaRodape, LARG)[0], M, 287);
      }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...COR.cinzaMed);
      doc.text(String(i), A4.w / 2, 292, { align: 'center' });
    }
    const nome = (v.codigoImovel || v.endereco || v.empreendimento || 'termo').replace(/[^\w]+/g, '_').toLowerCase().slice(0, 40);
    if (helpers && helpers.saida === 'blob') return doc.output('blob');
    doc.save(`${v.codigo || 'laudo_' + nome}.pdf`);
  }

  /* =================================================================
   * gerarOS — Documento da Ordem de Serviço (client-side, jsPDF).
   * Serve as duas empresas: os rótulos (Imóvel/Local, Área, Locatário/
   * Ocupante) vêm em opts.rotulos, resolvidos por modo em app.js.
   * Conteúdo: identificação, classificação, serviços (itens), relatório
   * fotográfico antes×depois, visitas (sessões/GPS) e assinaturas.
   * ================================================================= */
  async function gerarOS(os, opts) {
    opts = opts || {};
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    await carregarAssets(os, opts.empresaLogo);
    const empNome = opts.empresaNome || 'VS';
    const rot = opts.rotulos || { imovel: 'Imóvel', area: 'Área locada', ocupante: 'Locatário' };
    const itemStatusLabel = opts.itemStatusLabel || ((s) => s || '—');

    let y = TOPO;
    const fmt = (iso) => {
      if (!iso) return '';
      const d = new Date(String(iso).length <= 10 ? iso + 'T00:00:00' : iso);
      if (isNaN(d)) return String(iso);
      return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    };
    const fmtDataHora = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString('pt-BR'); };
    const val = (x) => { const t = (x == null ? '' : String(x)).trim(); return t || '—'; };

    function cabecalho() {
      if (IMG.logo && IMG.logo.data) { const lw = 22; try { desenharMarca(doc, A4.w - M - lw / 2, 6, lw); } catch (e) {} }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...COR.cinza);
      doc.text('Ordem de Serviço ' + (os.codigo || ''), M, 13);
      doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.3); doc.line(M, 20, A4.w - M, 20);
    }
    function novaPagina() { doc.addPage(); y = TOPO; cabecalho(); }
    function garantir(h) { if (y + h > BASE) novaPagina(); }
    async function rast(u) { const url = _url(u); return url ? await rasterizar(url) : null; }
    function secao(txt) {
      garantir(11);
      doc.setFillColor(...COR.azul); doc.rect(M, y, LARG, 7, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...COR.branco);
      doc.text(String(txt).toUpperCase(), M + 2, y + 4.8);
      y += 9;
    }
    function linha(rotulo, valor) {
      const fs = 9.5;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(fs);
      const wR = doc.getTextWidth(rotulo + ':') + 3;
      const linhas = doc.splitTextToSize(String(valor == null ? '' : valor), LARG - wR);
      const lh = 4.8;
      garantir(Math.max(linhas.length, 1) * lh + 1);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(fs); doc.setTextColor(...COR.preto);
      doc.text(rotulo + ':', M, y + 3);
      linhas.forEach((ln, i) => {
        if (i > 0) { y += lh; garantir(lh); }
        doc.setFont('helvetica', 'normal'); doc.setFontSize(fs); doc.setTextColor(...COR.preto);
        doc.text(ln, i === 0 ? M + wR : M, y + 3);
      });
      y += lh + 1;
    }
    function paragrafo(txt) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
      doc.splitTextToSize(String(txt || ''), LARG).forEach((ln) => {
        garantir(5); doc.setTextColor(...COR.preto); doc.text(ln, M, y + 3); y += 5;
      });
      y += 2;
    }

    /* ---- capa/título ---- */
    cabecalho();
    y = 30;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...COR.azul);
    doc.text('ORDEM DE SERVIÇO', M, y + 6); y += 12;
    doc.setFontSize(13); doc.setTextColor(...COR.preto);
    doc.text(val(os.codigo), M, y + 4); y += 8;
    // faixa de status
    const stCor = opts.statusCor ? hex(opts.statusCor) : COR.cinza;
    doc.setFillColor(...stCor); doc.roundedRect(M, y, 60, 8, 2, 2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...COR.branco);
    doc.text(String(opts.statusLabel || os.status || '').toUpperCase(), M + 30, y + 5.3, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...COR.cinza);
    doc.text(empNome, A4.w - M, y + 5.3, { align: 'right' });
    y += 14;

    /* ---- identificação ---- */
    secao('Identificação');
    linha(rot.imovel, val(os.imovel || os.endereco));
    if (os.endereco && os.imovel) linha('Endereço', val(os.endereco));
    if (os.areaLocada) linha(rot.area, os.areaLocada);
    if (os.locatario) linha(rot.ocupante, os.locatario);
    if (opts.abertoPor) linha('Aberta por', opts.abertoPor);
    if (opts.aberturaData) linha('Data de abertura', fmtDataHora(opts.aberturaData));
    if (os.vistoriaId) linha('Vistoria de origem', os.vistoriaId);

    /* ---- classificação ---- */
    secao('Classificação e planejamento');
    const capitaliza = (s) => { s = String(s || ''); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; };
    const LBL = { urgente: 'Urgente', alta: 'Alta', media: 'Média', baixa: 'Baixa' };
    const lbl = (v) => LBL[String(v || '').toLowerCase()] || capitaliza(v);
    const mdoLabel = (v) => v === 'propria' ? 'Própria' : v === 'terceiros' ? 'Terceiros' : capitaliza(v);
    if (opts.tipoLabel) linha('Tipo de OS', opts.tipoLabel);
    linha('Responsabilidade', val(os.responsabilidade));
    linha('Prioridade', val(opts.prioridadeLabel || lbl(os.prioridade)));
    if (os.complexidade) linha('Complexidade', lbl(os.complexidade));
    if ((os.especialidades || []).length) linha('Área do responsável', os.especialidades.join(', '));
    if (os.ferramentas) linha('Ferramentas', os.ferramentas);
    if (os.insumos) linha('Insumos', os.insumos);
    if (os.maoDeObra) linha('Mão de obra', mdoLabel(os.maoDeObra));
    linha('Executor', val(opts.execNome || os.executorId));
    if (os.previsaoInicio || os.previsaoTermino) linha('Previsão', (fmt(os.previsaoInicio) || '—') + ' a ' + (fmt(os.previsaoTermino) || '—') + (opts.diasUteis != null ? '  (' + opts.diasUteis + ' dia(s) útil(eis))' : ''));
    if (os.inicioReal || os.terminoReal) linha('Realizado', (fmt(os.inicioReal) || '—') + ' a ' + (fmt(os.terminoReal) || '—'));
    if (os.cvCgRq) linha('CV / CG / RQ', os.cvCgRq);

    if (os.observacoes) { secao('Observações'); paragrafo(os.observacoes); }

    /* ---- itens + relatório fotográfico (seção única) ----
     * A antiga seção "Serviços" foi removida: repetia título/observação que já
     * aparecem aqui (pedido da reunião 24/11). Cada item aparece UMA vez, com
     * observação, checklist, execução e as fotos antes×depois. */
    const itens = os.itens || [];
    const comFoto = [];
    for (const it of itens) {
      const antes = []; for (const f of (it.fotosAntes || [])) { const r = await rast(f); if (r) antes.push({ img: r, cap: (f && f.descricao) || '', st: f && f.statusFoto }); }
      const depois = []; for (const f of (it.fotosDepois || [])) { const r = await rast(f); if (r) depois.push({ img: r, cap: (f && f.descricao) || '', st: f && f.statusFoto }); }
      comFoto.push({ it, antes, depois });
    }
    if (comFoto.length) {
      novaPagina();
      doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...COR.azul);
      doc.text('ITENS E RELATÓRIO FOTOGRÁFICO', M, y + 6); y += 12;
      const colW = (LARG - 6) / 2, fotoH = colW * 0.72;
      comFoto.forEach(({ it, antes, depois }) => {
        const titulo = (it.codigo ? it.codigo + ' · ' : '') + [it.ambiente, it.item].filter(Boolean).join(' · ');
        garantir(8 + 14);
        // Cabeçalho do item com status à direita.
        doc.setFillColor(...COR.cinzaClaro); doc.rect(M, y, LARG, 7, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...COR.preto);
        doc.text(doc.splitTextToSize(titulo, LARG - 44)[0], M + 2, y + 4.8);
        doc.setTextColor(...COR.cinza);
        doc.text(itemStatusLabel(it.statusItem), A4.w - M - 2, y + 4.8, { align: 'right' });
        y += 9;
        // Observação do item, logo acima das fotos.
        if (it.observacao) {
          doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...COR.preto);
          doc.splitTextToSize(String(it.observacao), LARG).forEach((ln) => { garantir(4.4); doc.text(ln, M, y + 3); y += 4.4; });
          y += 1.5;
        }
        if (it.notaExecucao) linha('Execução', it.notaExecucao);
        // Checklist de tarefas do item.
        if (Array.isArray(it.tarefas) && it.tarefas.length) {
          const feitas = it.tarefas.filter((t) => t.feito).length;
          doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...COR.preto);
          garantir(5); doc.text('Checklist (' + feitas + '/' + it.tarefas.length + '):', M, y + 3); y += 5;
          doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
          it.tarefas.forEach((t) => {
            garantir(4.4);
            doc.splitTextToSize((t.feito ? '[x] ' : '[ ] ') + (t.texto || ''), LARG - 4).forEach((ln, j) => { if (j) { garantir(4.4); } doc.setTextColor(...COR.preto); doc.text(ln, M + 3, y + 3); y += 4.4; });
          });
          y += 1;
        }
        // Sem fotos: segue para o próximo item (item aparece só com o texto).
        if (!antes.length && !depois.length) { y += 3; return; }
        const par = Math.max(antes.length, depois.length, 1);
        for (let i = 0; i < par; i++) {
          // legenda ocupa até 2 linhas abaixo do rótulo
          const capLinhas = (cel) => cel && (cel.cap || cel.st) ? Math.min(doc.splitTextToSize(((cel.st ? '[' + itemStatusLabel(cel.st) + '] ' : '') + (cel.cap || '')), colW - 2).length, 2) : 0;
          const capH = Math.max(capLinhas(antes[i]), capLinhas(depois[i])) * 3.4;
          garantir(fotoH + 6 + capH + 3);
          const cel = (cc, rotulo, x) => {
            const img = cc && cc.img;
            doc.setFillColor(...COR.cinzaClaro); doc.rect(x, y, colW, fotoH, 'F');
            if (img) {
              const rt = img.h ? img.w / img.h : 1.33; let w = colW, h = w / rt; if (h > fotoH) { h = fotoH; w = h * rt; }
              try { doc.addImage(img.data, img.fmt, x + (colW - w) / 2, y + (fotoH - h) / 2, w, h, undefined, 'FAST'); } catch (e) {}
            } else { doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...COR.cinzaMed); doc.text('—', x + colW / 2, y + fotoH / 2, { align: 'center' }); }
            doc.setDrawColor(...COR.cinzaClaro); doc.setLineWidth(0.2); doc.rect(x, y, colW, fotoH, 'S');
            doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...COR.cinza);
            doc.text(rotulo, x + 1.5, y + fotoH + 4);
            // legenda/observação da foto
            if (cc && (cc.cap || cc.st)) {
              doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...COR.preto);
              const txt = (cc.st ? '[' + itemStatusLabel(cc.st) + '] ' : '') + (cc.cap || '');
              doc.splitTextToSize(txt, colW - 2).slice(0, 2).forEach((ln, k) => doc.text(ln, x + 1.5, y + fotoH + 7.5 + k * 3.4));
            }
          };
          cel(antes[i], 'ANTES', M);
          cel(depois[i], 'DEPOIS', M + colW + 6);
          y += fotoH + 6 + capH + 3;
        }
        y += 3;
      });
    }

    /* ---- visitas (sessões / GPS) ---- */
    const sessoes = (os.sessoes || []).filter((s) => s.fase === 'execucao' || s.inicio);
    if (sessoes.length) {
      secao('Visitas realizadas');
      sessoes.forEach((s) => {
        const quem = (opts.nomePorId && opts.nomePorId(s.usuarioId)) || s.usuarioId || '—';
        const quando = fmtDataHora(s.inicio) + (s.fim && s.fim !== s.inicio ? ' a ' + fmtDataHora(s.fim) : '');
        const gps = (s.latitude != null && s.longitude != null) ? ('  ·  GPS ' + Number(s.latitude).toFixed(5) + ', ' + Number(s.longitude).toFixed(5)) : '';
        paragrafo(quem + ' — ' + quando + gps);
      });
    }

    // (A assinatura de conclusão foi removida da OS — login/senha identifica quem fez
    //  cada fase. Decisão da reunião 26/10/2026.)

    /* ---- rodapé ---- */
    const total = doc.getNumberOfPages();
    for (let i = 1; i <= total; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...COR.cinzaMed);
      doc.text(empNome + ' · Ordem de Serviço', M, 292);
      doc.text(String(i) + '/' + total, A4.w / 2, 292, { align: 'center' });
    }
    const nomeArq = String(os.codigo || 'os').replace(/[^\w]+/g, '_').toLowerCase().slice(0, 40);
    if (opts && opts.saida === 'blob') return doc.output('blob');
    doc.save(`OS_${nomeArq}.pdf`);
  }

  return { gerar, gerarCorretiva, gerarImovel, gerarOS };
})();
