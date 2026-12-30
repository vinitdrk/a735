// Cores do erro: azul para menos, vermelho para mais, neutro no meio. No tema escuro a escala é outra, com o meio escuro.

const RAMPAS = {
  claro: ['#0e3d7e', '#257de0', '#9dc8f7', '#efefef', '#f8b8aa', '#dc3c3d', '#841a1f'],
  escuro: ['#b6d5f8', '#519ced', '#1d4f8f', '#2b2f33', '#8a3532', '#ec6a5e', '#ffc9bf'],
};
const PASSOS = 256;
/** Uma por lugar nas curvas. Nesta ordem as vizinhas se distinguem também para quem é daltônico. */
export const SELECIONADOS = ['azul', 'laranja', 'verde', 'ocre', 'rosa', 'folha', 'violeta', 'vermelho'].map(
  (n) => `var(--${n})`,
);

const preferencia = matchMedia('(prefers-color-scheme: dark)');
const raiz = document.documentElement;
const interessados = [];
/** O tema na tela: o escolhido na chave (tema.js o aplica no começo) ou, sem escolha, o do aparelho. */
export const escuro = () => (raiz.style.colorScheme ? raiz.style.colorScheme === 'dark' : preferencia.matches);
export const aoMudarTema = (f) => interessados.push(f);

/** Liga a chave do tema. Voltar ao mesmo do aparelho apaga a escolha, e o site torna a acompanhá-lo. */
export function iniciarTema(chave) {
  const mostrar = () => {
    chave.checked = escuro();
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.dataset.original ??= meta.content;
      meta.content = raiz.style.colorScheme ? (escuro() ? '#111315' : '#ffffff') : meta.dataset.original;
    }
  };
  const avisar = () => {
    mostrar();
    interessados.forEach((f) => f());
  };
  chave.onchange = () => {
    const tema = chave.checked === preferencia.matches ? '' : chave.checked ? 'dark' : 'light';
    raiz.style.colorScheme = tema;
    try {
      if (tema) localStorage.setItem('a735.tema', tema);
      else localStorage.removeItem('a735.tema');
    } catch {
      // sem armazenamento, vale só para a visita
    }
    avisar();
  };
  preferencia.addEventListener('change', avisar);
  mostrar();
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Tabela pronta de cores, para não refazer a conta a cada traço. */
function preparar(rampa) {
  const pontos = rampa.map(rgb);
  return Array.from({ length: PASSOS }, (_, i) => {
    const x = (i / (PASSOS - 1)) * (pontos.length - 1);
    const k = Math.min(pontos.length - 2, Math.floor(x));
    const c = pontos[k].map((a, j) => Math.round(a + (pontos[k + 1][j] - a) * (x - k)));
    const luz = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    return { cor: `rgb(${c})`, texto: luz > 140 ? '#15181b' : '#fff' };
  });
}
const prontas = {};
const tabela = () => {
  const tema = escuro() ? 'escuro' : 'claro';
  return (prontas[tema] ??= preparar(RAMPAS[tema]));
};

/** @returns {{cor: string, texto: string}} fundo e cor de letra legível sobre ele */
export function corDoErro(erro, escala) {
  const x = Math.max(-1, Math.min(1, erro / escala));
  return tabela()[Math.round(((x + 1) / 2) * (PASSOS - 1))];
}
export const gradiente = () => `linear-gradient(90deg, ${RAMPAS[escuro() ? 'escuro' : 'claro'].join(', ')})`;

/** Valor atual de uma cor do estilo, para usar no canvas. */
export function corDe(nome) {
  const e = document.createElement('i');
  e.style.color = `var(--${nome})`;
  document.body.append(e);
  const { color } = getComputedStyle(e);
  e.remove();
  return color;
}
