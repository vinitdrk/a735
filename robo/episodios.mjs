// Episódios e extremos da A735 desde 2007, para a aba Climatologia: os 10 maiores de cada tipo.
// Os extremos de um dia só vêm de medições. Os períodos aceitam dias completados com o ERA5, que saem contados.
import { COL } from '../site/js/config.js';
import { diferenca, existe } from '../site/js/numeros.js';
import { deIso, diaDe, iso, partes } from '../site/js/tempo.js';
import { QUENTE, TREGUA, periodos } from './avisos.mjs';

const QUANTOS = 10;
const HORAS_NO_DIA = 20;
/** Onda precisa de pelo menos 3 dias além do limite, como na definição. */
const DIAS_DE_ONDA = 3;
/** Frio: o mesmo limite do calor, invertido, na mínima. A trégua é o percentil 19 do desvio da mínima. */
const TREGUA_NO_FRIO = 1.8;
/** Dia sem chuva: menos de 1 mm no pluviômetro, ou de 2 mm no ERA5, que chuvisca demais. */
const SECO = { estacao: 1, era: 2 };
/** Estiagem com mais água que isto no ERA5 é pluviômetro parado, não falta de chuva. */
const PLUVIOMETRO_PARADO = 50;
/**
 * O sensor de umidade falhou por longos períodos de 2009 a 2014: media 25 pontos a menos, com o mínimo de madrugada. O dia só
 * vale se o ar mais seco foi entre 11h e 19h e se fica a até tantos pontos do ERA5.
 */
const UMIDADE = { de: 11, ate: 19, distancia: 15 };

const umaCasa = (x) => +x.toFixed(1);
const horaDe = (hora) => (((hora - 3) % 24) + 24) % 24;

/** Junta as horas em dias. O INMET marca a hora que terminou. */
export function porDia(lista) {
  const dias = new Map();
  for (const [hora, r] of lista) {
    const dia = diaDe(hora - 1);
    if (!dias.has(dia))
      dias.set(dia, { horas: 0, max: -Infinity, min: Infinity, mm: 0, comChuva: 0, umidade: Infinity, comUmidade: 0, rajada: 0 });
    const D = dias.get(dia);
    const [max, min] = [r[COL.tempMax] ?? r[COL.temp], r[COL.tempMin] ?? r[COL.temp]];
    if (existe(max) && existe(min)) {
      D.horas++;
      D.max = Math.max(D.max, max);
      D.min = Math.min(D.min, min);
    }
    if (existe(r[COL.chuva])) {
      D.mm += r[COL.chuva];
      D.comChuva++;
    }
    if (existe(r[COL.umidade])) {
      D.comUmidade++;
      if (r[COL.umidade] < D.umidade) [D.umidade, D.horaSeca] = [r[COL.umidade], horaDe(hora)];
    }
    if (existe(r[COL.rajada]) && r[COL.rajada] * 3.6 > D.rajada) [D.rajada, D.horaRajada] = [r[COL.rajada] * 3.6, horaDe(hora)];
  }
  return dias;
}

/** Chuva e menor umidade de cada dia no ERA5 como veio. */
function eraPorDia(eras) {
  const dias = new Map();
  for (const { t0, v } of eras || [])
    v[0].forEach((_, i) => {
      const dia = diaDe(t0 + i - 1);
      if (!dias.has(dia)) dias.set(dia, { mm: 0, umidade: Infinity });
      const D = dias.get(dia);
      if (existe(v[8][i])) D.mm += v[8][i];
      if (existe(v[2][i])) D.umidade = Math.min(D.umidade, v[2][i]);
    });
  return dias;
}

/**
 * As ondas de calor e de frio entre dois dias.
 * @param temperatura dia → { max, min, doEra } ou null
 * @param normalDe dia → [máxima, mínima] normais
 * @returns {{ resumir: Function, calor: object[], frio: object[] }}
 */
export function ondasEntre({ temperatura, normalDe, primeiro, ultimo }) {
  /** Máxima ou mínima de um período, com a data, o desvio médio e quantos dias são do ERA5. estimado: a do pico também é. */
  const resumir = (inicio, fim, qual) => {
    const melhor = qual === 'max' ? (a, b) => a > b : (a, b) => a < b;
    let [pico, quando, soma, doEra] = [null, null, 0, 0];
    for (let d = inicio; d <= fim; d++) {
      const t = temperatura(d);
      if (!t) continue;
      if (pico === null || melhor(t[qual], pico)) [pico, quando] = [t[qual], d];
      soma += t[qual] - normalDe(d)[qual === 'max' ? 0 : 1];
      doEra += t.doEra;
    }
    const n = fim - inicio + 1;
    return {
      de: iso(inicio),
      ate: iso(fim),
      dias: n,
      valor: umaCasa(pico),
      quando: iso(quando),
      desvio: umaCasa(soma / n),
      doEra,
      ...(temperatura(quando).doEra && { estimado: true }),
    };
  };
  const ondasDe = (qual, acima, tregua) =>
    periodos(acima, primeiro, ultimo, QUENTE, tregua)
      .filter((o) => o.fortes >= DIAS_DE_ONDA)
      .map((o) => resumir(o.inicio, o.ate, qual));
  return {
    resumir,
    calor: ondasDe('max', (d) => diferenca(temperatura(d)?.max ?? NaN, normalDe(d)[0]), TREGUA),
    frio: ondasDe('min', (d) => diferenca(normalDe(d)[1], temperatura(d)?.min ?? NaN), TREGUA_NO_FRIO),
  };
}

/**
 * @param lista medições em ordem
 * @param extras dias completados com o ERA5 ajustado: Map(dia → [máxima, mínima, chuva])
 * @param eras ERA5 por ano, como veio
 * @param normal [máxima, mínima, ...] de cada mês do ano
 * @param hoje dia de hoje, que ainda não acabou
 * @param onda data em que começou a onda de calor que está em curso, se houver
 * @returns { calor, frio, quentes, frias, tardes, chuva, chuva5, estiagem, rajada, seco }
 */
export function episodios({ lista, extras, eras, normal, hoje, onda }) {
  const dias = porDia(lista);
  dias.delete(hoje);
  const era = eraPorDia(eras);
  const [primeiro, ultimo] = [Math.min(...dias.keys()), hoje - 1];

  /** Temperatura do dia: medida ou, sem medição, do ERA5 ajustado. */
  const temperatura = (d) => {
    const D = dias.get(d);
    if (D?.horas >= HORAS_NO_DIA) return { max: D.max, min: D.min, doEra: 0 };
    const [max, min] = extras?.get(d) || [];
    return existe(max) && existe(min) ? { max, min, doEra: 1 } : null;
  };
  const normalDe = (d) => normal[partes(d).mes];

  const { resumir, calor: ondas, frio } = ondasEntre({ temperatura, normalDe, primeiro, ultimo });
  const maisLongas = (lista) =>
    lista.sort((a, b) => b.dias - a.dias || Math.abs(b.desvio) - Math.abs(a.desvio)).slice(0, QUANTOS);

  let calor = ondas;
  if (onda) {
    // a que está em curso vai até ontem, mesmo que ontem tenha sido dia de trégua
    calor = calor.filter((o) => o.ate < onda);
    calor.push({ ...resumir(deIso(onda), ultimo, 'max'), emCurso: true });
  }
  /** Os dias de maior (sinal 1) ou menor (−1) valor. */
  const topo = (valor, sinal, vale, mais = () => ({})) =>
    [...dias]
      .filter(([d, D]) => vale(D, d))
      .sort(([a, A], [b, B]) => sinal * (valor(B) - valor(A)) || a - b)
      .slice(0, QUANTOS)
      .map(([d, D]) => ({ dia: iso(d), valor: umaCasa(valor(D)), ...mais(D, d) }));
  const inteiro = (D) => D.horas >= HORAS_NO_DIA;
  const desvio = (qual, i) => (D, d) => ({ desvio: umaCasa(D[qual] - normalDe(d)[i]) });

  return {
    calor: maisLongas(calor),
    frio: maisLongas(frio),
    quentes: topo((D) => D.max, 1, inteiro, desvio('max', 0)),
    frias: topo((D) => D.min, -1, inteiro, desvio('min', 1)),
    tardes: topo((D) => D.max, -1, inteiro, desvio('max', 0)),
    chuva: topo(
      (D) => D.mm,
      1,
      (D) => D.comChuva >= HORAS_NO_DIA,
    ),
    chuva5: maioresSomas(dias),
    estiagem: estiagens(dias, extras, era, primeiro, ultimo),
    rajada: topo(
      (D) => D.rajada,
      1,
      (D) => D.rajada > 0,
      (D) => ({ hora: D.horaRajada }),
    ),
    seco: topo(
      (D) => D.umidade,
      -1,
      (D, d) =>
        D.comUmidade >= HORAS_NO_DIA &&
        D.horaSeca >= UMIDADE.de &&
        D.horaSeca <= UMIDADE.ate &&
        era.get(d)?.umidade - D.umidade <= UMIDADE.distancia,
      (D) => ({ hora: D.horaSeca }),
    ),
  };
}

/** Maiores somas em 5 dias, todos medidos. Uma não entra em cima da outra. */
function maioresSomas(dias) {
  const somas = [];
  for (const d of dias.keys()) {
    let mm = 0;
    for (let i = 0; i < 5; i++) mm += dias.get(d + i)?.comChuva >= HORAS_NO_DIA ? dias.get(d + i).mm : NaN;
    if (existe(mm)) somas.push([d, mm]);
  }
  somas.sort((a, b) => b[1] - a[1]);
  const saida = [];
  for (const [d, mm] of somas) {
    if (saida.length === QUANTOS) break;
    if (saida.every(([outro]) => Math.abs(outro - d) >= 5)) saida.push([d, mm]);
  }
  return saida.map(([d, mm]) => ({ de: iso(d), ate: iso(d + 4), valor: umaCasa(mm) }));
}

/** Mais dias seguidos sem chuva. */
function estiagens(dias, extras, era, primeiro, ultimo) {
  const saida = [];
  let atual = null;
  const fechar = () => {
    if (atual && atual.naEra < PLUVIOMETRO_PARADO) saida.push(atual);
    atual = null;
  };
  for (let d = primeiro; d <= ultimo; d++) {
    const D = dias.get(d);
    const medido = D?.comChuva >= HORAS_NO_DIA;
    const seco = medido ? D.mm < SECO.estacao : extras?.get(d)?.[2] < SECO.era;
    if (!seco) {
      fechar();
      continue;
    }
    atual ??= { de: d, doEra: 0, naEra: 0 };
    atual.ate = d;
    if (medido) atual.naEra += era.get(d)?.mm || 0;
    else atual.doEra++;
  }
  fechar();
  return saida
    .map(({ de, ate, doEra }) => ({ de: iso(de), ate: iso(ate), dias: ate - de + 1, doEra }))
    .sort((a, b) => b.dias - a.dias)
    .slice(0, QUANTOS);
}
