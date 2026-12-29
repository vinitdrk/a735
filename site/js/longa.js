// A seção "Desde 1940" da aba Climatologia: cada ano, em anomalia ou no valor, tendência, décadas, eventos, frentes frias e recordes.
import { desenharEnso, desenharSeculo, escreverEnso, escreverSeculo } from './comparacoes.js';
import { carregarLonga } from './dados.js';
import { eixoVertical, marcas } from './curvas.js';
import { ligarDica } from './dica.js';
import { EVENTOS } from './eventos.js';
import { comSinal, existe, media, numero } from './numeros.js';
import { $, cria, preencherTabela, svg } from './pagina.js';
import { MESES } from './tempo.js';

let longa = null;
/** Posições em longa.normal, como o robô escreve. */
const [MAX, MIN, CHUVA] = [0, 1, 2];
const FONTES = { era5: 'ERA5', a735: 'A735', postos: 'pluviômetros da região' };
/** Antes disso o ERA5 tem poucas medições daqui. */
const CONFIAVEL = 1961;

const graus = (x, casas = 1) => `${numero(x, casas)}\u00a0°C`;
const mm = (x) => `${numero(x, 0)}\u00a0mm`;

/**
 * O que o gráfico mostra. normal: valor de referência; sem ele, é uma contagem, que não tem anomalia.
 * acima e abaixo: cor da barra de cada lado do normal; cor: a da linha, quando o gráfico mostra o valor.
 */
const TERMICA = { tipo: 'temperatura', acima: 'var(--laranja)', abaixo: 'var(--azul)', unidade: '°C' };
const VARIAVEIS = {
  med: { nome: 'Temperatura média', curto: 'Média', ...TERMICA, cor: 'var(--suave)', normal: (n) => (n[MAX] + n[MIN]) / 2 },
  max: { nome: 'Máxima', curto: 'Máxima', ...TERMICA, cor: 'var(--laranja)', normal: (n) => n[MAX] },
  min: { nome: 'Mínima', curto: 'Mínima', ...TERMICA, cor: 'var(--azul)', normal: (n) => n[MIN] },
  mm: { nome: 'Chuva', tipo: 'chuva', acima: 'var(--azul)', abaixo: 'var(--laranja)', unidade: 'mm', normal: (n) => n[CHUVA] },
  quentes: { nome: 'Dias de 35 °C ou mais', tipo: 'contagem', acima: 'var(--laranja)', oque: 'dias de 35 °C ou mais' },
  frias: { nome: 'Madrugadas de 10 °C ou menos', tipo: 'contagem', acima: 'var(--azul)', oque: 'madrugadas de 10 °C ou menos' },
  calor: { nome: 'Dias em onda de calor', tipo: 'contagem', acima: 'var(--laranja)', oque: 'dias em onda de calor' },
  frentes: { nome: 'Frentes frias', tipo: 'contagem', acima: 'var(--azul)', oque: 'frentes frias' },
};

export async function abrirLonga() {
  longa = await carregarLonga();
  $('longa').hidden = !longa;
  if (!longa) return;
  if (!$('lg-v').options.length) {
    $('lg-v').append(...Object.entries(VARIAVEIS).map(([v, { nome }]) => cria('option', { value: v }, nome)));
    $('lg-l').append(...Object.entries(LISTAS).map(([l, [nome]]) => cria('option', { value: l }, nome)));
    $('lg-ev').append(...EVENTOS.map(evento));
  }
  desenharPostos();
  const { med } = longa.tendencia;
  $('lg-p').textContent =
    `A temperatura média de José Bonifácio subiu ${graus(med.porDecada, 2)} por década nos últimos 40 anos. ` +
    'A chuva não mostra uma tendência clara. Os anos antigos vêm do ERA5, que reconstitui o tempo passado, e os novos, da estação. ' +
    'Aqui o normal é o de 1991 a 2020, menos quente que o dos anos da estação, usado no resto do site.';
  escreverSeculo(longa);
  escreverEnso(longa);
  desenharDecadas();
  desenharTextoDasFrentes();
  desenharLista();
  desenharLonga();
}

/** Os gráficos, que dependem da largura da tela. */
export function desenharLonga() {
  if (!longa) return;
  desenharAnos();
  desenharSeculo(longa);
  desenharEnso();
  desenharFrentes();
}

/* ---------- ano a ano ---------- */
const inteiros = () => Object.entries(longa.anos).filter(([, A]) => !A.parcial);
const mediaEntre = (v, a, b) =>
  media(
    inteiros()
      .filter(([ano]) => ano >= a && ano <= b)
      .map(([, A]) => A[v]),
  );

/** Mostrar o valor do ano em vez do desvio? Contagens são sempre valor. */
const emValor = () => document.querySelector('#lg-modo input:checked').value === 'valor';

function frase(v, valor) {
  const { tipo, oque, normal } = VARIAVEIS[v];
  const t = longa.tendencia[v];
  if (tipo === 'temperatura') {
    const [ano, meio, baixo, alto] = t.futuro.at(-1);
    const n = normal(longa.normal);
    return (
      `Desde ${t.desde}, ${v === 'med' ? 'a média' : v === 'max' ? 'a máxima' : 'a mínima'} sobe ${graus(t.porDecada, 2)} por década, com margem de ${numero(t.erro, 2)}. ` +
      `Se continuar assim, ${ano} deve ficar em torno de ` +
      (valor
        ? `${graus(n + meio)}, entre ${numero(n + baixo, 1)} e ${numero(n + alto, 1)} em 8 de cada 10 casos. O normal de 1991 a 2020 é ${graus(n)}.`
        : `${graus(meio)} acima do normal de 1991 a 2020, entre ${comSinal(baixo, 1)} e ${comSinal(alto, 1)} em 8 de cada 10 casos.`)
    );
  }
  if (tipo === 'chuva') {
    const n = longa.normal[CHUVA];
    const falta = Math.round((100 * (n - t.media.valor)) / n);
    return (
      `Desde 1940 a chuva vai e volta, sem subir nem descer de forma clara. De ${t.media.desde} para cá choveu ${mm(t.media.valor)} por ano, ` +
      `${Math.abs(falta)}% ${falta > 0 ? 'abaixo' : 'acima'} do normal de 1991 a 2020. A projeção repete essa média: esticar a queda recente errou mais nos testes.`
    );
  }
  const ultimo = +inteiros().at(-1)[0];
  const [antes, agora] = [mediaEntre(v, CONFIAVEL, CONFIAVEL + 9), mediaEntre(v, ultimo - 9, ultimo)];
  return `Eram ${numero(antes, 0)} ${oque} por ano de ${CONFIAVEL} a ${CONFIAVEL + 9}. De ${ultimo - 9} a ${ultimo}, foram ${numero(agora, 0)}.`;
}

function desenharAnos() {
  const v = $('lg-v').value;
  const V = VARIAVEIS[v];
  const { anos } = longa;
  const t = longa.tendencia[v];
  $('lg-modo').hidden = !V.normal;
  const comoValor = !V.normal || emValor();
  /** Temperatura em valor vira linha, com as outras duas junto. O resto são barras. */
  const linhas = comoValor && V.tipo === 'temperatura';
  $('lg-frase').textContent = frase(v, comoValor);
  const chave = (nome, cor, classe = 'barra') => cria('span', {}, cria('i', { cor, className: classe }), nome);
  $('lg-c').replaceChildren(
    ...(linhas
      ? ['max', 'med', 'min'].map((k) => chave(VARIAVEIS[k].curto.toLowerCase(), VARIAVEIS[k].cor, ''))
      : V.tipo === 'chuva'
        ? [chave('pluviômetros da região', V.acima)]
        : [chave('A735', V.acima), chave('ERA5', V.acima, 'barra clara')]),
    ...(linhas ? [chave('ano medido na A735', V.cor, 'ponto')] : []),
    ...(comoValor && V.normal ? [chave('normal', 'var(--suave)', 'tracejada')] : []),
    ...(t ? [chave(v === 'mm' ? 'média recente' : 'tendência', 'var(--tinta)', '')] : []),
    ...(t ? [chave('projeção, em que cabem 8 de cada 10 anos', 'var(--tinta)', 'banda')] : []),
  );

  const alvo = $('lg-anos');
  const [largura, altura] = [alvo.clientWidth, alvo.clientHeight];
  alvo.replaceChildren();
  alvo.setAttribute('role', 'img');
  alvo.setAttribute(
    'aria-label',
    `${V.nome}, ano a ano desde 1940. ${frase(v, comoValor)} Use as setas para percorrer os valores.`,
  );
  if (!largura) return;

  const normalDe = (k) => VARIAVEIS[k].normal?.(longa.normal) ?? 0;
  const normal = normalDe(v);
  /** O que falta somar ao dado para ele virar o que o gráfico mostra: a temperatura vem como desvio, e a chuva, como total. */
  const somar = V.tipo === 'temperatura' ? (comoValor ? normal : 0) : V.tipo === 'chuva' && !comoValor ? -normal : 0;
  const mostrado = (A, k = v, mais = somar) => (existe(A?.[k]) ? A[k] + mais : null);
  const futuro = new Map((t?.futuro || []).map(([ano, ...x]) => [ano, x.map((y) => y + somar)]));
  const [de, ate] = [longa.de, Math.max(...Object.keys(anos).map(Number), ...futuro.keys())];
  const n = ate - de + 1;
  const outras = linhas ? ['max', 'med', 'min'].filter((k) => k !== v) : [];
  const valores = [
    ...(linhas ? [] : [0]),
    ...[v, ...outras].flatMap((k) => Object.values(anos).map((A) => mostrado(A, k, k === v ? somar : normalDe(k)))),
    ...[...futuro.values()].flat(),
  ].filter(existe);
  const y = eixoVertical(alvo, { largura, altura, valores: marcas(Math.min(...valores), Math.max(...valores), 6) });
  const ESQUERDA = 44;
  const passo = (largura - ESQUERDA - 10) / n;
  const x = (ano) => ESQUERDA + (ano - de + 0.5) * passo;

  const cadaQuantos = largura < 520 ? 20 : 10;
  for (let ano = de; ano <= ate; ano += cadaQuantos)
    alvo.append(svg('text', { x: x(ano), y: altura - 8, 'text-anchor': 'middle' }, ano));

  if (futuro.size) {
    const lista = [...futuro];
    const cima = lista.map(([ano, [, , alto]]) => `${x(ano)},${y(alto)}`);
    const baixo = lista.map(([ano, [, menor]]) => `${x(ano)},${y(menor)}`).reverse();
    alvo.append(svg('polygon', { points: [...cima, ...baixo].join(' '), fill: 'var(--tinta)', opacity: 0.13 }));
  }
  const caminho = (pontos) => pontos.map(([ano, valor], i) => `${i ? 'L' : 'M'}${x(ano)} ${y(valor)}`).join('');
  if (linhas) {
    for (const k of [...outras, v]) {
      const pontos = Object.entries(anos).map(([ano, A]) => [+ano, mostrado(A, k, normalDe(k)), A]);
      const cor = VARIAVEIS[k].cor;
      alvo.append(
        svg('path', {
          d: caminho(pontos),
          fill: 'none',
          stroke: cor,
          'stroke-width': k === v ? 2 : 1.25,
          'stroke-linejoin': 'round',
          opacity: k === v ? 1 : 0.6,
        }),
        ...pontos
          .filter(([, , A]) => k === v && A.fonte === 'a735')
          .map(([ano, valor, A]) =>
            svg('circle', {
              cx: x(ano),
              cy: y(valor),
              r: 3.5,
              fill: A.parcial ? 'var(--fundo)' : cor,
              stroke: A.parcial ? cor : 'var(--fundo)',
              'stroke-width': 1.25,
            }),
          ),
      );
    }
  } else {
    const grossura = Math.max(1.5, Math.min(12, passo * 0.72));
    for (const [ano, A] of Object.entries(anos)) {
      const valor = mostrado(A);
      if (!existe(valor)) continue;
      const cheia = V.tipo === 'chuva' ? A.fonteChuva === 'postos' : A.fonte === 'a735';
      alvo.append(
        svg('rect', {
          x: x(+ano) - grossura / 2,
          y: Math.min(y(0), y(valor)),
          width: grossura,
          height: Math.max(0.75, Math.abs(y(valor) - y(0))),
          fill: valor >= 0 ? V.acima : V.abaixo,
          opacity: A.parcial ? 0.35 : cheia ? 1 : 0.55,
        }),
      );
    }
  }
  if (comoValor && V.normal)
    alvo.append(
      svg('line', {
        x1: ESQUERDA,
        x2: largura - 10,
        y1: y(normal),
        y2: y(normal),
        stroke: 'var(--suave)',
        'stroke-width': 1.5,
        'stroke-dasharray': '5 5',
      }),
    );
  if (t) {
    const reta = t.linha
      ? [
          [t.desde, t.linha[0] + somar],
          [t.ate, t.linha[1] + somar],
        ]
      : [
          [t.media.desde, t.media.valor + somar],
          [t.ate, t.media.valor + somar],
        ];
    const traco = { fill: 'none', stroke: 'var(--tinta)', 'stroke-width': 2.25 };
    alvo.append(
      svg('path', { d: caminho(reta), ...traco }),
      svg('path', {
        d: caminho([reta[1], ...[...futuro].map(([ano, [meio]]) => [ano, meio])]),
        ...traco,
        'stroke-dasharray': '5 4',
      }),
    );
  }
  const marca = svg('rect', { y: 10, height: altura - 38, width: Math.max(3, passo), fill: 'var(--tinta)', opacity: 0.1 });
  marca.setAttribute('visibility', 'hidden');
  alvo.prepend(marca);

  const escrever = (valor) =>
    comoValor
      ? V.tipo === 'chuva'
        ? mm(valor)
        : graus(valor)
      : `${comSinal(valor, V.tipo === 'chuva' ? 0 : 1)}\u00a0${V.unidade}`;
  ligarDica(alvo, {
    n,
    indiceEm: (px) => Math.floor((px - ESQUERDA) / passo),
    xDe: (i) => x(de + i),
    marcar: (i) => {
      marca.setAttribute('visibility', i === null ? 'hidden' : 'visible');
      if (i !== null) marca.setAttribute('x', x(de + i) - Math.max(3, passo) / 2);
    },
    conteudo: (i) => {
      const ano = de + i;
      const A = anos[ano];
      const valor = mostrado(A);
      const itens = [];
      if (existe(valor)) {
        const cor = valor >= 0 ? V.acima : V.abaixo;
        if (V.tipo === 'contagem') itens.push([V.nome, numero(valor, 0), cor]);
        else if (linhas) {
          for (const k of ['max', 'med', 'min'])
            itens.push([VARIAVEIS[k].curto, graus(mostrado(A, k, normalDe(k))), VARIAVEIS[k].cor]);
          itens.push([v === 'med' ? 'Desvio da média' : `Desvio da ${V.curto.toLowerCase()}`, `${comSinal(A[v], 1)}\u00a0°C`]);
        } else if (comoValor) {
          itens.push(['Chuva no ano', mm(valor), cor]);
          itens.push(['Desvio', `${comSinal(valor - normal, 0)}\u00a0mm`]);
        } else {
          itens.push(['Desvio', escrever(valor), cor]);
          if (V.tipo === 'chuva') itens.push(['No ano', mm(A.mm)]);
          else if (!A.parcial) itens.push(['No ano', graus(normal + valor)]);
        }
        if (V.tipo === 'chuva') itens.push(['Fonte', A.pluviometros ? `média de ${A.pluviometros} pluviômetros` : FONTES.era5]);
        else itens.push(['Fonte', A.fonte === 'a735' && A.doEra ? `A735, com ${A.doEra} dias do ERA5` : FONTES[A.fonte]]);
        if (A.parcial) itens.push(['Até agora', `${A.parcial} meses`]);
      }
      const f = futuro.get(ano);
      if (f) {
        itens.push(['Projeção', escrever(f[0])]);
        itens.push(['8 de cada 10', `${escrever(f[1])} a ${escrever(f[2])}`]);
      }
      return itens.length ? { titulo: String(ano), linhas: itens } : null;
    },
  });
}

/* ---------- décadas ---------- */
function desenharDecadas() {
  const decadas = new Map();
  for (const [ano, A] of inteiros()) {
    const d = Math.floor(ano / 10) * 10;
    if (!decadas.has(d)) decadas.set(d, []);
    decadas.get(d).push(A);
  }
  const ultimo = inteiros().at(-1)[0];
  const de = (lista, v) => media(lista.map((A) => A[v]).filter(existe));
  preencherTabela(
    $('lg-dec'),
    [
      'Década',
      'Máxima (°C)',
      'Mínima (°C)',
      'Chuva (mm)',
      { texto: 'Dias de 35 °C ou mais', classe: 'quebra' },
      { texto: 'Madrugadas de 10 °C ou menos', classe: 'quebra' },
      { texto: 'Dias em onda de calor', classe: 'quebra' },
      { texto: 'Dias em onda de frio', classe: 'quebra' },
      'Frentes frias',
    ],
    [...decadas].reverse().map(([d, lista]) => ({
      celulas: [
        lista.length < 10 ? `${d} a ${ultimo}` : `Anos ${d}`,
        numero(longa.normal[MAX] + de(lista, 'max'), 1),
        numero(longa.normal[MIN] + de(lista, 'min'), 1),
        numero(de(lista, 'mm'), 0),
        ...['quentes', 'frias', 'calor', 'frio', 'frentes'].map((v) => numero(de(lista, v), 0)),
      ],
    })),
  );
}

/* ---------- pluviômetros ---------- */
function desenharPostos() {
  $('lg-np').textContent = longa.postos.length;
  const ultimo = (ate) => `${MESES[ate.slice(5) - 1].slice(0, 3)}/${ate.slice(0, 4)}`;
  preencherTabela(
    $('lg-pt'),
    ['Pluviômetro', 'Até', 'Desde', 'km'],
    longa.postos.map(([nome, km, de, ate]) => ({ celulas: [nome, ultimo(ate), String(de), numero(km, 0)] })),
  );
}

/* ---------- eventos ---------- */
const evento = ([quando, titulo, texto, fonte, endereco]) =>
  cria(
    'li',
    {},
    cria('span', { className: 'quando' }, quando),
    cria(
      'div',
      {},
      cria('h4', {}, titulo),
      cria('p', {}, `${texto} `, cria('a', { href: endereco, target: '_blank', rel: 'noopener' }, fonte)),
    ),
  );

/* ---------- frentes frias ---------- */
function desenharTextoDasFrentes() {
  const { porMes, de, ate } = longa.frentes;
  const total = porMes.reduce((s, x) => s + x, 0);
  const ordem = porMes.map((x, i) => [x, MESES[i]]).sort(([a], [b]) => b - a);
  $('lg-fp').textContent =
    `Passam umas ${numero(total, 0)} por ano, na média de ${de} a ${ate}. São mais comuns em ${ordem[0][1]} e ${ordem[1][1]} e mais raras em ${ordem.at(-1)[1]}. ` +
    'Conta como frente o dia em que o vento vira de norte para sul, a temperatura média cai 1 °C e a pressão sobe 1 hPa.';
  preencherTabela(
    $('lg-ft'),
    ['Dia', 'Queda da máxima (°C)', 'Máxima (°C)', 'Mínima (°C)'],
    longa.listas.frentes.map((e) => ({
      celulas: [dataBr(e.dia), { texto: valorDe(e, e.valor), classe: 'forte' }, valorDe(e, e.max), valorDe(e, e.min)],
    })),
  );
}

function desenharFrentes() {
  const alvo = $('lg-frentes');
  const [largura, altura] = [alvo.clientWidth, alvo.clientHeight];
  const { porMes } = longa.frentes;
  alvo.replaceChildren();
  alvo.setAttribute('role', 'img');
  alvo.setAttribute('aria-label', 'Frentes frias em cada mês, na média dos anos. Use as setas para percorrer os valores.');
  if (!largura) return;
  const y = eixoVertical(alvo, { largura, altura, valores: marcas(0, Math.max(...porMes), 4) });
  const ESQUERDA = 44;
  const passo = (largura - ESQUERDA - 10) / 12;
  const grossura = Math.min(44, passo * 0.62);
  porMes.forEach((x, i) => {
    const meio = ESQUERDA + (i + 0.5) * passo;
    alvo.append(
      svg('rect', { x: meio - grossura / 2, y: y(x), width: grossura, height: y(0) - y(x), rx: 2, fill: 'var(--azul)' }),
      svg(
        'text',
        { x: meio, y: altura - 8, 'text-anchor': 'middle' },
        largura < 420 ? MESES[i][0].toUpperCase() : MESES[i].slice(0, 3),
      ),
    );
  });
  ligarDica(alvo, {
    n: 12,
    indiceEm: (px) => Math.floor((px - ESQUERDA) / passo),
    xDe: (i) => ESQUERDA + (i + 0.5) * passo,
    conteudo: (i) => ({ titulo: MESES[i], linhas: [['Frentes por ano', numero(porMes[i], 1), 'var(--azul)']] }),
  });
}

/* ---------- recordes ---------- */
const dataBr = (s) => s.split('-').reverse().join('/');
const periodo = ({ de, ate }) => `${dataBr(de).slice(0, de.slice(0, 4) === ate.slice(0, 4) ? 5 : 10)} a ${dataBr(ate)}`;
/** O que vem do ERA5 é estimativa: sem casa decimal e com ≈. */
const valorDe = (e, x) => ((e.estimado ?? e.doEra) ? `≈ ${numero(Math.round(x) || 0, 0)}` : numero(x, 1));
const DIA = ['Dia', (e) => dataBr(e.dia)];
const forte = (titulo, texto) => [titulo, (e) => ({ texto: texto(e), classe: 'forte' })];
const FONTE = ['Fonte', (e) => FONTES[e.fonte]];
const onda = (extremo) => [
  ['Período', periodo],
  forte('Dias', (e) => String(e.dias)),
  [extremo, (e) => valorDe({ estimado: Boolean(e.estimado) }, e.valor)],
  ['Desvio médio', (e) => comSinal(e.desvio, 1)],
  ['Dias do ERA5', (e) => (e.doEra ? String(e.doEra) : '–')],
];
/** nome, nota e colunas [título, item → texto] */
const LISTAS = {
  calor: [
    'Ondas de calor',
    'Máximas em média 5 °C ou mais acima do normal de hoje, com 3 dias ou mais nesse nível.',
    onda('Máxima (°C)'),
  ],
  frio: ['Ondas de frio', 'Mínimas em média 5 °C ou mais abaixo do normal de hoje.', onda('Mínima (°C)')],
  quentes: [
    'Dias mais quentes',
    'Medidos na A735 ou, com ≈, estimados pelo ERA5.',
    [DIA, forte('Máxima (°C)', (e) => valorDe(e, e.valor))],
  ],
  frias: [
    'Madrugadas mais frias',
    'Medidas na A735 ou, com ≈, estimadas pelo ERA5, que nesta ponta pode errar 2 °C ou mais.',
    [DIA, forte('Mínima (°C)', (e) => valorDe(e, e.valor))],
  ],
  chuva: [
    'Maiores chuvas em 1 dia',
    'Média dos pluviômetros a até 45 km, de 1940 a 1997, e o que mais marcou em cada dia.',
    [
      DIA,
      forte('Média (mm)', (e) => numero(e.media, 0)),
      ['Postos', (e) => String(e.postos)],
      ['Maior (mm)', (e) => numero(e.maior, 0)],
      ['Onde', (e) => e.onde],
    ],
  ],
  meses: [
    'Meses mais chuvosos',
    'Total do mês.',
    [
      ['Mês', ({ mes }) => `${MESES[mes.slice(5) - 1]} de ${mes.slice(0, 4)}`],
      forte('Chuva (mm)', (e) => numero(e.valor, 0)),
      FONTE,
    ],
  ],
  chuvosos: [
    'Anos mais chuvosos',
    'Total de janeiro a dezembro.',
    [['Ano', (e) => e.ano], forte('Chuva (mm)', (e) => numero(e.valor, 0)), FONTE],
  ],
  secos: [
    'Anos mais secos',
    'Total de janeiro a dezembro.',
    [['Ano', (e) => e.ano], forte('Chuva (mm)', (e) => numero(e.valor, 0)), FONTE],
  ],
};

function desenharLista() {
  const [, nota, colunas] = LISTAS[$('lg-l').value];
  $('lg-ln').textContent = nota;
  preencherTabela(
    $('lg-lt'),
    colunas.map(([titulo]) => titulo),
    longa.listas[$('lg-l').value].map((e) => ({ celulas: colunas.map(([, celula]) => celula(e)) })),
  );
}

$('lg-v').onchange = $('lg-modo').onchange = desenharAnos;
$('lg-l').onchange = desenharLista;
