// O que se tira das 24 horas previstas para um dia.

const soma = (horas) => horas.reduce((s, x) => s + x, 0);
const media = (horas) => soma(horas) / horas.length;

/** Dia com menos horas previstas que isto não conta. */
const MINIMO = 22;

/** api: variável do Open-Meteo; comeca: hora em que o dia começa; resumir: das horas para um número. */
// prettier-ignore
export const RESUMOS = {
  max: { api: 'temperature_2m', comeca: 0, resumir: (h) => Math.max(...h) },
  min: { api: 'temperature_2m', comeca: 0, resumir: (h) => Math.min(...h) },
  mm: { api: 'precipitation', comeca: 1, resumir: soma }, // a chuva de cada hora é a da hora que terminou
  sol: { api: 'shortwave_radiation', comeca: 0, resumir: media },
  umidade: { api: 'relative_humidity_2m', comeca: 0, resumir: (h) => Math.min(...h) },
  rajada: { api: 'wind_gusts_10m', comeca: 0, resumir: (h) => Math.max(...h) },
  orvalho: { api: 'dew_point_2m', comeca: 0, resumir: media },
  vento: { api: 'wind_speed_10m', comeca: 0, resumir: (h) => media(h.slice(0, 6)) }, // só a madrugada, que decide a mínima
};

/** @param horas as 24 horas do dia, já sem os buracos */
export const resumirDia = (nome, horas, minimo = MINIMO) => (horas.length >= minimo ? RESUMOS[nome].resumir(horas) : null);
