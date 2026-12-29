// Barra previsões impossíveis. O Open-Meteo já trouxe -56 °C do CMA (abril de 2024), rajada de 1.280 km/h do UKMO (agosto de
// 2024) e radiação de 3.100 W/m² do GEM e do Météo-France (agosto a outubro de 2026). Um dia assim estragaria a combinada.
import { existe } from '../site/js/numeros.js';

/** O que cabe em José Bonifácio, com folga: [menor, maior]. */
// prettier-ignore
const CABE = {
  temperature_2m: [-6, 50], dew_point_2m: [-30, 35], relative_humidity_2m: [0, 101], surface_pressure: [900, 1000],
  wind_speed_10m: [0, 120], wind_gusts_10m: [0, 180], precipitation: [0, 150], shortwave_radiation: [0, 1400],
};
/** Zeros que chegam como -0,02 por arredondamento. */
const QUASE_ZERO = -1;

/** As 24 horas de um modelo, ou null: um valor impossível derruba o dia inteiro, porque os vizinhos dele também não prestam. */
export function crivo(api, horas) {
  const [menor, maior] = CABE[api];
  const cabe = (x) => !existe(x) || (x <= maior && x >= (menor === 0 ? QUASE_ZERO : menor));
  if (!horas.every(cabe)) return null;
  return menor === 0 ? horas.map((x) => (x < 0 ? 0 : x)) : horas;
}
