// A previsão em gráfico: máxima e mínima em linhas, com a faixa em volta, e a chance de chuva em barras, embaixo. O desenho é uma
// lista de peças simples, para sair igual na página, em SVG, e na imagem PNG, em canvas.
import { marcas } from './curvas.js';
import { ligarDica } from './dica.js';
import { coresDaPagina } from './imagem.js';
import { existe, extremos, numero } from './numeros.js';
import { svg } from './pagina.js';

const ESQUERDA = 40;
const DIREITA = 6;
const TOPO = 30;
const DATAS = 68; // mm, dia da semana e dia do mês
const AVISO = 23; // cada linha da lista de alertas
const FAIXA = 13; // cada linha de barras de alerta, encostada no gráfico

/** Em que linha fica a barra de cada alerta: na primeira em que não encosta em outra. */
function emFaixas(avisos) {
  const fins = [];
  return avisos.map((a) => {
    const livre = fins.findIndex((fim) => fim < a.de);
    const faixa = livre < 0 ? fins.length : livre;
    fins[faixa] = a.ate;
    return faixa;
  });
}
/** Altura da parte dos alertas, acima do gráfico. */
const altoDos = (avisos) => (avisos.length ? avisos.length * AVISO + 9 + (Math.max(...emFaixas(avisos)) + 1) * FAIXA : 0);
/** Altura do gráfico inteiro. */
const alturaCom = (avisos) => 450 + altoDos(avisos);
const VAO = 34; // entre a temperatura e a chuva
const LETRA = 14;

/**
 * @param dias { semana, dia, max, min, faixaMax, faixaMin, normal: [máx, mín], chance, mm, longe }: longe marca os da estendida
 * @param avisos { titulo, quando, cor, de, ate, falta }: de e ate são posições em dias; falta diz quanto falta para começar
 * @param soma { mm } de chuva em todos os dias da estendida
 * @returns { pecas, x, coluna, topo, base } x: índice → centro da coluna
 */
export function montarGrafico({ dias, avisos, soma }, largura) {
  const altura = alturaCom(avisos);
  const inicio = altoDos(avisos);
  const pecas = [];
  const coluna = (largura - ESQUERDA - DIREITA) / dias.length;
  const x = (i) => ESQUERDA + (i + 0.5) * coluna;
  const chuva = { alto: Math.round((altura - inicio - TOPO - DATAS - VAO) * 0.27), base: altura - DATAS };
  const temperatura = { topo: inicio + TOPO, base: chuva.base - chuva.alto - VAO };
  const texto = (conteudo, px, py, mais) => pecas.push({ tipo: 'texto', texto: conteudo, x: px, y: py, cor: 'suave', ...mais });
  const linha = (pontos, cor, mais) => pecas.push({ tipo: 'linha', pontos, cor, grossura: 1, ...mais });
  // em tela estreita os números dos dias vizinhos se encostariam
  const cabe = (minimo) => Math.ceil(minimo / coluna);

  const primeiroLonge = dias.findIndex((p) => p.longe);
  if (primeiroLonge >= 0) {
    const de = x(primeiroLonge) - coluna / 2;
    pecas.push({ tipo: 'barra', x: de, y: inicio, w: largura - de, h: chuva.base + 22 - inicio, cor: 'painel' });
    texto('pouco confiável', de + 8, inicio + 17, { alinhar: 'left' });
    if (soma) texto(`soma: ${numero(soma.mm, 0)} mm`, (de + largura) / 2, chuva.base + 17, { forte: true });
  }
  // os nomes, um embaixo do outro; as barras, sobre os dias. Cheio, em vigor; vazado, ainda não, como na lista de alertas
  const faixas = emFaixas(avisos);
  avisos.forEach((a, i) => {
    const y = i * AVISO + 15;
    const cor = `aviso-${a.cor}`;
    pecas.push({ tipo: 'bola', x: 6, y: y - 5, r: 5, cor, vazada: a.falta > 0 });
    texto(a.titulo, 18, y, { alinhar: 'left', forte: true });
    texto(a.quando, 18 + larguraDe(a.titulo) + 8, y, { alinhar: 'left' });
    const [de, ate] = [x(a.de) - coluna / 2 + 1.5, x(a.ate) + coluna / 2 - 1.5];
    const topo = avisos.length * AVISO + 9 + faixas[i] * FAIXA;
    pecas.push({ tipo: a.falta ? 'moldura' : 'barra', x: de, y: topo, w: ate - de, h: 9, cor });
  });

  const [menor, maior] = extremos(
    dias.flatMap((p) => [p.max, p.min, ...(p.faixaMax || []), ...(p.faixaMin || []), ...(p.normal || [])]),
  );
  const graus = marcas(menor, maior, 4);
  const [a, b] = [graus[0], graus.at(-1)];
  const y = (v) => temperatura.topo + ((b - v) / (b - a)) * (temperatura.base - temperatura.topo);
  for (const v of graus) {
    linha(
      [
        [ESQUERDA, y(v)],
        [largura, y(v)],
      ],
      'linha',
    );
    texto(`${numero(v, 0)}°`, ESQUERDA - 8, y(v) + 5, { alinhar: 'right' });
  }
  const yChuva = (chance) => chuva.base - (chance / 100) * chuva.alto;
  for (const v of [0, 50, 100]) {
    linha(
      [
        [ESQUERDA, yChuva(v)],
        [largura, yChuva(v)],
      ],
      'linha',
    );
    texto(`${v}%`, ESQUERDA - 8, yChuva(v) + 5, { alinhar: 'right' });
  }
  texto('Chance de chuva', ESQUERDA, chuva.base - chuva.alto - 11, { alinhar: 'left', forte: true });

  for (const [v, faixa, qual, cor] of [
    ['max', 'faixaMax', 0, 'laranja'],
    ['min', 'faixaMin', 1, 'azul'],
  ]) {
    const comFaixa = dias.flatMap((p, i) => (p[faixa] ? [{ i, f: p[faixa] }] : []));
    pecas.push({
      tipo: 'area',
      pontos: [...comFaixa.map(({ i, f }) => [x(i), y(f[1])]), ...comFaixa.reverse().map(({ i, f }) => [x(i), y(f[0])])],
      cor,
      opacidade: 0.2,
    });
    // o normal é o do mês: um degrau na virada
    const degraus = dias.flatMap((p, i) =>
      p.normal
        ? [
            [x(i) - coluna / 2, y(p.normal[qual])],
            [x(i) + coluna / 2, y(p.normal[qual])],
          ]
        : [],
    );
    linha(degraus, 'suave', { grossura: 1.5, tracejada: true });
    linha(
      dias.map((p, i) => [x(i), y(p[v])]),
      cor,
      { grossura: 2.5 },
    );
    const passo = cabe(27);
    dias.forEach((p, i) => {
      pecas.push({ tipo: 'bola', x: x(i), y: y(p[v]), r: 4.5, cor });
      if (i % passo === 0)
        texto(`${numero(p[v], 0)}°`, x(i), y(p[v]) + (v === 'max' ? -11 : 23), {
          forte: true,
          contorno: p.longe ? 'painel' : 'fundo',
        });
    });
  }

  const passoDaChuva = cabe(31);
  const passoDosDias = cabe(27);
  texto('mm', ESQUERDA - 8, chuva.base + 17, { alinhar: 'right' });
  dias.forEach((p, i) => {
    if (existe(p.mm)) texto(p.mm >= 1 || !p.mm ? numero(p.mm, 0) : '<1', x(i), chuva.base + 17, { forte: true });
    if (existe(p.chance)) {
      const w = Math.min(coluna * 0.62, 46);
      const topo = yChuva(p.chance);
      pecas.push({
        tipo: 'barra',
        x: x(i) - w / 2,
        y: topo,
        w,
        h: chuva.base - topo,
        cor: 'azul',
        opacidade: p.longe ? 0.5 : 0.85,
      });
      if (i % passoDaChuva === 0) texto(`${p.chance}%`, x(i), topo - 5, { forte: true, contorno: p.longe ? 'painel' : 'fundo' });
    }
    if (i % passoDosDias === 0) {
      texto(p.semana, x(i), altura - 26);
      texto(String(p.dia), x(i), altura - 7, { forte: true });
    }
  });
  return { pecas, x, coluna, topo: temperatura.topo, base: chuva.base };
}

let regua = null;
function larguraDe(texto) {
  regua ??= document.createElement('canvas').getContext('2d');
  regua.font = `600 ${LETRA}px Condensada, "Arial Narrow", sans-serif`;
  return regua.measureText(texto).width;
}

const LADO = { left: 'start', right: 'end', center: 'middle' };
const emSvg = {
  linha: (p) =>
    svg('polyline', {
      points: p.pontos.map((q) => q.map((v) => v.toFixed(1)).join()).join(' '),
      fill: 'none',
      stroke: `var(--${p.cor})`,
      'stroke-width': p.grossura,
      'stroke-linejoin': 'round',
      ...(p.tracejada && { 'stroke-dasharray': '5 4' }),
    }),
  area: (p) =>
    svg('polygon', {
      points: p.pontos.map((q) => q.map((v) => v.toFixed(1)).join()).join(' '),
      fill: `var(--${p.cor})`,
      opacity: p.opacidade,
    }),
  barra: (p) => svg('rect', { x: p.x, y: p.y, width: p.w, height: p.h, fill: `var(--${p.cor})`, opacity: p.opacidade ?? 1 }),
  moldura: (p) =>
    svg('rect', {
      x: p.x + 1,
      y: p.y + 1,
      width: p.w - 2,
      height: p.h - 2,
      fill: 'none',
      stroke: `var(--${p.cor})`,
      'stroke-width': 2,
    }),
  bola: (p) =>
    svg('circle', {
      cx: p.x,
      cy: p.y,
      r: p.r,
      fill: p.vazada ? 'none' : `var(--${p.cor})`,
      stroke: `var(--${p.vazada ? p.cor : 'fundo'})`,
      'stroke-width': p.vazada ? 2 : 1.5,
    }),
  texto: (p) =>
    svg(
      'text',
      {
        x: p.x,
        y: p.y,
        'text-anchor': LADO[p.alinhar || 'center'],
        class: p.forte ? 'forte' : '',
        ...(p.contorno && { stroke: `var(--${p.contorno})`, 'stroke-width': 3, 'paint-order': 'stroke' }),
      },
      p.texto,
    ),
};

/** @param conteudo índice → o que a dica mostra */
export function desenharNaPagina(alvo, dados, { descricao, conteudo }) {
  const largura = alvo.clientWidth;
  alvo.style.height = `${alturaCom(dados.avisos)}px`;
  alvo.replaceChildren();
  alvo.setAttribute('role', 'img');
  alvo.setAttribute('aria-label', `${descricao} Use as setas para percorrer os valores.`);
  if (!largura) return;
  const { pecas, x, coluna, topo, base } = montarGrafico(dados, largura);
  const marca = svg('line', { y1: topo, y2: base, stroke: 'var(--tinta)', visibility: 'hidden' });
  alvo.append(...pecas.map((p) => emSvg[p.tipo](p)), marca);
  ligarDica(alvo, {
    n: dados.dias.length,
    indiceEm: (px) => Math.floor((px - ESQUERDA) / coluna),
    xDe: x,
    conteudo,
    marcar: (i) => {
      marca.setAttribute('visibility', i === null ? 'hidden' : 'visible');
      if (i !== null) for (const k of ['x1', 'x2']) marca.setAttribute(k, x(i));
    },
  });
}

const naTela = {
  linha(g, p, cor) {
    g.strokeStyle = cor[p.cor];
    g.lineWidth = p.grossura;
    g.lineJoin = 'round';
    g.setLineDash(p.tracejada ? [5, 4] : []);
    g.beginPath();
    p.pontos.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q)));
    g.stroke();
    g.setLineDash([]);
  },
  area(g, p, cor) {
    g.fillStyle = cor[p.cor];
    g.beginPath();
    p.pontos.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q)));
    g.fill();
  },
  barra(g, p, cor) {
    g.fillStyle = cor[p.cor];
    g.fillRect(p.x, p.y, p.w, p.h);
  },
  moldura(g, p, cor) {
    g.strokeStyle = cor[p.cor];
    g.lineWidth = 2;
    g.strokeRect(p.x + 1, p.y + 1, p.w - 2, p.h - 2);
  },
  bola(g, p, cor) {
    g.fillStyle = cor[p.vazada ? 'fundo' : p.cor];
    g.strokeStyle = cor[p.vazada ? p.cor : 'fundo'];
    g.lineWidth = p.vazada ? 2 : 1.5;
    g.beginPath();
    g.arc(p.x, p.y, p.r, 0, 2 * Math.PI);
    g.fill();
    g.stroke();
  },
  texto(g, p, cor) {
    g.font = `${p.forte ? 600 : 500} ${p.tamanho || LETRA}px Condensada, "Arial Narrow", sans-serif`;
    g.textAlign = p.alinhar || 'center';
    if (p.contorno) {
      g.strokeStyle = cor[p.contorno];
      g.lineWidth = 3;
      g.lineJoin = 'round';
      g.strokeText(p.texto, p.x, p.y);
    }
    g.fillStyle = cor[p.forte ? 'tinta' : p.cor];
    g.fillText(p.texto, p.x, p.y);
  },
};

const IMAGEM = { borda: 28, topo: 116, linha: 21, escala: 2 };
/** O gráfico numa imagem PNG, com título, legenda e rodapé, nas cores do tema de agora. */
export async function desenharPng(dados, { titulo, subtitulo, rodape }) {
  await Promise.all(['600 14px Condensada', '500 14px Condensada'].map((f) => document.fonts.load(f)));
  const { borda, topo, linha, escala } = IMAGEM;
  const altura = alturaCom(dados.avisos);
  const largura = Math.max(560, dados.dias.length * 48) + 2 * borda;
  const tela = document.createElement('canvas');
  tela.width = largura * escala;
  tela.height = (topo + altura + 26 + rodape.length * linha + 8) * escala;
  const g = tela.getContext('2d');
  const cor = coresDaPagina();
  g.scale(escala, escala);
  g.fillStyle = cor.fundo;
  g.fillRect(0, 0, largura, tela.height);
  const pintar = (p) => {
    g.globalAlpha = p.opacidade ?? 1;
    naTela[p.tipo](g, p, cor);
    g.globalAlpha = 1;
  };
  const escrever = (texto, x, y, mais) => pintar({ tipo: 'texto', texto, x, y, cor: 'suave', alinhar: 'left', ...mais });
  escrever(titulo, borda, 46, { forte: true, tamanho: 30 });
  escrever(subtitulo, borda, 70, { tamanho: 16 });
  let x = borda;
  for (const [nome, qual, tracejada] of [
    ['máxima', 'laranja'],
    ['mínima', 'azul'],
    ['normal do mês', 'suave', true],
  ]) {
    pintar({
      tipo: 'linha',
      pontos: [
        [x, 93],
        [x + 20, 93],
      ],
      cor: qual,
      grossura: tracejada ? 1.5 : 2.5,
      tracejada,
    });
    escrever(nome, x + 27, 98, { tamanho: 15 });
    x += 27 + g.measureText(nome).width + 20;
  }
  g.save();
  g.translate(borda, topo);
  montarGrafico(dados, largura - 2 * borda).pecas.forEach(pintar);
  g.restore();
  rodape.forEach((texto, i) => escrever(texto, borda, topo + altura + 28 + i * linha));
  return new Promise((certo, errado) => tela.toBlob((blob) => (blob ? certo(blob) : errado(Error('sem imagem'))), 'image/png'));
}
