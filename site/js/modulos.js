// Partes da página que abrem e fecham. Cada uma fica como a pessoa deixou da última vez.
const CHAVE = 'a735.modulos';

function guardados() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) || '{}');
  } catch {
    return {}; // navegador sem armazenamento: valem os da página
  }
}

/** @param {() => void} aoAbrir gráfico fechado não tem largura: só dá para desenhar depois de aberto */
export function iniciarModulos(aoAbrir) {
  const estados = guardados();
  for (const modulo of document.querySelectorAll('details.modulo')) {
    if (modulo.id in estados) modulo.open = Boolean(estados[modulo.id]);
    let antes = modulo.open;
    modulo.addEventListener('toggle', () => {
      if (modulo.open === antes) return; // aviso atrasado de uma mudança feita aqui no arranque
      antes = modulo.open;
      estados[modulo.id] = modulo.open ? 1 : 0;
      try {
        localStorage.setItem(CHAVE, JSON.stringify(estados));
      } catch {
        // sem armazenamento, vale só para a visita
      }
      if (modulo.open) aoAbrir();
    });
  }
}
