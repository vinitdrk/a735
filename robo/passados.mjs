// Alertas passados: os que estiveram em vigor no último ano, com quantos dias antes saíram e o que a estação mediu.
// Cada rodada anota os alertas que publica em dados/alertas.json. Dia sem anotação é refeito com a previsão guardada daquele dia.
import { writeFile } from 'node:fs/promises';
import { diferenca, existe } from '../site/js/numeros.js';
import { deIso, iso } from '../site/js/tempo.js';
import { REGRAS, SOMOU, SOMOU_NO_ERA, TREGUA, avisos } from './avisos.mjs';
import { lerJson } from './util.mjs';

const LIVRO = 'dados/alertas.json';
const DIAS = 365;
const MAIOR_ANTECEDENCIA = 7;

/** A chuva de um dia pode virar chuva acumulada na rodada seguinte: é o mesmo alerta. */
const familia = (tipo) => (tipo === 'acumulado' ? 'chuva' : tipo);
const essencial = ({ tipo, nivel, de, ate, dias, depois }) => ({
  tipo,
  nivel,
  de,
  ate,
  ...(dias && { dias }),
  ...(depois && { depois }),
});

/** O que já estava em vigor hoje continua anotado, mesmo que a rodada seguinte tire. Vale o maior nível do dia. */
function juntar(antes, agora) {
  const lista = agora.map((a) => ({ ...a }));
  for (const velho of antes.filter((a) => a.de === 0)) {
    const mesmo = lista.find((a) => a.de === 0 && familia(a.tipo) === familia(velho.tipo));
    if (!mesmo) lista.push(velho);
    else if (velho.nivel > mesmo.nivel) mesmo.nivel = velho.nivel;
  }
  return lista;
}

/** Anota os alertas de agora e completa os dias que faltam. @returns {Map} dia → { a: alertas, r: 1 se foi refeito } */
async function anotar({ hoje, nd, passado, real, agora }) {
  const livro = new Map(Object.entries(await lerJson(LIVRO, {})).map(([dia, x]) => [deIso(dia), x]));
  const refazer = (u) => avisos({ dia: (k) => passado(u, k), passado, real, nd: u, medir: false }).map(essencial);
  for (let dia = hoje - DIAS - MAIOR_ANTECEDENCIA; dia < hoje; dia++)
    if (!livro.has(dia)) livro.set(dia, { r: 1, a: refazer(nd - (hoje - dia)) });
  if (agora) livro.set(hoje, { a: juntar(livro.get(hoje)?.a || [], agora.map(essencial)) });
  const ordem = [...livro].sort(([a], [b]) => a - b);
  await writeFile(LIVRO, `{\n${ordem.map(([dia, x]) => `"${iso(dia)}":${JSON.stringify(x)}`).join(',\n')}\n}\n`);
  return new Map(ordem);
}

const maior = (lista) => (lista.length ? Math.max(...lista) : null);
const menor = (lista) => (lista.length ? Math.min(...lista) : null);
const umaCasa = (x) => (existe(x) ? +x.toFixed(1) : null);

/** O que a estação mediu nos dias do alerta: o valor que interessa em cada tipo. */
const MEDIDO = {
  calor: (r, dias) => maior(dias.map((d) => r.max[d]).filter(existe)),
  frio: (r, dias) => menor(dias.map((d) => r.min[d]).filter(existe)),
  geada: (r, dias) => menor(dias.map((d) => r.min[d]).filter(existe)),
  queda: (r, dias) => menor(dias.map((d) => diferenca(r.max[d], r.max[d - 2])).filter(existe)),
  subida: (r, dias) => maior(dias.map((d) => diferenca(r.max[d], r.max[d - 2])).filter(existe)),
  temporal: (r, dias) => maior(dias.map((d) => r.rajada[d]).filter(existe)),
  seco: (r, dias) => menor(dias.map((d) => r.umidade[d]).filter(existe)),
};

/** Chuva do período: do pluviômetro ou, sem ele, do ERA5. */
function chuvaDo(r, dias) {
  const soma = (serie) => dias.reduce((s, d) => s + (serie?.[d] ?? NaN), 0);
  const estacao = soma(r.mm);
  if (existe(estacao)) return { medido: umaCasa(estacao), fonte: 'estacao' };
  const era = soma(r.mmEra);
  return existe(era) ? { medido: umaCasa(era), fonte: 'era5' } : { medido: null };
}

/** Em quantos dos dias do alerta aconteceu mesmo, e o que foi medido. */
function desfecho(e, real, d0) {
  const dias = e.dias.map(({ dia }) => dia - d0);
  if (e.tipo === 'acumulado') {
    const todos = Array.from({ length: e.fim - e.dias[0].dia + 1 }, (_, i) => dias[0] + i);
    const { medido, fonte } = chuvaDo(real, todos);
    const certo = medido !== null && medido >= (fonte === 'era5' ? SOMOU_NO_ERA : SOMOU);
    return { medido, fonte, somados: todos.length, certos: certo ? 1 : 0, conferidos: medido === null ? 0 : 1 };
  }
  const houve = e.dias.map(({ dia, depois }) => {
    const d = dia - d0;
    if (depois) return existe(real.max[d]) ? diferenca(real.max[d], real.normal(d)[0]) >= TREGUA : null;
    return REGRAS[e.tipo].houve(real, d);
  });
  const conferidos = houve.filter((x) => x !== null);
  const medido = e.tipo === 'chuva' ? chuvaDo(real, dias) : { medido: umaCasa(MEDIDO[e.tipo](real, dias)) };
  // o frio pode ser da madrugada ou da tarde que não esquentou
  if (e.tipo === 'frio') medido.tarde = umaCasa(menor(dias.map((d) => real.max[d]).filter(existe)));
  return { ...medido, certos: conferidos.filter(Boolean).length, conferidos: conferidos.length };
}

/** Junta os dias seguidos em que o alerta esteve em vigor. */
export function resumir(livro, { hoje, d0, real }) {
  const abertos = new Map();
  const todos = [];
  for (let dia = hoje - DIAS; dia < hoje; dia++) {
    const { a = [], r } = livro.get(dia) || {};
    for (const alerta of a.filter((x) => x.de === 0)) {
      const chave = familia(alerta.tipo);
      let e = abertos.get(chave);
      if (e?.dias.at(-1).dia !== dia - 1) {
        e = { tipo: alerta.tipo, nivel: 0, publicado: false, dias: [], fim: dia, duracao: 0, refeito: Boolean(r) };
        abertos.set(chave, e);
        todos.push(e);
      }
      if (alerta.tipo === 'acumulado') e.tipo = 'acumulado';
      e.dias.push({ dia, depois: alerta.depois });
      // a cor é a mais grave que o site mostrou; a dos dias refeitos só vale quando não há nenhum publicado
      if (!r && !e.publicado) Object.assign(e, { nivel: 0, publicado: true });
      if (!r || !e.publicado) e.nivel = Math.max(e.nivel, alerta.nivel);
      e.fim = Math.max(e.fim, dia + alerta.ate);
      e.duracao = Math.max(e.duracao, alerta.dias || 0);
    }
  }
  /** Quantos dias antes de começar ele já aparecia, sem falhar nenhum. */
  const antes = ({ tipo, dias }) => {
    const comeco = dias[0].dia;
    let l = 0;
    const havia = (x) =>
      (livro.get(comeco - x)?.a || []).some((a) => familia(a.tipo) === familia(tipo) && a.de <= x && a.ate >= x);
    while (l < MAIOR_ANTECEDENCIA && havia(l + 1)) l++;
    return l;
  };
  const continua = ({ tipo, dias }) =>
    dias.at(-1).dia === hoje - 1 && (livro.get(hoje)?.a || []).some((a) => a.de === 0 && familia(a.tipo) === familia(tipo));
  return todos
    .filter((e) => e.tipo !== 'acumulado' || e.fim < hoje)
    .map((e) => ({
      tipo: e.tipo,
      nivel: e.nivel,
      de: iso(e.dias[0].dia),
      ate: iso(e.dias.at(-1).dia),
      dias: e.duracao,
      antes: antes(e),
      ...desfecho(e, real, d0),
      ...(e.refeito && { refeito: true }),
      ...(continua(e) && { continua: true }),
    }))
    .reverse();
}

/**
 * @param agora alertas publicados nesta rodada, ou null se ela não trouxe previsão nova
 * @returns {{ lista: object[], desde: string|null }} desde: o primeiro dia anotado de verdade
 */
export async function alertasPassados({ hoje, d0, nd, passado, real, agora }) {
  const livro = await anotar({ hoje, nd, passado, real, agora });
  const desde = [...livro].find(([, x]) => !x.r)?.[0];
  return { lista: resumir(livro, { hoje, d0, real }), desde: desde === undefined ? null : iso(desde) };
}
