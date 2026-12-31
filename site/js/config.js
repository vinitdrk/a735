// O que o site e o robô precisam saber em comum: a estação, os modelos e as variáveis.

export const VERSAO = '3.8.2';
/** Formato dos arquivos em dados/. Se o robô publicar outro, a página aberta se recarrega. */
export const FORMATO = 4;

export const ESTACAO = { codigo: 'A735', lat: -21.0857, lon: -49.9204, alt: 408, fundacao: 2007 };

/** Antes disso o Open-Meteo quase não tem previsões arquivadas. */
export const INICIO_PREVISOES = '2024-01-01';

/** Dias de antecedência. Zero é a rodada mais recente que havia para cada horário. */
export const ANTECEDENCIAS = [0, 1, 2, 3, 4, 5, 6, 7];

export const WN3 = 'google_weathernext3_ensemble_mean';
export const AIFS_CONJUNTO = 'ecmwf_aifs025_ensemble_mean';

/** ia: aprendeu com o passado, em vez de resolver a física do ar. conjunto: média de vários cenários, em vez de uma previsão só. */
// prettier-ignore
export const MODELOS = [
  { id: WN3, nome: 'WeatherNext 3', origem: 'Google, IA', ia: true, conjunto: true },
  { id: 'ecmwf_ifs', nome: 'IFS', origem: 'ECMWF' },
  { id: 'ecmwf_aifs025_single', nome: 'AIFS', origem: 'ECMWF, IA', ia: true },
  { id: AIFS_CONJUNTO, nome: 'AIFS conjunto', origem: 'ECMWF, IA', ia: true, conjunto: true },
  { id: 'gfs_seamless', nome: 'GFS', origem: 'NOAA' },
  { id: 'ncep_aigfs025', nome: 'AIGFS', origem: 'NOAA, IA', ia: true },
  { id: 'icon_seamless', nome: 'ICON', origem: 'DWD, Alemanha' },
  { id: 'dwd_aicon_global_native', nome: 'AICON', origem: 'DWD, IA', ia: true },
  { id: 'ukmo_seamless', nome: 'UKMO', origem: 'Met Office' },
  { id: 'gem_seamless', nome: 'GEM', origem: 'Canadá' },
  { id: 'meteofrance_seamless', nome: 'ARPEGE', origem: 'Météo-France' },
  { id: 'jma_seamless', nome: 'GSM', origem: 'JMA, Japão' },
  { id: 'cma_grapes_global', nome: 'GRAPES', origem: 'CMA, China' },
];

/** Linhas do ranking que não são modelos. */
export const REFERENCIAS = {
  media: { id: 'media', nome: 'Média dos modelos', origem: 'consenso', referencia: true },
  pers: { id: 'pers', nome: 'Persistência', origem: 'repete o medido', referencia: true },
  comb: { id: 'comb', nome: 'Combinada', origem: 'previsão do site', referencia: true },
};

export const nomeDoModelo = (id) => (MODELOS.find((m) => m.id === id) || REFERENCIAS[id])?.nome ?? id;

/** Posição de cada medida na leitura guardada da estação. */
// prettier-ignore
export const COL = {
  temp: 0, tempMax: 1, tempMin: 2, umidade: 3, orvalho: 4, pressao: 5,
  vento: 6, direcao: 7, rajada: 8, radiacao: 9, chuva: 10,
};
export const N_COLUNAS = 11;

/**
 * Variáveis do seletor.
 * api: nome no Open-Meteo; coluna e fator: de onde sai a medição e como vira a unidade da previsão;
 * dia: como resumir as horas do dia; tolerancia: limite do "acerto"; escala: erro que satura a cor;
 * limites: valores possíveis, para a correção de viés não passar deles.
 */
// prettier-ignore
export const VARIAVEIS = {
  t: { nome: 'Temperatura', artigo: 'a temperatura', api: 'temperature_2m', coluna: COL.temp, unidade: '°C', tolerancia: 2, escala: 6, casas: 1 },
  tmax: { nome: 'Máxima do dia', artigo: 'a máxima do dia', api: 'temperature_2m', coluna: COL.tempMax, dia: 'max', unidade: '°C', tolerancia: 2, escala: 5, casas: 1 },
  tmin: { nome: 'Mínima do dia', artigo: 'a mínima do dia', api: 'temperature_2m', coluna: COL.tempMin, dia: 'min', unidade: '°C', tolerancia: 2, escala: 5, casas: 1 },
  td: { nome: 'Ponto de orvalho', artigo: 'o ponto de orvalho', api: 'dew_point_2m', coluna: COL.orvalho, unidade: '°C', tolerancia: 2, escala: 6, casas: 1 },
  ur: { nome: 'Umidade relativa', artigo: 'a umidade', api: 'relative_humidity_2m', coluna: COL.umidade, unidade: '%', tolerancia: 10, escala: 30, casas: 0, limites: [0, 100] },
  v: { nome: 'Vento médio', artigo: 'o vento', api: 'wind_speed_10m', coluna: COL.vento, fator: 3.6, unidade: 'km/h', tolerancia: 5, escala: 15, casas: 1, limites: [0, Infinity] },
  raj: { nome: 'Rajada horária', artigo: 'a rajada', api: 'wind_gusts_10m', coluna: COL.rajada, fator: 3.6, unidade: 'km/h', tolerancia: 10, escala: 30, casas: 1, limites: [0, Infinity] },
  rajd: { nome: 'Rajada máxima do dia', artigo: 'a rajada máxima do dia', api: 'wind_gusts_10m', coluna: COL.rajada, fator: 3.6, dia: 'max', unidade: 'km/h', tolerancia: 10, escala: 30, casas: 1, limites: [0, Infinity] },
  p: { nome: 'Pressão na estação', artigo: 'a pressão', api: 'surface_pressure', coluna: COL.pressao, unidade: 'hPa', tolerancia: 1, escala: 4, casas: 1 },
  ch: { nome: 'Chuva do dia', artigo: 'a chuva do dia', api: 'precipitation', coluna: COL.chuva, dia: 'soma', unidade: 'mm', tolerancia: 5, escala: 20, casas: 1, limites: [0, Infinity], chuva: true },
  rad: { nome: 'Radiação solar', artigo: 'a radiação', api: 'shortwave_radiation', coluna: COL.radiacao, fator: 1 / 3.6, unidade: 'W/m²', tolerancia: 100, escala: 400, casas: 0, limites: [0, Infinity] },
};

/** Variáveis do Open-Meteo que o robô coleta. */
// prettier-ignore
export const APIS = [
  'temperature_2m', 'dew_point_2m', 'relative_humidity_2m', 'wind_speed_10m',
  'wind_gusts_10m', 'surface_pressure', 'precipitation', 'shortwave_radiation',
];
/** O WeatherNext 3 não tem rajada. */
export const SEM_RAJADA = (modelo, api) => modelo === WN3 && api === 'wind_gusts_10m';
