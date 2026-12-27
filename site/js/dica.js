// A caixinha com os valores de um ponto do gráfico. Funciona com o mouse, com o dedo e com as setas do teclado.
import { $, cria } from './pagina.js';

const caixa = $('dica');
let aberta = null; // quem está mostrando: { alvo, sair }

function esconder() {
  if (!aberta) return;
  caixa.hidden = true;
  aberta.sair?.();
  aberta = null;
}
addEventListener('scroll', esconder, { passive: true, capture: true });
document.addEventListener('pointerdown', (e) => aberta && !aberta.alvo.contains(e.target) && esconder(), {
  passive: true,
  capture: true,
});
export const esconderDica = esconder;

function mostrar({ titulo, linhas }, x, y) {
  caixa.replaceChildren(
    cria('strong', {}, titulo),
    ...linhas.map(([nome, valor, cor]) =>
      cria('div', {}, ...(cor ? [cria('i', { cor })] : []), cria('span', {}, nome), cria('b', {}, valor)),
    ),
  );
  caixa.hidden = false;
  const { offsetWidth: w, offsetHeight: h } = caixa;
  const esquerda = Math.min(innerWidth - w - 8, Math.max(8, x + 14));
  const acima = y - h - 14;
  caixa.style.transform = `translate(${esquerda}px, ${acima < 8 ? y + 18 : acima}px)`;
}

/**
 * Liga a dica a um gráfico. Pode ser chamada de novo quando ele é redesenhado.
 * @param alvo elemento do gráfico
 * @param {object} op
 * @param op.n quantos pontos há
 * @param op.indiceEm (x em pixels dentro do alvo, largura) → índice
 * @param op.xDe (índice, largura) → x em pixels
 * @param op.conteudo índice → { titulo, linhas: [[nome, valor, cor?]] } ou null
 * @param op.marcar índice ou null: desenha ou apaga a marca do ponto
 * @param op.teclado se o gráfico entra na ordem do Tab
 */
export function ligarDica(alvo, { n, indiceEm, xDe, conteudo, marcar = () => {}, teclado = true }) {
  let atual = null;
  const abrir = (i, x, y) => {
    const c = conteudo(i);
    if (!c) return esconder();
    atual = i;
    if (aberta?.alvo !== alvo) esconder();
    aberta = {
      alvo,
      sair: () => {
        atual = null;
        marcar(null);
      },
    };
    marcar(i);
    mostrar(c, x, y);
    return c;
  };
  const seguir = (ev) => {
    const r = alvo.getBoundingClientRect();
    abrir(Math.max(0, Math.min(n - 1, indiceEm(ev.clientX - r.left, r.width))), ev.clientX, ev.clientY);
  };
  alvo.onpointerdown = seguir;
  alvo.onpointermove = seguir;
  // com o dedo, a caixa fica até a pessoa tocar em outro lugar ou rolar a página
  alvo.onpointerleave = (ev) => ev.pointerType !== 'touch' && esconder();

  if (!teclado) return;
  alvo.setAttribute('tabindex', '0');
  // ao tocar em outro gráfico, a caixa já é dele quando este perde o foco
  alvo.onblur = () => aberta?.alvo === alvo && esconder();
  alvo.onkeydown = (ev) => {
    const passo = { ArrowLeft: -1, ArrowRight: 1, PageDown: Math.ceil(n / 10), PageUp: -Math.ceil(n / 10) }[ev.key];
    let i = passo && (atual ?? (passo > 0 ? -1 : n)) + passo;
    if (ev.key === 'Home') i = 0;
    if (ev.key === 'End') i = n - 1;
    if (ev.key === 'Escape') return esconder();
    if (i === undefined) return;
    ev.preventDefault();
    i = Math.max(0, Math.min(n - 1, i));
    const r = alvo.getBoundingClientRect();
    // pula os buracos na direção da tecla
    while (!conteudo(i) && i + Math.sign(passo || 1) >= 0 && i + Math.sign(passo || 1) < n) i += Math.sign(passo || 1);
    const c = abrir(i, r.left + xDe(i, r.width), r.top + r.height / 2);
    if (c) $('falado').textContent = [c.titulo, ...c.linhas.map(([nome, valor]) => `${nome} ${valor}`)].join(', ');
  };
}
