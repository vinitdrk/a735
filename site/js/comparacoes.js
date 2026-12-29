// Duas comparações da seção "Desde 1940": os anos 1940 contra 2040, e os anos de El Niño, neutros e de La Niña.
import { eixoVertical, marcas } from './curvas.js';
import { ligarDica } from './dica.js';
import { comSinal, diferenca, existe, media, numero, plural } from './numeros.js';
import { $, cria, preencherTabela, svg } from './pagina.js';
import { MESES } from './tempo.js';

const graus = (x) => `${numero(x, 1)}\u00a0°C`;
const SEM_BARRA = 44; // espaço à esquerda, o mesmo dos outros gráficos

/* ---------- 1940 e 2040 ---------- */
/** Posições em cada linha de longa.seculo: [anos 1940, últimos 10, meio, baixo, alto da projeção] */
const [ANTES, HOJE, DEPOIS, BAIXO, ALTO] = [0, 1, 2, 3, 4];

export function escreverSeculo({ seculo: S, normal }) {
  const [de, , , , futuro] = S.anos;
  const comum = { med: (normal[0] + normal[1]) / 2, max: normal[0], min: normal[1] };
  const media = (k) => comum.med + S.med[k];
  $('se-p').textContent =
    `De ${de} a ${futuro}, a temperatura média deve subir ${graus(diferenca(media(DEPOIS), media(ANTES)))}: de ${graus(media(ANTES))} para ${graus(media(DEPOIS))}, ` +
    `se o ritmo dos últimos 40 anos continuar. Mais de ${Math.floor(S.med[HOJE] - S.med[ANTES])}\u00a0°C dessa alta já aconteceram.`;
  const linha = (nome, v, texto, conta) => {
    const [menor, maior] = [texto(S[v][BAIXO]), texto(S[v][ALTO])];
    return {
      celulas: [
        nome,
        texto(S[v][ANTES]),
        texto(S[v][HOJE]),
        cria('span', {}, texto(S[v][DEPOIS]), cria('small', {}, `${menor} a ${maior}`)),
        { texto: conta(S[v][DEPOIS], S[v][ANTES]), classe: 'forte' },
      ],
    };
  };
  const temperatura = (nome, v) =>
    linha(
      nome,
      v,
      (x) => numero(comum[v] + x, 1),
      (b, a) => comSinal(diferenca(comum[v] + b, comum[v] + a), 1),
    );
  const contagem = (nome, v) =>
    linha(
      nome,
      v,
      (x) => numero(x, 0),
      (b, a) => comSinal(b - a, 0),
    );
  preencherTabela(
    $('se-t'),
    ['Por ano', `Anos ${de}`, 'Hoje', String(futuro), 'Diferença'],
    [
      temperatura('Média (°C)', 'med'),
      linha(
        'Anomalia (°C)',
        'med',
        (x) => comSinal(x, 2),
        (b, a) => comSinal(b - a, 2),
      ),
      temperatura('Máxima (°C)', 'max'),
      temperatura('Mínima (°C)', 'min'),
      contagem('Dias ≥ 35 °C', 'quentes'),
      contagem('Noites ≤ 10 °C', 'frias'),
      contagem('Chuva (mm)', 'mm'),
    ],
  );
  const entre = (k) => {
    const valores = S.clima.map((m) => m[k]);
    return `de ${comSinal(Math.min(...valores), 1)} a ${comSinal(Math.max(...valores), 1)}`;
  };
  $('se-n').textContent =
    `Os anos ${de} e hoje são médias de 10 anos, porque um ano sozinho varia meio grau para cada lado. O de ${de}, sozinho, teve ${graus(comum.med + S.primeiro)}. ` +
    'A chuva não tem tendência clara, então repete a média recente.' +
    (S.clima
      ? ` Como conferência, ${S.clima.length} modelos de clima do CMIP6, que não usam esta série, dão para 2040 anomalia ${entre(0)}\u00a0°C na média, ${entre(1)} na máxima e ${entre(2)} na mínima.`
      : '') +
    ' Os anos 1940 são a parte menos segura da série.';
}

/** Três linhas, máxima, média e mínima, com os três momentos em cada uma, em anomalia. */
export function desenharSeculo({ seculo: S, normal }) {
  const alvo = $('se-g');
  const [largura, altura] = [alvo.clientWidth, alvo.clientHeight];
  alvo.replaceChildren();
  alvo.setAttribute('role', 'img');
  const linhas = [
    ['Máxima', 'max', normal[0]],
    ['Média', 'med', (normal[0] + normal[1]) / 2],
    ['Mínima', 'min', normal[1]],
  ];
  const emPalavras = linhas.map(
    ([nome, v]) => `${nome}: ${comSinal(S[v][ANTES], 1)}, ${comSinal(S[v][HOJE], 1)} e ${comSinal(S[v][DEPOIS], 1)}`,
  );
  alvo.setAttribute('aria-label', `Anomalia nos anos 1940, hoje e em ${S.anos[4]}, em graus. ${emPalavras.join('. ')}.`);
  if (!largura) return;
  const ESQUERDA = 66;
  const valores = marcas(Math.min(...linhas.map(([, v]) => S[v][ANTES])), Math.max(...linhas.map(([, v]) => S[v][ALTO])), 5);
  const x = (v) => ESQUERDA + ((v - valores[0]) / (valores.at(-1) - valores[0])) * (largura - ESQUERDA - 16);
  const passo = (altura - 38) / linhas.length;
  const y = (i) => 10 + (i + 0.5) * passo;
  for (const v of valores)
    alvo.append(
      svg('line', { x1: x(v), x2: x(v), y1: 10, y2: altura - 28, stroke: v === 0 ? 'var(--suave)' : 'var(--linha)' }),
      svg('text', { x: x(v), y: altura - 8, 'text-anchor': 'middle' }, comSinal(v, Number.isInteger(v) ? 0 : 1)),
    );
  linhas.forEach(([nome, v, comum], i) => {
    const ponto = (k, cor) =>
      svg('circle', { cx: x(S[v][k]), cy: y(i), r: 7, fill: cor, stroke: 'var(--fundo)', 'stroke-width': 2 });
    // o de hoje vai embaixo: em tela estreita, encostaria no de 2040
    const rotulo = (k) =>
      svg(
        'text',
        { x: x(S[v][k]), y: y(i) + (k === HOJE ? 23 : -13), 'text-anchor': 'middle', class: 'forte' },
        `${numero(comum + S[v][k], 1)}°`,
      );
    alvo.append(
      svg('text', { x: 0, y: y(i) + 5 }, nome),
      svg('line', { x1: x(S[v][ANTES]), x2: x(S[v][DEPOIS]), y1: y(i), y2: y(i), stroke: 'var(--suave)', 'stroke-width': 2 }),
      svg('rect', {
        x: x(S[v][BAIXO]),
        y: y(i) - 5,
        width: x(S[v][ALTO]) - x(S[v][BAIXO]),
        height: 10,
        rx: 5,
        fill: 'var(--laranja)',
        opacity: 0.3,
      }),
      ponto(ANTES, 'var(--azul)'),
      ponto(HOJE, 'var(--suave)'),
      ponto(DEPOIS, 'var(--laranja)'),
      ...[ANTES, HOJE, DEPOIS].map(rotulo),
    );
  });
}

/* ---------- El Niño e La Niña ---------- */
const TIPOS = {
  1: 'El Niño fraco',
  2: 'El Niño moderado',
  3: 'El Niño intenso',
  0: 'Neutro',
  '-1': 'La Niña fraca',
  '-2': 'La Niña moderada',
  '-3': 'La Niña intensa',
};
/** Do mais frio ao mais quente no gráfico; na tabela, a ordem de leitura. */
const NO_GRAFICO = [-3, -2, -1, 0, 1, 2, 3];
const NA_TABELA = [1, 2, 3, 0, -1, -2, -3];
const MEDIDAS = {
  med: { nome: 'Temperatura média', unidade: '\u00a0°C', casas: 1, de: (a) => (a.max + a.min) / 2 },
  max: { nome: 'Máxima', unidade: '\u00a0°C', casas: 1, de: (a) => a.max },
  min: { nome: 'Mínima', unidade: '\u00a0°C', casas: 1, de: (a) => a.min },
  mm: { nome: 'Chuva no ano', unidade: '%', casas: 0, de: (a) => a.mm },
  inverno: { nome: 'Chuva de julho a setembro', unidade: '%', casas: 0, de: (a) => a.inverno },
};
let enso = null;

const doTipo = (tipo) => enso.anos.filter((a) => a.tipo === tipo);
const mediaDe = (anos, m) => media(anos.map(MEDIDAS[m].de));
const escrever = (m, x) => comSinal(x, MEDIDAS[m].casas) + MEDIDAS[m].unidade;

export function escreverEnso(longa) {
  enso = longa.enso;
  $('mo-enso').hidden = !enso;
  if (!enso) return;
  if (!$('en-m').options.length)
    $('en-m').append(...Object.entries(MEDIDAS).map(([m, { nome }]) => cria('option', { value: m }, nome)));
  const [nino, nina] = [enso.anos.filter((a) => a.tipo > 0), enso.anos.filter((a) => a.tipo < 0)];
  const lado = (x, mais, menos) => (x >= 0 ? mais : menos);
  const noite = (anos) => {
    const x = mediaDe(anos, 'min');
    return `${graus(Math.abs(x))} mais ${lado(x, 'quentes', 'frias')}`;
  };
  const inverno = (anos) => {
    const x = mediaDe(anos, 'inverno');
    return `${numero(Math.abs(x), 0)}% ${lado(x, 'a mais', 'a menos')}`;
  };
  $('en-p').textContent =
    `O efeito aqui é pequeno. Em ano de El Niño as madrugadas ficam em média ${noite(nino)} que o esperado, e em ano de La Niña, ${noite(nina)}. ` +
    `De julho a setembro chove ${inverno(nino)} que o normal com El Niño e ${inverno(nina)} com La Niña, mas esse sinal é menos seguro. ` +
    'Na máxima e na chuva do ano inteiro, a diferença não se separa do acaso.';
  const a = enso.atual;
  $('en-a').hidden = !a;
  if (a) {
    const ate = MESES[(6 + a.meses - 1) % 12];
    const n = longa.anos[a.ano]?.pluviometros;
    const poucos = n && n < 5 ? `, medida em só ${n} ${plural(n, 'pluviômetro', 'pluviômetros')}` : '';
    $('en-a').textContent =
      `Agora: ${TIPOS[a.tipo]}${a.tipo ? '' : ', nem El Niño nem La Niña'}, com o índice em ${comSinal(enso.indice, 1)}. ` +
      (a.meses >= 2
        ? `De julho a ${ate}, a máxima ficou ${escrever('max', a.max)} e a mínima ${escrever('min', a.min)} contra o esperado, e a chuva, ${escrever('mm', a.mm)} contra o normal${poucos}.`
        : '');
  }
  preencherTabela(
    $('en-t'),
    [
      'Tipo de ano',
      'Anos',
      'Média (°C)',
      'Máxima (°C)',
      'Mínima (°C)',
      'Chuva no ano',
      { texto: 'Chuva de jul a set', classe: 'quebra' },
    ],
    NA_TABELA.map((tipo) => {
      const anos = doTipo(tipo);
      const em = (m) =>
        anos.length ? comSinal(mediaDe(anos, m), MEDIDAS[m].casas) + (MEDIDAS[m].unidade === '%' ? '%' : '') : '–';
      return { celulas: [TIPOS[tipo], String(anos.length), em('med'), em('max'), em('min'), em('mm'), em('inverno')] };
    }),
  );
  $('en-l').replaceChildren(
    ...NA_TABELA.flatMap((tipo) => [
      cria('dt', {}, TIPOS[tipo]),
      cria(
        'dd',
        {},
        doTipo(tipo)
          .map((b) => b.ano)
          .join(', ') || 'nenhum',
      ),
    ]),
  );
}

/** Um ponto por ano, em sete colunas, com a média de cada uma. */
export function desenharEnso() {
  if (!enso) return;
  const m = $('en-m').value;
  const alvo = $('en-g');
  const [largura, altura] = [alvo.clientWidth, alvo.clientHeight];
  alvo.replaceChildren();
  alvo.setAttribute('role', 'img');
  const medias = NO_GRAFICO.map((tipo) => mediaDe(doTipo(tipo), m));
  alvo.setAttribute(
    'aria-label',
    `${MEDIDAS[m].nome} em cada tipo de ano. Médias: ${NO_GRAFICO.map((t, i) => `${TIPOS[t]} ${escrever(m, medias[i])}`).join(', ')}. Use as setas para percorrer os valores.`,
  );
  if (!largura) return;
  const todos = enso.anos.map(MEDIDAS[m].de).filter(existe);
  const y = eixoVertical(alvo, {
    largura,
    altura: altura - 18,
    valores: marcas(Math.min(...todos), Math.max(...todos), 5),
    unidade: MEDIDAS[m].unidade,
  });
  const passo = (largura - SEM_BARRA - 10) / NO_GRAFICO.length;
  const x = (i) => SEM_BARRA + (i + 0.5) * passo;
  const marca = svg('rect', {
    y: 10,
    height: altura - 56,
    width: passo,
    fill: 'var(--tinta)',
    opacity: 0.06,
    visibility: 'hidden',
  });
  alvo.prepend(marca);
  const estreito = largura < 560;
  NO_GRAFICO.forEach((tipo, i) => {
    const anos = doTipo(tipo);
    const cor = tipo > 0 ? 'var(--laranja)' : tipo < 0 ? 'var(--azul)' : 'var(--suave)';
    const abre = Math.min(passo * 0.62, 90);
    anos.forEach((a, k) =>
      alvo.append(
        svg('circle', {
          cx: x(i) + (anos.length > 1 ? (k / (anos.length - 1) - 0.5) * abre : 0),
          cy: y(MEDIDAS[m].de(a)),
          r: estreito ? 3 : 4,
          fill: cor,
          opacity: 0.55,
        }),
      ),
    );
    if (anos.length)
      alvo.append(
        svg('line', {
          x1: x(i) - passo * 0.38,
          x2: x(i) + passo * 0.38,
          y1: y(medias[i]),
          y2: y(medias[i]),
          stroke: 'var(--tinta)',
          'stroke-width': 3,
        }),
      );
    const forca = TIPOS[tipo].split(' ').at(-1);
    alvo.append(
      svg(
        'text',
        { x: x(i), y: altura - 24, 'text-anchor': 'middle' },
        estreito ? `${forca.slice(0, tipo ? 3 : 4)}.` : forca.toLowerCase(),
      ),
    );
  });
  for (const [nome, i] of [
    ['La Niña', 1],
    ['El Niño', 5],
  ])
    alvo.append(svg('text', { x: x(i), y: altura - 5, 'text-anchor': 'middle', class: 'forte' }, nome));
  ligarDica(alvo, {
    n: NO_GRAFICO.length,
    indiceEm: (px) => Math.floor((px - SEM_BARRA) / passo),
    xDe: x,
    marcar: (i) => {
      marca.setAttribute('visibility', i === null ? 'hidden' : 'visible');
      if (i !== null) marca.setAttribute('x', x(i) - passo / 2);
    },
    conteudo: (i) => {
      const anos = [...doTipo(NO_GRAFICO[i])].sort((a, b) => MEDIDAS[m].de(a) - MEDIDAS[m].de(b));
      if (!anos.length) return null;
      const ponta = (a) => `${escrever(m, MEDIDAS[m].de(a))}, ${a.ano}/${String(a.ano + 1).slice(2)}`;
      return {
        titulo: TIPOS[NO_GRAFICO[i]],
        linhas: [
          ['Média', escrever(m, medias[i])],
          ['Anos', String(anos.length)],
          ['Menor', ponta(anos[0])],
          ['Maior', ponta(anos.at(-1))],
        ],
      };
    },
  });
}

$('en-m').onchange = desenharEnso;
