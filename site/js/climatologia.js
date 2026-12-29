// Aba Climatologia: o normal de cada mês e como foi o ano escolhido.
import { carregarClimatologia } from './dados.js';
import { desenharCurvas, eixoVertical, marcas } from './curvas.js';
import { ligarDica } from './dica.js';
import { abrirLonga, desenharLonga } from './longa.js';
import { comSinal, diferenca, existe, media, numero, plural } from './numeros.js';
import { $, cria, preencherTabela, svg } from './pagina.js';
import { comUnidade } from './resposta.js';
import { MESES, hoje, mesDe } from './tempo.js';

let clima = null;
const FONTES = {
  completa: 'A735, completada com ERA5',
  medida: 'A735, só medições',
  era5: 'ERA5, 1991 a 2020',
};
/** Dias para um mês contar como completo. O ERA5 não tem buracos, então pode exigir mais. */
const COMPLETO = { completa: 25, medida: 25, era5: 27 };
const [MAX, MIN, CHUVA, DIAS, DIAS_ERA, DIAS_ERA_CHUVA] = [0, 1, 2, 3, 4, 5]; // posições em cada mês, como o robô escreve
const ANOS = 3; // posição em cada normal

export async function abrir() {
  clima = await carregarClimatologia();
  const fontes = Object.keys(FONTES).filter((f) => clima[f]);
  const antes = $('cl-fonte').value;
  $('cl-fonte').replaceChildren(...fontes.map((f) => cria('option', { value: f }, FONTES[f])));
  $('cl-fonte').value = fontes.includes(antes) ? antes : fontes[0];
  $('cl-corpo').hidden = false;
  desenharEpisodios();
  mostrarAnos();
  await abrirLonga();
}

function mostrarAnos() {
  const seletor = $('cl-ano');
  const antes = seletor.value;
  const anos = [...new Set(Object.keys(clima[$('cl-fonte').value].meses).map((m) => m.slice(0, 4)))].sort().reverse();
  seletor.replaceChildren(...anos.map((a) => cria('option', { value: a }, a)));
  seletor.value = anos.includes(antes) ? antes : anos[0];
  desenhar();
}

const dataBr = (s) => s.split('-').reverse().join('/');

export function desenhar() {
  if (!clima || $('v-climatologia').hidden) return;
  const fonte = $('cl-fonte').value;
  const ano = $('cl-ano').value;
  const { normal, meses } = clima[fonte];
  const chave = (i) => `${ano}-${String(i + 1).padStart(2, '0')}`;
  const doAno = MESES.map((_, i) => meses[chave(i)]);
  const completo = (i) => doAno[i]?.[DIAS] >= COMPLETO[fonte] && existe(normal[i][MAX]) && chave(i) < mesDe(hoje());
  const vista = { fonte, ano, normal, doAno, completo };
  escreverTexto(vista);
  desenharTemperatura(vista);
  desenharChuva(vista);
  desenharTabela(vista);
  desenharLonga();
}

/** Diferença menor que isto não distingue um ano do normal: o próprio normal muda mais que isso conforme os anos que entram. */
const PERTO = 0.2;
/** De que anos é feito o normal de cada fonte: é o que muda o desvio quando se troca de fonte. */
const DO_NORMAL = {
  completa: (de) => `de todos os meses desde ${de}, com o ERA5 onde a estação não mediu`,
  medida: (de) => `só dos meses que a estação mediu desde ${de}`,
  era5: () => 'do ERA5 de 1991 a 2020',
};

function escreverTexto({ fonte, ano, normal, doAno, completo }) {
  const meses = MESES.flatMap((_, i) => (completo(i) ? [[doAno[i], normal[i]]] : []));
  const deQuem = fonte === 'era5' ? 'no ERA5' : 'na A735';
  if (!meses.length) {
    $('cl-t').textContent = 'O normal de cada mês em José Bonifácio';
    $('cl-p').textContent = '';
    return;
  }
  const mediaDe = (k) => media(meses.map((par) => (par[k][MAX] + par[k][MIN]) / 2));
  const [doPeriodo, comum] = [mediaDe(0), mediaDe(1)];
  const desvio = diferenca(doPeriodo, comum);
  const lado = `${comUnidade(Math.abs(desvio), 1, '°C')} ${desvio >= 0 ? 'acima' : 'abaixo'} do normal`;
  const verbo = ano === mesDe(hoje()).slice(0, 4) ? 'está' : 'ficou';
  $('cl-t').textContent = `${ano} ${verbo} ${Math.abs(desvio) <= PERTO ? 'perto do normal' : lado} ${deQuem}`;
  const soma = (k) => doAno.reduce((s, m) => s + (m?.[k] || 0), 0);
  const completados = [
    [soma(DIAS_ERA), 'de temperatura'],
    [soma(DIAS_ERA_CHUVA), 'de chuva'],
  ].flatMap(([n, qual]) => (n ? [`${n} ${plural(n, 'dia', 'dias')} ${qual}`] : []));
  $('cl-p').textContent = [
    `Média de ${comUnidade(doPeriodo, 1, '°C')} em ${meses.length} ${plural(meses.length, 'mês completo', 'meses completos')}, contra ${comUnidade(comum, 1, '°C')} no normal ${plural(meses.length, 'desse mês', 'desses meses')}.`,
    `O normal é a média ${DO_NORMAL[fonte](dataBr(clima.de))}.`,
    ...(fonte !== 'era5' && completados.length ? [`Em ${ano}, o ERA5 completa ${completados.join(' e ')}.`] : []),
    ...(fonte === 'era5' ? [`Dados até ${dataBr(clima.era5.ate)}.`] : []),
  ].join(' ');
}

const nomes = (alvo) => MESES.map((m) => (alvo.clientWidth < 420 ? m[0].toUpperCase() : m.slice(0, 3)));
const chaveta = (nome, cor, classe = '') => cria('span', {}, cria('i', { cor, className: classe }), nome);

function desenharTemperatura({ ano, normal, doAno }) {
  $('cl-tc').replaceChildren(
    chaveta('Normal', 'var(--suave)', 'tracejada'),
    chaveta(`Máxima de ${ano}`, 'var(--laranja)'),
    chaveta(`Mínima de ${ano}`, 'var(--azul)'),
  );
  const alvo = $('cl-temp');
  desenharCurvas(alvo, {
    n: 12,
    centrado: true,
    unidade: '°C',
    rotulos: nomes(alvo).map((texto, i) => ({ i, texto })),
    titulo: (i) => `${MESES[i]} de ${ano}`,
    descricao: `Máxima e mínima médias de cada mês de ${ano}, com o normal.`,
    series: [
      { nome: 'Máxima normal', valores: normal.map((n) => n[MAX]), cor: 'var(--suave)', tracejada: true },
      { nome: 'Mínima normal', valores: normal.map((n) => n[MIN]), cor: 'var(--suave)', tracejada: true },
      { nome: 'Máxima', valores: doAno.map((m) => m?.[MAX]), cor: 'var(--laranja)', pontos: true },
      { nome: 'Mínima', valores: doAno.map((m) => m?.[MIN]), cor: 'var(--azul)', pontos: true },
    ],
  });
}

function desenharChuva({ fonte, ano, normal, doAno }) {
  const temChuva = doAno.some((m) => existe(m?.[CHUVA]));
  const doEra = fonte === 'completa' ? doAno.reduce((s, m) => s + (m?.[DIAS_ERA_CHUVA] || 0), 0) : 0;
  $('cl-cc').replaceChildren(
    chaveta('Normal', 'var(--barra-normal)', 'barra'),
    chaveta(
      temChuva ? (doEra ? `${ano}, ${doEra} ${plural(doEra, 'dia', 'dias')} do ERA5` : ano) : `${ano}: sem chuva medida`,
      'var(--azul)',
      'barra',
    ),
  );
  const alvo = $('cl-chuva');
  const [largura, altura] = [alvo.clientWidth, alvo.clientHeight];
  alvo.replaceChildren();
  alvo.setAttribute('role', 'img');
  alvo.setAttribute('aria-label', `Chuva de cada mês de ${ano}, com o normal. Use as setas para percorrer os valores.`);
  if (!largura) return;
  const maior = Math.max(...normal.map((n) => n[CHUVA] || 0), ...doAno.map((m) => m?.[CHUVA] || 0));
  const y = eixoVertical(alvo, { largura, altura, valores: marcas(0, maior, 4) });
  const ESQUERDA = 44;
  const passo = (largura - ESQUERDA - 10) / 12;
  const barra = Math.min(22, passo * 0.36);
  nomes(alvo).forEach((nome, i) => {
    const meio = ESQUERDA + (i + 0.5) * passo;
    [
      [normal[i][CHUVA], 'var(--barra-normal)', meio - barra - 1],
      [doAno[i]?.[CHUVA], 'var(--azul)', meio + 1],
    ].forEach(([mm, cor, x]) => {
      if (existe(mm))
        alvo.append(svg('rect', { x, y: y(mm), width: barra, height: Math.max(0, y(0) - y(mm)), rx: 2, fill: cor }));
    });
    alvo.append(svg('text', { x: meio, y: altura - 8, 'text-anchor': 'middle' }, nome));
  });
  const mm = (x) => (existe(x) ? `${numero(x, 0)} mm` : '–');
  ligarDica(alvo, {
    n: 12,
    indiceEm: (px) => Math.floor((px - ESQUERDA) / passo),
    xDe: (i) => ESQUERDA + (i + 0.5) * passo,
    conteudo: (i) => ({
      titulo: `${MESES[i]} de ${ano}`,
      linhas: [
        ['Chuva no mês', mm(doAno[i]?.[CHUVA]), 'var(--azul)'],
        ['Normal', mm(normal[i][CHUVA]), 'var(--barra-normal)'],
      ],
    }),
  });
}

function desenharTabela({ fonte, normal, doAno, completo }) {
  const daEstacao = fonte !== 'era5';
  const recorde = (valor, data) => (existe(valor) ? `${numero(valor, 1)} (${dataBr(data)})` : '–');
  preencherTabela(
    $('cl-tab'),
    [
      'Mês',
      'Máxima (°C)',
      'Desvio',
      'Mínima (°C)',
      'Desvio',
      'Chuva (mm)',
      'Desvio',
      ...(fonte === 'completa' ? ['Dias do ERA5', 'Na chuva'] : []),
      ...(daEstacao ? ['Recorde de máxima', 'Recorde de mínima', 'Anos na média'] : []),
    ],
    MESES.map((nome, i) => {
      const m = doAno[i];
      const parcial = m && !completo(i);
      const par = (k, casas) => {
        const comparavel = existe(m?.[k]) && existe(normal[i][k]) && !(parcial && k === CHUVA); // chuva é soma: mês pela metade não se compara
        return [numero(m?.[k], casas), comparavel ? comSinal(m[k] - normal[i][k], casas) : '–'];
      };
      const r = clima.recordes[i];
      return {
        celulas: [
          nome + (parcial ? ' (parcial)' : ''),
          ...par(MAX, 1),
          ...par(MIN, 1),
          ...par(CHUVA, 0),
          ...(fonte === 'completa' ? [m ? String(m[DIAS_ERA]) : '–', m ? String(m[DIAS_ERA_CHUVA]) : '–'] : []),
          ...(daEstacao ? [recorde(r[0], r[1]), recorde(r[2], r[3]), String(normal[i][ANOS])] : []),
        ],
      };
    }),
  );
}

/* ---------- extremos e episódios ---------- */
const semAno = (s) => dataBr(s).slice(0, 5);
const periodo = ({ de, ate }) => `${de.slice(0, 4) === ate.slice(0, 4) ? semAno(de) : dataBr(de)} a ${dataBr(ate)}`;
const PERIODO = ['Período', (e) => (e.emCurso ? `desde ${dataBr(e.de)}` : periodo(e))];
const DIA = ['Dia', (e) => dataBr(e.dia)];
const DURACAO = ['Dias', (e) => String(e.dias)];
const DO_ERA = ['Dias do ERA5', (e) => (e.doEra ? String(e.doEra) : '–')];
const HORA = ['Hora', (e) => `${e.hora}h`];
const doValor = (titulo, casas = 1) => [titulo, (e) => ({ texto: numero(e.valor, casas), classe: 'forte' })];
const doDesvio = (titulo) => [titulo, (e) => comSinal(e.desvio, 1)];
/** O que vem do ERA5 é estimativa: sem casa decimal e com ≈. */
const picoDaOnda = (e) => ({ texto: e.estimado ? `≈ ${numero(e.valor, 0)}` : numero(e.valor, 1), classe: 'forte' });
const onda = (extremo) => [
  PERIODO,
  DURACAO,
  [extremo, picoDaOnda],
  ['Em', (e) => semAno(e.quando)],
  doDesvio('Desvio médio'),
  DO_ERA,
];

/** nome, nota e colunas [título, episódio → texto] de cada lista */
const LISTAS = {
  calor: [
    'Ondas de calor',
    'Máximas em média 5 °C ou mais acima do normal, com 3 dias ou mais nesse nível.',
    onda('Máxima (°C)'),
  ],
  frio: ['Ondas de frio', 'Mínimas em média 5 °C ou mais abaixo do normal, com 3 dias ou mais nesse nível.', onda('Mínima (°C)')],
  quentes: ['Dias mais quentes', 'Maiores máximas medidas na A735.', [DIA, doValor('Máxima (°C)'), doDesvio('Desvio')]],
  frias: [
    'Madrugadas mais frias',
    'Menores mínimas medidas. Abaixo de 4 °C já pode ter geado.',
    [DIA, doValor('Mínima (°C)'), doDesvio('Desvio')],
  ],
  tardes: ['Tardes mais frias', 'Dias em que a máxima menos subiu.', [DIA, doValor('Máxima (°C)'), doDesvio('Desvio')]],
  chuva: [
    'Maiores chuvas em 1 dia',
    'Só o que o pluviômetro mediu. Ele está parado desde o começo de 2026.',
    [DIA, doValor('Chuva (mm)', 0)],
  ],
  chuva5: [
    'Maiores chuvas em 5 dias',
    'Só o que o pluviômetro mediu. Ele está parado desde o começo de 2026.',
    [PERIODO, doValor('Chuva (mm)', 0)],
  ],
  estiagem: ['Estiagens', 'Mais dias seguidos sem chuva de 1 mm.', [PERIODO, DURACAO, DO_ERA]],
  rajada: ['Rajadas mais fortes', 'Rajadas medidas na A735.', [DIA, HORA, doValor('Rajada (km/h)', 0)]],
  seco: ['Ar mais seco', 'Menor umidade do dia, sem os períodos em que o sensor falhou.', [DIA, HORA, doValor('Umidade (%)', 0)]],
};

function desenharEpisodios() {
  const { episodios } = clima;
  const tipos = Object.keys(LISTAS).filter((t) => episodios?.[t]?.length);
  $('mo-extremos').hidden = !tipos.length;
  if (!tipos.length) return;
  const seletor = $('cl-ep');
  const antes = seletor.value;
  seletor.replaceChildren(...tipos.map((t) => cria('option', { value: t }, LISTAS[t][0])));
  seletor.value = tipos.includes(antes) ? antes : tipos[0];
  const [, nota, colunas] = LISTAS[seletor.value];
  $('cl-en').textContent = nota;
  preencherTabela(
    $('cl-eps'),
    colunas.map(([titulo]) => titulo),
    episodios[seletor.value].map((e) => ({ celulas: colunas.map(([, celula]) => celula(e)) })),
  );
}

$('cl-ep').onchange = desenharEpisodios;
$('cl-fonte').onchange = mostrarAnos;
$('cl-ano').onchange = desenhar;
