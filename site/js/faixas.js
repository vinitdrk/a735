// As faixas de erro: uma linha por modelo, com a cor dizendo quanto e para que lado ele errou em cada momento.
import { corDe, corDoErro, escuro, gradiente, SELECIONADOS } from './cores.js';
import { ligarDica } from './dica.js';
import { comSinal, existe, extremos, numero } from './numeros.js';
import { $, cria } from './pagina.js';

const FONTE = 'Condensada, "Condensada reserva", sans-serif';
let pinturas = []; // uma função por canvas, para repintar quando a largura ou o tema mudam

function preparar(canvas) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const k = devicePixelRatio || 1;
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  const g = canvas.getContext('2d');
  g.scale(k, k);
  return { g, w, h };
}

/** Faixa de um modelo. Se há mais horas que pixels, cada pixel mostra a média do trecho dele. */
function pintarErro(canvas, { c, eixo, O, corFuturo }, P) {
  const { g, w, h } = preparar(canvas);
  const { n } = eixo;
  if (!w) return;
  const passo = w / n;
  if (n > w) {
    for (let x = 0; x < w; x++) {
      const a = Math.floor((x * n) / w);
      const b = Math.max(Math.floor(((x + 1) * n) / w), a + 1);
      let soma = 0;
      let k = 0;
      let futuro = false;
      for (let i = a; i < b; i++) {
        if (!existe(P[i])) continue;
        if (existe(O[i])) {
          soma += P[i] - O[i];
          k++;
        } else futuro = true;
      }
      if (!k && !futuro) continue;
      g.fillStyle = k ? corDoErro(soma / k, c.escala).cor : corFuturo;
      g.fillRect(x, 0, 1, h);
    }
    return;
  }
  g.font = `600 15px ${FONTE}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < n; i++) {
    if (!existe(P[i])) continue;
    const x0 = Math.round(i * passo);
    const x1 = Math.round((i + 1) * passo);
    const { cor, texto } = existe(O[i])
      ? corDoErro(P[i] - O[i], c.escala)
      : { cor: corFuturo, texto: escuro() ? '#fff' : '#15181b' };
    // um vão entre os dias ajuda a contar
    const vao = c.dia ? (passo > 12 ? 2 : 0) : eixo.fimDoDia(i) && passo * 24 > 16 ? 1 : 0;
    g.fillStyle = cor;
    g.fillRect(x0, 0, x1 - x0 - vao, h);
    if (c.dia && passo >= 34) {
      g.fillStyle = texto;
      g.fillText(numero(P[i], c.casas), (x0 + x1 - vao) / 2, h / 2 + 1);
    }
  }
}

/** Primeira linha: o que foi medido, com as datas em cima. */
function pintarMedido(canvas, { c, eixo, O, doEra }) {
  const { g, w, h } = preparar(canvas);
  if (!w) return;
  const { n, dias } = eixo;
  const TOPO = 20;
  const x = (i) => ((i + 0.5) * w) / n;
  const tinta = corDe('tinta');
  const suave = corDe('suave');

  g.font = `500 14px ${FONTE}`;
  g.textBaseline = 'top';
  const porDia = w / dias;
  const passo = Math.max(1, Math.ceil((c.dia ? 38 : 52) / porDia));
  const primeiro = c.dia ? Math.max(0, Math.ceil((17 - porDia / 2) / porDia)) : 0;
  for (let d = primeiro; d < dias; d += passo) {
    const X = d * porDia;
    if (X > 0 && X > w - (c.dia ? 18 : 42)) break;
    g.fillStyle = suave;
    if (!c.dia) {
      g.globalAlpha = 0.35;
      g.fillRect(X, 0, 1, h);
      g.globalAlpha = 1;
    }
    g.textAlign = c.dia ? 'center' : 'left';
    g.fillText(eixo.rotuloDoDia(d, porDia * passo > 70 && !c.dia), c.dia ? X + porDia / 2 : X + 5, 0);
  }

  const faixa = extremos(O);
  if (!faixa) return; // dias futuros: só as datas
  const [min, max] = faixa[0] === faixa[1] ? [faixa[0], faixa[0] + 1] : faixa;
  const y = (v) => h - 5 - ((v - min) / (max - min)) * (h - TOPO - 12);

  if (c.dia && w / n >= 34) {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    O.forEach((v, i) => {
      if (!existe(v)) return;
      g.fillStyle = doEra[i] ? suave : tinta;
      g.font = `${doEra[i] ? 'italic 500' : '600'} 17px ${FONTE}`;
      g.fillText(numero(v, c.casas), x(i) - 1, h / 2 + 12);
    });
    return;
  }
  // primeiro o trecho do ERA5, tracejado, emendado nos vizinhos medidos; depois o medido, por cima
  g.lineJoin = 'round';
  for (const era of [1, 0]) {
    g.lineWidth = era ? 1.5 : 2;
    g.strokeStyle = era ? suave : tinta;
    g.setLineDash(era && w / n > 2 ? [4, 3] : []);
    g.beginPath();
    let aberta = false;
    for (let i = 0; i < n; i++) {
      if (!existe(O[i]) || doEra[i] !== era) {
        if (aberta && era && existe(O[i])) g.lineTo(x(i), y(O[i]));
        aberta = false;
        continue;
      }
      if (!aberta && era && i && existe(O[i - 1])) {
        g.moveTo(x(i - 1), y(O[i - 1]));
        aberta = true;
      }
      if (aberta) g.lineTo(x(i), y(O[i]));
      else g.moveTo(x(i), y(O[i]));
      aberta = true;
    }
    g.stroke();
  }
}

export function repintarFaixas() {
  pinturas.forEach((f) => f());
  $('rampa').style.background = gradiente();
}

export function marcarEscolhidos(escolhidos) {
  for (const botao of $('faixas').querySelectorAll('button')) {
    const k = escolhidos.indexOf(botao.dataset.id);
    botao.setAttribute('aria-pressed', String(k >= 0));
    const ponto = botao.firstElementChild;
    ponto.style.background = ponto.style.borderColor = k >= 0 ? SELECIONADOS[k] : '';
  }
}

/**
 * @param op.c variável; op.eixo descreve o eixo do tempo; op.O medido; op.doEra o que veio do ERA5
 * @param op.linhas do ranking; op.ausente { nome, origem, porque } de um modelo sem dados
 * @param op.aoEscolher (id) → liga ou desliga o modelo nas curvas
 */
export function desenharFaixas(op) {
  const { c, eixo, O, doEra, linhas, ausente, escolhidos, aoEscolher } = op;
  const alvo = $('faixas');
  const focado = document.activeElement?.closest?.('#faixas button')?.dataset.id;
  const casasDoErro = c.escala <= 6 ? 2 : 1;
  const medidoComo = (i) => (doEra[i] ? 'ERA5 ajustado' : 'Medido');
  const naUnidade = (x) => `${numero(x, c.casas)} ${c.unidade}`;
  const comDica = (canvas, conteudo) =>
    ligarDica(canvas, {
      n: eixo.n,
      teclado: false,
      indiceEm: (px, w) => Math.floor((px / w) * eixo.n),
      xDe: (i, w) => ((i + 0.5) / eixo.n) * w,
      conteudo,
    });
  pinturas = [];

  const c0 = cria('canvas', { role: 'img', 'aria-label': 'Valores medidos na estação' });
  comDica(c0, (i) => existe(O[i]) && { titulo: eixo.titulo(i), linhas: [[medidoComo(i), naUnidade(O[i])]] });
  pinturas.push(() => pintarMedido(c0, op));
  const novas = [
    cria(
      'div',
      { className: 'faixa medido' },
      cria('div', { className: 'nome' }, 'Medido na A735', cria('small', {}, c.dia ? `${c.nome}, ${c.unidade}` : c.unidade)),
      c0,
    ),
  ];

  for (const { modelo, P, parcial, q, q0 } of linhas) {
    let detalhe = modelo.origem;
    if (q0) detalhe = `sem correção: ${numero(q0.mae, 2)}`;
    else if (parcial) detalhe = 'amostra parcial';
    const botao = cria(
      'button',
      { type: 'button' },
      cria('i', { className: 'ponto' }),
      cria('span', { className: 'nome' }, modelo.nome, cria('small', {}, detalhe)),
      cria('span', { className: 'valor' }, numero(q.mae, casasDoErro)),
    );
    botao.dataset.id = modelo.id;
    botao.onclick = () => aoEscolher(modelo.id);
    const canvas = cria('canvas', {
      role: 'img',
      'aria-label': `${modelo.nome}: erro médio ${numero(q.mae, casasDoErro)} ${c.unidade}, viés ${comSinal(q.vies, casasDoErro)}`,
    });
    // com o mouse, clicar na faixa também escolhe o modelo; com o dedo, o toque mostra o valor
    canvas.onclick = (ev) => ev.pointerType !== 'touch' && aoEscolher(modelo.id);
    comDica(canvas, (i) => {
      if (!existe(P[i]) && !existe(O[i])) return null;
      const erro = existe(P[i]) && existe(O[i]) ? `${comSinal(P[i] - O[i], c.casas)} ${c.unidade}` : '–';
      return {
        titulo: eixo.titulo(i),
        linhas: [
          [modelo.nome, naUnidade(P[i])],
          [medidoComo(i), naUnidade(O[i])],
          ['Erro', erro],
        ],
      };
    });
    pinturas.push(() => pintarErro(canvas, { ...op, corFuturo: escuro() ? '#343a3f' : '#d6dadd' }, P));
    novas.push(cria('div', { className: `faixa${modelo.referencia ? ' referencia' : ''}` }, botao, canvas));
  }
  if (ausente)
    novas.push(
      cria(
        'div',
        { className: 'faixa falta' },
        cria('div', { className: 'nome' }, ausente.nome, cria('small', {}, ausente.origem)),
        cria('p', {}, ausente.porque),
      ),
    );

  alvo.replaceChildren(...novas);
  marcarEscolhidos(escolhidos);
  repintarFaixas();
  if (focado) alvo.querySelector(`button[data-id="${focado}"]`)?.focus({ preventScroll: true });

  $('rampa-a').textContent = `previu ${c.escala} ${c.unidade} a menos`;
  $('rampa-b').textContent = `${c.escala} ${c.unidade} a mais`;
  $('leg-era').hidden = !doEra.some((x, i) => x && existe(O[i]));
  $('leg-futuro').hidden = !linhas.some((l) => !l.modelo.referencia && l.P.some((p, i) => existe(p) && !existe(O[i])));
}
