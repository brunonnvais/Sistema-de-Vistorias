/* =========================================================================
 * image.js — Captura/compressão de imagem.
 * Redimensiona para no máximo MAX_DIM px no maior lado e recomprime em JPEG,
 * para que as fotos não pesem no armazenamento local nem no PDF.
 * ========================================================================= */

const ImageUtil = (() => {
  const MAX_DIM = 1280; // px — suficiente para laudo, leve para armazenar
  const QUALIDADE = 0.7; // qualidade JPEG

  // Recebe um File e devolve uma Promise<dataURL JPEG comprimido>.
  // maxDim/qualidade são opcionais (plantas/mapas usam resolução maior).
  function comprimir(file, maxDim = MAX_DIM, qualidade = QUALIDADE) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('Arquivo vazio'));
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          if (width > height && width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else if (height >= width && height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', qualidade));
        };
        img.onerror = () => reject(new Error('Falha ao carregar imagem'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  // Processa múltiplos arquivos (FileList) em paralelo.
  function comprimirVarios(fileList) {
    return Promise.all(Array.from(fileList).map((f) => comprimir(f)));
  }

  // Miniatura leve (base64) a partir de um dataURL já existente. Usada para a
  // lista/galeria carregar rápido e funcionar offline, enquanto a foto cheia
  // vive no Storage. ~10-20 KB.
  function thumb(dataUrl, maxDim = 380, qualidade = 0.5) {
    return new Promise((resolve, reject) => {
      if (!dataUrl || !/^data:image\//.test(dataUrl)) return reject(new Error('thumb: dataURL inválido'));
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        const maior = Math.max(width, height);
        if (maior > maxDim) { const r = maxDim / maior; width = Math.round(width * r); height = Math.round(height * r); }
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', qualidade));
      };
      img.onerror = () => reject(new Error('thumb: falha ao carregar'));
      img.src = dataUrl;
    });
  }

  return { comprimir, comprimirVarios, thumb };
})();
