// Janela dos alertas passados: quando estiveram em vigor, com quanta antecedência saíram e o que a estação mediu.
import { NIVEIS, NOMES, tituloDe } from './avisos.js';
import { carregarAlertas } from './dados.js';
import { existe, numero, plural } from './numeros.js';
import { $, cria } from './pagina.js';
import { MESES, deIso, diaCurto, partes } from './tempo.js';

let dados = null;

const graus = (x) => `${numero(x, 1)}\u00a0°C`;
const milimetros = ({ medido, fonte }) => `${numero(medido, 0)}\u00a0mm${fonte === 'era5' ? ', pelo ERA5' : ''}`;
/** O que foi medido nos dias do alerta. */
const DESFECHO = {
  calor: ({ medido }) => `Máxima medida: ${graus(medido)}.`,
  frio: ({ medido, tarde }) => `Mínima medida: ${graus(medido)}${existe(tarde) ? `; tarde mais fria, ${graus(tarde)}` : ''}.`,
  geada: ({ medido }) => `Mínima medida: ${graus(medido)}.`,
  queda: ({ medido }) => (medido < 0 ? `A máxima caiu ${graus(-medido)} em dois dias.` : 'A máxima não caiu.'),
  subida: ({ medido }) => (medido > 0 ? `A máxima subiu ${graus(medido)} em dois dias.` : 'A máxima não subiu.'),
  chuva: (e) => `Choveu ${milimetros(e)}.`,
  acumulado: (e) => `Choveu ${milimetros(e)}, em ${e.somados} dias.`,
  temporal: ({ medido }) => `Rajada mais forte: ${numero(medido, 0)}\u00a0km/h.`,
  seco: ({ medido }) => `Menor umidade: ${numero(medido, 0)}%.`,
};

function veredito({ certos, conferidos, continua }) {
  if (!conferidos) return 'Sem medição para conferir';
  if (continua) return `Confirmado em ${certos} de ${conferidos} ${plural(conferidos, 'dia', 'dias')} até agora`;
  if (!certos) return 'Não se confirmou';
  if (certos === conferidos) return 'Confirmado';
  return `Confirmado em ${certos} de ${conferidos} dias`;
}
/** Meio certo já conta: um alerta de vários dias raramente acerta todos. */
const confirmou = ({ certos, conferidos }) => certos >= conferidos / 2;

function item(e) {
  const [de, ate] = [deIso(e.de), deIso(e.ate)];
  const quando = e.continua
    ? `desde ${diaCurto(de)}, ainda em vigor`
    : de === ate
      ? diaCurto(de)
      : `${diaCurto(de)} ${ate - de === 1 ? 'e' : 'a'} ${diaCurto(ate)}`;
  const antes = e.antes ? `Saiu ${e.antes} ${plural(e.antes, 'dia', 'dias')} antes` : 'Saiu só no dia';
  return cria(
    'li',
    { className: NIVEIS[e.nivel - 1] },
    cria('strong', {}, tituloDe(e)),
    cria('span', { className: 'quando' }, `${NOMES[e.nivel - 1]} · ${quando}`),
    cria('p', {}, `${veredito(e)}. ${existe(e.medido) ? DESFECHO[e.tipo](e) : ''}`.trim()),
    cria('p', { className: 'suave' }, `${antes}.`),
  );
}

function desenhar() {
  const minimo = Number($('pa-nivel').value);
  const lista = dados.lista.filter((e) => e.nivel >= minimo && tituloDe(e));
  const conferidos = lista.filter((e) => e.conferidos);
  const certos = conferidos.filter(confirmou).length;
  $('pa-p').textContent = lista.length
    ? `${lista.length} ${plural(lista.length, 'alerta', 'alertas')} nos últimos 12 meses` +
      (conferidos.length ? `, ${numero((100 * certos) / conferidos.length, 0)}% confirmados.` : '.')
    : 'Nenhum alerta nos últimos 12 meses.';
  const refeitos = lista.some((e) => e.refeito);
  $('pa-n').hidden = !refeitos;
  $('pa-n').textContent =
    (dados.desde ? `Até ${diaCurto(deIso(dados.desde) - 1).split(' ')[1]}, eles foram refeitos` : 'Eles foram refeitos') +
    ' com as previsões guardadas de cada dia: o site ainda não anotava os que publicava.';

  const meses = new Map();
  for (const e of lista) {
    const { mes, ano } = partes(deIso(e.ate));
    const nome = `${MESES[mes][0].toUpperCase()}${MESES[mes].slice(1)} de ${ano}`;
    if (!meses.has(nome)) meses.set(nome, []);
    meses.get(nome).push(e);
  }
  $('pa-lista').replaceChildren(
    ...[...meses].flatMap(([nome, itens]) => [cria('h3', {}, nome), cria('ul', { className: 'avisos' }, ...itens.map(item))]),
  );
}

export async function abrir() {
  $('passados').showModal();
  try {
    dados = await carregarAlertas();
    if (!dados) throw Error('O robô ainda não publicou esta lista.');
    desenhar();
  } catch (e) {
    $('pa-p').textContent = navigator.onLine
      ? `Não consegui carregar a lista. ${e.message}`
      : 'Sem internet para carregar a lista.';
  }
}

$('pa-nivel').onchange = desenhar;
