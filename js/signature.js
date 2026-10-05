/* =========================================================================
 * signature.js — Captura de assinatura por toque/caneta em canvas.
 * Liga-se a um <canvas> e expõe getDataURL()/limpar()/vazio.
 * ========================================================================= */

function SignaturePad(canvas) {
  const ctx = canvas.getContext('2d');
  let desenhando = false;
  let temTraco = false;
  let ultimo = null;
  const historico = []; // snapshots p/ desfazer (undo)

  function ajustarResolucao() {
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * ratio;
    canvas.height = rect.height * ratio;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
  }

  function pos(e) {
    const rect = canvas.getBoundingClientRect();
    const t = e.touches ? e.touches[0] : e;
    return { x: t.clientX - rect.left, y: t.clientY - rect.top };
  }

  function inicio(e) {
    e.preventDefault();
    // Guarda o estado ANTES deste traço, para permitir desfazer.
    try { historico.push(ctx.getImageData(0, 0, canvas.width, canvas.height)); if (historico.length > 40) historico.shift(); } catch (_) {}
    desenhando = true;
    ultimo = pos(e);
  }

  function mover(e) {
    if (!desenhando) return;
    e.preventDefault();
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(ultimo.x, ultimo.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ultimo = p;
    temTraco = true;
  }

  function fim(e) {
    if (e) e.preventDefault();
    desenhando = false;
  }

  canvas.addEventListener('mousedown', inicio);
  canvas.addEventListener('mousemove', mover);
  window.addEventListener('mouseup', fim);
  canvas.addEventListener('touchstart', inicio, { passive: false });
  canvas.addEventListener('touchmove', mover, { passive: false });
  canvas.addEventListener('touchend', fim, { passive: false });

  ajustarResolucao();

  return {
    limpar() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      historico.length = 0;
      temTraco = false;
    },
    // Desfaz o último traço (restaura o snapshot anterior).
    desfazer() {
      if (!historico.length) return;
      const snap = historico.pop();
      try { ctx.putImageData(snap, 0, 0); } catch (_) {}
      temTraco = historico.length > 0;
    },
    get podeDesfazer() { return historico.length > 0; },
    get vazio() {
      return !temTraco;
    },
    getDataURL() {
      if (!temTraco) return null;
      return canvas.toDataURL('image/png');
    },
  };
}
