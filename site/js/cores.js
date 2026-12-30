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
export const escuro = () => preferencia.matches;
export const aoMudarTema = (f) => preferencia.addEventListener('change', f);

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
