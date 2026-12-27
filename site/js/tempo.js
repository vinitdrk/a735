// Datas do site. Hora = horas desde 1970 em UTC; dia = dias desde 1970 no horário de Brasília.

/** Brasília, sem horário de verão. O mesmo deslocamento vale para todo o histórico, para os dias serem comparáveis. */
export const FUSO = -3;
const MS_HORA = 36e5;
const MS_DIA = 864e5;

export const horaAgora = () => Math.floor(Date.now() / MS_HORA);
export const diaDe = (hora) => Math.floor((hora + FUSO) / 24);
/** Primeira hora (00h de Brasília) do dia. */
export const inicioDoDia = (dia) => dia * 24 - FUSO;
export const horaLocal = (hora) => (((hora + FUSO) % 24) + 24) % 24;
export const hoje = () => diaDe(horaAgora());

export const iso = (dia) => new Date(dia * MS_DIA).toISOString().slice(0, 10);
export const deIso = (texto) => Math.round(Date.parse(`${texto}T00:00Z`) / MS_DIA);
/** "2026-12" */
export const mesDe = (dia) => iso(dia).slice(0, 7);
export const primeiroDia = (mes) => deIso(`${mes}-01`);
export function mesesEntre(a, b) {
  const lista = [];
  for (let d = primeiroDia(mesDe(a)); d <= b; d = primeiroDia(mesDe(d + 31))) lista.push(mesDe(d));
  return lista;
}

export const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function partes(dia) {
  const x = new Date(dia * MS_DIA);
  return { dia: x.getUTCDate(), mes: x.getUTCMonth(), ano: x.getUTCFullYear(), semana: SEMANA[x.getUTCDay()] };
}
/** "dom 27/12" */
export function diaCurto(dia) {
  const p = partes(dia);
  return `${p.semana} ${p.dia}/${p.mes + 1}`;
}
/** "dom 27/12, 10h" */
export const horaCurta = (hora) => `${diaCurto(diaDe(hora))}, ${horaLocal(hora)}h`;

/** "13 a 27 de dezembro de 2026" */
export function intervalo(a, b) {
  const x = partes(a);
  const y = partes(b);
  const fim = `${y.dia} de ${MESES[y.mes]} de ${y.ano}`;
  if (a === b) return fim;
  if (x.mes === y.mes && x.ano === y.ano) return `${x.dia} a ${fim}`;
  return `${x.dia} de ${MESES[x.mes]}${x.ano === y.ano ? '' : ` de ${x.ano}`} a ${fim}`;
}

const formatoMomento = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: 'numeric',
  month: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
/** "27/12, 10:34", sempre no horário de Brasília, seja qual for o fuso do aparelho. */
export const momento = (ms) => formatoMomento.format(ms);
