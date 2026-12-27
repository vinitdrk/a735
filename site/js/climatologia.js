// Aba Climatologia: o normal de cada mês e como foi o ano escolhido.
import { carregarClimatologia } from './dados.js';
import { desenharCurvas, eixoVertical, marcas } from './curvas.js';
import { ligarDica } from './dica.js';
import { comSinal, existe, media, numero, plural } from './numeros.js';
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
  mostrarAnos();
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
}

function escreverTexto({ fonte, ano, normal, doAno, completo }) {
  const desvios = doAno.flatMap((m, i) => (completo(i) ? [(m[MAX] + m[MIN] - normal[i][MAX] - normal[i][MIN]) / 2] : []));
  const desvio = media(desvios);
  const daEstacao = fonte !== 'era5';
  $('cl-t').textContent = desvios.length
    ? `${ano} ficou ${comUnidade(Math.abs(desvio), 1, '°C')} ${desvio >= 0 ? 'acima' : 'abaixo'} do normal${daEstacao ? ' na A735' : ' no ERA5'}`
    : 'O normal de cada mês em José Bonifácio';
  const quantos = `Média de ${desvios.length} ${plural(desvios.length, 'mês completo', 'meses completos')}`;
  if (!daEstacao) {
    $('cl-p').textContent =
      `${quantos} na reanálise ERA5, comparada com 1991 a 2020. O ERA5 é um ponto de grade ao lado da estação, com dados até ${dataBr(clima.era5.ate)}.`;
    return;
  }
  const soma = (k) => doAno.reduce((s, m) => s + (m?.[k] || 0), 0);
  const [era, eraChuva] = [soma(DIAS_ERA), soma(DIAS_ERA_CHUVA)];
  const completados = [
    [era, 'de temperatura'],
    [eraChuva, 'de chuva'],
  ].flatMap(([n, qual]) => (n ? [`${n} ${plural(n, 'dia', 'dias')} ${qual}`] : []));
  const quente = clima.recordes.filter((r) => existe(r[0])).reduce((x, r) => (r[0] > x[0] ? r : x));
  const frio = clima.recordes.filter((r) => existe(r[2])).reduce((x, r) => (r[2] < x[2] ? r : x));
  $('cl-p').textContent = [
    `${quantos}, comparada com todos os ${fonte === 'completa' ? 'meses' : 'anos medidos na estação'} desde ${dataBr(clima.de)}.`,
    ...(completados.length
      ? [`Onde a A735 não mediu, entra o ERA5 ajustado a ela: em ${ano} são ${completados.join(' e ')}.`]
      : []),
    `Recordes medidos na A735: ${comUnidade(quente[0], 1, '°C')} em ${dataBr(quente[1])} e ${comUnidade(frio[2], 1, '°C')} em ${dataBr(frio[3])}.`,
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

$('cl-fonte').onchange = mostrarAnos;
$('cl-ano').onchange = desenhar;
