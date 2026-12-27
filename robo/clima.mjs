// Climatologia: médias de cada mês, normais e recordes, para a aba Climatologia.
import { existe } from '../site/js/numeros.js';
import { diaDe, iso, mesDe, partes } from '../site/js/tempo.js';
import { AGORA_H } from './util.mjs';

/** Horas ou dias necessários para um dia ou mês valer. */
const HORAS_NO_DIA = 20;
const DIAS_NO_MES = 25;
const duasCasas = (x) => +x.toFixed(2);
const mediaDe = (lista) => (lista.length ? duasCasas(lista.reduce((s, x) => s + x, 0) / lista.length) : null);

/** Junta dias em meses: { '2026-01': [máxima média, mínima média, chuva ou null, dias, dias do ERA5, dias do ERA5 na chuva] } */
class Meses {
  #meses = {};
  #abrir(dia) {
    return (this.#meses[mesDe(dia)] ??= { max: 0, min: 0, dias: 0, chuva: 0, diasChuva: 0, era: 0, eraChuva: 0 });
  }
  temperatura(dia, max, min, doEra = 0) {
    const m = this.#abrir(dia);
    m.max += max;
    m.min += min;
    m.dias++;
    m.era += doEra;
  }
  chuva(dia, mm, doEra = 0) {
    const m = this.#abrir(dia);
    m.chuva += mm;
    m.diasChuva++;
    m.eraChuva += doEra;
  }
  fechar() {
    const meses = {};
    for (const mes of Object.keys(this.#meses).sort()) {
      const m = this.#meses[mes];
      if (!m.dias) continue;
      const chuva = m.diasChuva >= DIAS_NO_MES ? duasCasas(m.chuva) : null;
      meses[mes] = [duasCasas(m.max / m.dias), duasCasas(m.min / m.dias), chuva, m.dias, m.era, m.eraChuva];
    }
    return meses;
  }
}

/** Normal de cada mês do ano: [máxima, mínima, chuva, anos na média]. Só entram meses completos e já encerrados. */
function normalDe(meses) {
  const mesAtual = mesDe(diaDe(AGORA_H));
  return Array.from({ length: 12 }, (_, i) => {
    const validos = Object.entries(meses)
      .filter(([mes, m]) => +mes.slice(5) === i + 1 && m[3] >= DIAS_NO_MES && mes < mesAtual)
      .map(([, m]) => m);
    return [
      mediaDe(validos.map((m) => m[0])),
      mediaDe(validos.map((m) => m[1])),
      mediaDe(validos.map((m) => m[2]).filter(existe)),
      validos.length,
    ];
  });
}

/** Resume as horas da estação em dias e anota os recordes de cada mês: [máxima, data, mínima, data]. */
function diasDaEstacao(lista) {
  const hoje = diaDe(AGORA_H);
  const dias = new Map();
  const recordes = Array.from({ length: 12 }, () => [null, '', null, '']);
  for (const [hora, r] of lista) {
    const dia = diaDe(hora - 1); // o INMET marca a hora que terminou
    if (!dias.has(dia)) dias.set(dia, { max: -Infinity, min: Infinity, horas: 0, chuva: 0, horasChuva: 0 });
    const D = dias.get(dia);
    const rec = recordes[partes(dia).mes];
    const max = r[1] ?? r[0];
    const min = r[2] ?? r[0];
    if (existe(max)) {
      D.horas++;
      D.max = Math.max(D.max, max);
      if (rec[0] === null || max > rec[0]) [rec[0], rec[1]] = [max, iso(dia)];
    }
    if (existe(min)) {
      D.min = Math.min(D.min, min);
      if (rec[2] === null || min < rec[2]) [rec[2], rec[3]] = [min, iso(dia)];
    }
    if (existe(r[10])) {
      D.chuva += r[10];
      D.horasChuva++;
    }
  }
  dias.delete(hoje); // ainda não acabou: conta para recorde, não para as médias
  return { dias, recordes };
}

/** Meses do ERA5 como veio, da mesma forma que os da estação. */
function mesesDoEra(eras) {
  const dias = new Map();
  for (const { t0, v } of eras) {
    const [temp, chuva] = [v[0], v[8]];
    for (let i = 0; i < temp.length; i++) {
      const abrir = (dia) =>
        dias.get(dia) || dias.set(dia, { max: -Infinity, min: Infinity, horas: 0, chuva: 0, horasChuva: 0 }).get(dia);
      if (existe(temp[i])) {
        const D = abrir(diaDe(t0 + i));
        D.max = Math.max(D.max, temp[i]);
        D.min = Math.min(D.min, temp[i]);
        D.horas++;
      }
      if (existe(chuva[i])) {
        const D = abrir(diaDe(t0 + i - 1));
        D.chuva += chuva[i];
        D.horasChuva++;
      }
    }
  }
  const M = new Meses();
  for (const [dia, D] of dias) {
    if (D.horas >= HORAS_NO_DIA) M.temperatura(dia, D.max, D.min);
    if (D.horasChuva >= HORAS_NO_DIA) M.chuva(dia, D.chuva);
  }
  return M.fechar();
}

/**
 * @param lista medições em ordem
 * @param extras dias completados com o ERA5 ajustado: Map(dia → [máxima, mínima, chuva])
 * @param eras ERA5 por ano, como veio
 * @param normalEra normal de 1991 a 2020 do ERA5
 */
export function climatologia({ lista, extras, eras, normalEra }) {
  const { dias, recordes } = diasDaEstacao(lista);
  const medida = new Meses();
  const completa = new Meses();
  const somar = (M) => {
    for (const [dia, D] of dias) {
      if (D.horas >= HORAS_NO_DIA) M.temperatura(dia, D.max, D.min);
      if (D.horasChuva >= HORAS_NO_DIA) M.chuva(dia, D.chuva);
    }
  };
  somar(medida);
  somar(completa);
  for (const [dia, [max, min, chuva]] of extras || []) {
    const D = dias.get(dia);
    if (max !== null && min !== null && !(D?.horas >= HORAS_NO_DIA)) completa.temperatura(dia, max, min, 1);
    if (chuva !== null && !(D?.horasChuva >= HORAS_NO_DIA)) completa.chuva(dia, chuva, 1);
  }
  const fonte = (meses, normal = normalDe(meses)) => ({ normal, meses });
  return {
    completa: extras ? fonte(completa.fechar()) : null,
    medida: fonte(medida.fechar()),
    // ate: o último dia que o ERA5 já tem inteiro
    era5: normalEra ? { ...fonte(mesesDoEra(eras), normalEra), ate: iso(diaDe(eras.at(-1).ate + 1) - 1) } : null,
    recordes,
    de: lista.length ? iso(diaDe(lista[0][0])) : '',
    ate: lista.length ? iso(diaDe(lista.at(-1)[0])) : '',
  };
}
