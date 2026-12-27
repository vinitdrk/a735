// Gráfico de linhas em SVG, usado nas três abas.
import { ligarDica } from './dica.js';
import { comSinal, existe, extremos, numero } from './numeros.js';
import { svg } from './pagina.js';

const MARGEM = { esquerda: 44, direita: 10, topo: 10, base: 28 };

/** Marcas redondas que cobrem de a até b: 0, 5, 10… */
export function marcas(a, b, quantas = 5) {
  const fim = a === b ? a + 1 : b;
  const bruto = (fim - a) / quantas;
  const base = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].find((k) => k * base >= bruto) * base;
  const lista = [];
  for (let v = Math.floor(a / passo) * passo; v <= fim + passo * 0.999; v += passo) lista.push(+v.toFixed(6));
  return lista;
}

/** Linhas da grade com os números do eixo. Devolve a função que converte valor em altura. */
export function eixoVertical(g, { largura, altura, valores, unidade = '' }) {
  const [y0, y1] = [valores[0], valores.at(-1)];
  const y = (v) => MARGEM.topo + (1 - (v - y0) / (y1 - y0)) * (altura - MARGEM.topo - MARGEM.base);
  // casas decimais que bastam para escrever todas as marcas sem arredondar (de 2,5 em 2,5 precisa de uma)
  const exatas = (casas) => valores.every((v) => Math.abs(v * 10 ** casas - Math.round(v * 10 ** casas)) < 1e-6);
  const casas = [0, 1, 2].find(exatas) ?? 2;
  const zero = y0 < 0 && y1 > 0;
  valores.forEach((v, i) => {
    const topo = i === valores.length - 1;
    g.append(
      svg('line', {
        x1: MARGEM.esquerda,
        x2: largura - MARGEM.direita,
        y1: y(v),
        y2: y(v),
        stroke: zero && v === 0 ? 'var(--suave)' : 'var(--linha)',
      }),
      svg(
        'text',
        { x: MARGEM.esquerda - 8, y: y(v) + 5, 'text-anchor': 'end' },
        numero(v, casas) + (topo && unidade === '%' ? '%' : ''),
      ),
    );
  });
  return y;
}

/**
 * @param {SVGElement} alvo
 * @param {object} op
 * @param op.n pontos no eixo horizontal
 * @param op.series [{ nome, valores, cor, grossura, tracejada, opaca, pontos, ligada }]; sem nome, a linha é só fundo
 * @param op.rotulos [{ i, texto, linha }] do eixo horizontal
 * @param op.unidade, op.casas dos valores na dica
 * @param op.titulo índice → título da dica
 * @param op.descricao texto para leitores de tela
 * @param op.sinal mostra + e − e inclui o zero
 * @param op.desdeZero começa o eixo no zero
 * @param op.centrado cada ponto no meio da sua faixa (dias), e não na borda (horas)
 */
export function desenharCurvas(alvo, op) {
  const { n, series, rotulos, unidade, casas = 1, titulo, descricao, sinal, desdeZero, centrado } = op;
  const largura = alvo.clientWidth;
  const altura = alvo.clientHeight;
  alvo.replaceChildren();
  alvo.setAttribute('role', 'img');
  alvo.setAttribute('aria-label', `${descricao} Use as setas para percorrer os valores.`);
  if (!largura) return;

  const faixa = series.map((s) => extremos(s.valores)).filter(Boolean);
  if (!faixa.length) {
    alvo.append(svg('text', { x: 0, y: 30 }, 'Sem dados suficientes para este gráfico.'));
    alvo.removeAttribute('tabindex');
    alvo.onpointermove = alvo.onpointerdown = alvo.onkeydown = null;
    return;
  }
  let min = Math.min(...faixa.map((f) => f[0]));
  let max = Math.max(...faixa.map((f) => f[1]));
  if (sinal) [min, max] = [Math.min(min, 0), Math.max(max, 0)];
  if (desdeZero) min = 0;

  const util = largura - MARGEM.esquerda - MARGEM.direita;
  const x = (i, w = largura) => {
    const fracao = centrado ? (i + 0.5) / n : n > 1 ? i / (n - 1) : 0.5;
    return MARGEM.esquerda + fracao * (w - MARGEM.esquerda - MARGEM.direita);
  };
  const y = eixoVertical(alvo, { largura, altura, valores: marcas(min, max), unidade });

  for (const { i, texto, linha } of rotulos) {
    if (linha)
      alvo.append(svg('line', { x1: x(i), x2: x(i), y1: MARGEM.topo, y2: altura - MARGEM.base, stroke: 'var(--linha)' }));
    alvo.append(svg('text', { x: x(i) + (linha ? 4 : 0), y: altura - 8, 'text-anchor': linha ? 'start' : 'middle' }, texto));
  }
  for (const s of series) {
    let caminho = '';
    let continua = false;
    s.valores.forEach((v, i) => {
      if (!existe(v)) {
        if (!s.ligada) continua = false;
        return;
      }
      caminho += `${continua ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
      continua = true;
    });
    alvo.append(
      svg('path', {
        d: caminho,
        fill: 'none',
        stroke: s.cor,
        'stroke-width': s.grossura || 2,
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
        ...(s.tracejada && { 'stroke-dasharray': '5 5' }),
        ...(s.opaca && { opacity: s.opaca }),
      }),
    );
    if (s.pontos)
      s.valores.forEach((v, i) => {
        if (existe(v))
          alvo.append(svg('circle', { cx: x(i), cy: y(v), r: 4, fill: s.cor, stroke: 'var(--fundo)', 'stroke-width': 1.5 }));
      });
  }

  const marca = svg('line', { y1: MARGEM.topo, y2: altura - MARGEM.base, stroke: 'var(--tinta)', visibility: 'hidden' });
  alvo.append(marca);
  const escrever = sinal ? comSinal : numero;
  ligarDica(alvo, {
    n,
    indiceEm: (px) => {
      const f = (px - MARGEM.esquerda) / util;
      return centrado ? Math.floor(f * n) : Math.round(f * (n - 1));
    },
    xDe: x,
    conteudo: (i) => {
      const linhas = series
        .filter((s) => s.nome && existe(s.valores[i]))
        .map((s) => [s.nome, `${escrever(s.valores[i], casas)} ${unidade}`, s.cor]);
      return linhas.length ? { titulo: titulo(i), linhas } : null;
    },
    marcar: (i) => {
      marca.setAttribute('visibility', i === null ? 'hidden' : 'visible');
      if (i !== null) for (const k of ['x1', 'x2']) marca.setAttribute(k, x(i));
    },
  });
}
