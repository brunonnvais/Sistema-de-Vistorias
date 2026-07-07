/* =========================================================================
 * image.js — Captura/compressão de imagem.
 * Redimensiona para no máximo MAX_DIM px no maior lado e recomprime em JPEG,
 * para que as fotos não pesem no armazenamento local nem no PDF.
 * ========================================================================= */

const ImageUtil = (() => {
  const MAX_DIM = 1280; // px — suficiente para laudo, leve para armazenar
  const QUALIDADE = 0.7; // qualidade JPEG

  // Recebe um File (input câmera) e devolve uma Promise<dataURL JPEG comprimido>.
  function comprimir(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('Arquivo vazio'));
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          if (width > height && width > MAX_DIM) {
            height = Math.round((height * MAX_DIM) / width);
            width = MAX_DIM;
          } else if (height >= width && height > MAX_DIM) {
            width = Math.round((width * MAX_DIM) / height);
            height = MAX_DIM;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', QUALIDADE));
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

  return { comprimir, comprimirVarios };
})();
