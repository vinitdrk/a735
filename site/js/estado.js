// O que a pessoa escolheu ver. Fica guardado no navegador e vai no endereço, para a comparação poder ser enviada por link.
import { SELECIONADOS } from './cores.js';
import { ANTECEDENCIAS, MODELOS, REFERENCIAS, VARIAVEIS } from './config.js';

const CHAVE = 'a735.v2';
export const PERIODOS = ['7', '15', '30', '90', '365', 'tudo', 'datas'];

export const estado = {
  v: 't', // variável
  antes: 0, // dias de antecedência
  periodo: '15', // dias, "tudo" ou "datas"
  de: null, // só com "datas"
  ate: null,
  vies: false, // corrigir viés
  era: true, // completar com ERA5
  escolhidos: null, // linhas do ranking nas curvas, uma por cor; null é lugar vago
  ordem: 'mae', // coluna que ordena a tabela
};

const ehData = (s) => /^\d{4}-\d\d-\d\d$/.test(s || '');
const conhecido = (id) => MODELOS.some((m) => m.id === id) || id in REFERENCIAS;

/** Aceita só valores que ainda fazem sentido: o que foi guardado pode ser de outra versão. */
function aplicar(x) {
  if (x.v in VARIAVEIS) estado.v = x.v;
  if (ANTECEDENCIAS.includes(Number(x.antes)) && x.antes !== null) estado.antes = Number(x.antes);
  if (PERIODOS.includes(x.periodo)) estado.periodo = x.periodo;
  if (ehData(x.de) && ehData(x.ate)) Object.assign(estado, { de: x.de, ate: x.ate });
  if (estado.periodo === 'datas' && !estado.de) estado.periodo = '15';
  if (typeof x.vies === 'boolean') estado.vies = x.vies;
  if (typeof x.era === 'boolean') estado.era = x.era;
  if (Array.isArray(x.escolhidos))
    estado.escolhidos = SELECIONADOS.map((_, i) => (conhecido(x.escolhidos[i]) ? x.escolhidos[i] : null));
  if (typeof x.ordem === 'string') estado.ordem = x.ordem;
}

/** Na versão 1 as preferências tinham outros nomes. */
function daVersao1() {
  const p = JSON.parse(localStorage.getItem('a735.pref') || 'null');
  if (!p) return {};
  localStorage.removeItem('a735.pref');
  return { v: p.v, antes: p.lead, periodo: p.preset === '0' ? '15' : p.preset, vies: p.corr, era: p.era, ordem: p.ord };
}

function guardado() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) || 'null') || daVersao1();
  } catch {
    return {}; // navegador sem armazenamento ou conteúdo estragado
  }
}
function guardar() {
  try {
    // datas escolhidas valem só para a visita: na próxima, o normal é querer ver os últimos dias
    const x = estado.periodo === 'datas' ? { ...estado, periodo: '15', de: null, ate: null } : estado;
    localStorage.setItem(CHAVE, JSON.stringify(x));
  } catch {
    // sem armazenamento, as escolhas valem só para a visita
  }
}

/** "#validacao?v=tmax&antes=1" → ["validacao", URLSearchParams] */
export function lerEndereco() {
  const [vista, busca] = location.hash.slice(1).split('?');
  return [vista || 'validacao', new URLSearchParams(busca)];
}
const ligado = (p, nome) => (p.has(nome) ? p.get(nome) !== '0' : undefined);
export function aplicarEndereco(p) {
  aplicar({
    v: p.get('v'),
    antes: p.get('antes'),
    periodo: p.get('periodo'),
    de: p.get('de'),
    ate: p.get('ate'),
    vies: ligado(p, 'vies'),
    era: ligado(p, 'era'),
  });
}

/** Endereço que reproduz a comparação atual. */
export function endereco() {
  const p = new URLSearchParams({ v: estado.v, antes: estado.antes, periodo: estado.periodo });
  if (estado.periodo === 'datas') {
    p.set('de', estado.de);
    p.set('ate', estado.ate);
  }
  if (estado.vies) p.set('vies', '1');
  if (!estado.era) p.set('era', '0');
  return `#validacao?${p}`;
}

export function mudar(novo) {
  Object.assign(estado, novo);
  guardar();
  if (lerEndereco()[0] === 'validacao') history.replaceState(null, '', endereco());
}

export function iniciarEstado() {
  aplicar(guardado());
  aplicarEndereco(lerEndereco()[1]);
}
