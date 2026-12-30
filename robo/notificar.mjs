// Publica os alertas novos num canal do ntfy.sh, para quem quer receber na hora com o site fechado. Roda em dois tempos:
//   node robo/notificar.mjs separar   antes de publicar o site: compara os alertas novos com os já avisados
//   node robo/notificar.mjs enviar    depois de publicar: manda para o ntfy
// Há um canal por nível: o -2 recebe Alerta, Alerta grave e Alerta extremo. O que já foi avisado fica em notificados.json, no
// site: ele muda a cada rodada, e o repositório, só de vez em quando.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { deIso, hoje, horaAgora, horaLocal } from '../site/js/tempo.js';
import { ENDERECO } from './aberta.mjs';
import { aviso, lerJson } from './util.mjs';

const COPIA = 'dados/notificados.json';
const FILA = 'fila.json';
const SERVIDOR = process.env.NTFY || 'https://ntfy.sh';
const CANAL = process.env.NTFY_CANAL || 'a735-jose-bonifacio';
const SITE = process.env.SITE || ENDERECO;
/** Alerta mais distante que isso ainda pode mudar bastante. O sw.js usa o mesmo número. */
export const ATE_DIAS_ANTES = 3;
/** O lembrete da véspera espera amanhecer. O sw.js usa a mesma hora. */
const LEMBRETE_DESDE = 6;

/** A chuva de um dia pode virar chuva acumulada na rodada seguinte: é o mesmo alerta. */
const familia = (tipo) => (tipo === 'acumulado' ? 'chuva' : tipo);

/**
 * Os alertas que ainda não foram avisados: de outro período, ou que subiram de nível. O que foi avisado com 2 dias ou mais volta uma
 * vez, na véspera, como lembrete.
 * @param alertas os do previsao.json
 * @param avisados { tipo: { ate, nivel, lembrar } }; lembrar: ainda falta o lembrete
 * @returns {{ novos: object[], avisados: object }}
 */
export function novidades(alertas, avisados, dia, hora = 12) {
  const novos = [];
  // um alerta vencido há mais de um dia não segura o próximo
  const depois = Object.fromEntries(Object.entries(avisados).filter(([, x]) => deIso(x.ate) >= dia - 1));
  for (const a of [...alertas].sort((x, y) => deIso(x.de) - deIso(y.de))) {
    if (deIso(a.de) > dia + ATE_DIAS_ANTES) continue;
    const antes = depois[familia(a.tipo)];
    const mesmo = antes && deIso(a.de) <= deIso(antes.ate) + 1;
    const novo = !mesmo || a.nivel > antes.nivel;
    const falta = deIso(a.de) - dia;
    const lembrete = !novo && antes.lembrar && falta >= 0 && falta <= 1 && hora >= LEMBRETE_DESDE;
    if (novo) novos.push(a);
    else if (lembrete) novos.push({ ...a, lembrete });
    depois[familia(a.tipo)] = {
      ate: mesmo && antes.ate > a.ate ? antes.ate : a.ate,
      nivel: mesmo ? Math.max(antes.nivel, a.nivel) : a.nivel,
      lembrar: mesmo ? Boolean(antes.lembrar) && !lembrete && falta >= 0 && !(novo && falta <= 1) : falta >= 2,
    };
  }
  return { novos, avisados: depois };
}

async function separar() {
  const { avisos: alertas } = JSON.parse(await readFile('_site/previsao.json', 'utf8'));
  const doSite = await fetch(`${SITE}notificados.json?t=${Date.now()}`, { signal: AbortSignal.timeout(20e3) })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  const antes = doSite ?? (await lerJson(COPIA, null));
  // na primeira vez não há com o que comparar: os de agora contam como já avisados
  const { novos, avisados } = novidades(alertas, antes ?? {}, hoje(), horaLocal(horaAgora()));
  const texto = `${JSON.stringify(avisados)}\n`;
  await writeFile('_site/notificados.json', texto);
  await writeFile(COPIA, texto);
  const fila = antes ? novos : [];
  await writeFile(FILA, JSON.stringify(fila));
  console.log(`alertas a notificar: ${fila.map((a) => `${a.nome}, ${a.titulo}`).join('; ') || 'nenhum'}`);
}

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const curta = (d) => `${+d.slice(8)}/${+d.slice(5, 7)}`;

/** A mensagem de um alerta para o canal de quem recebe a partir do nível dado. */
export function mensagem(a, canal, dia) {
  const falta = deIso(a.de) - dia;
  const quando = a.de === a.ate ? curta(a.de) : `${curta(a.de)} a ${curta(a.ate)}`;
  const espera =
    falta > 0 && !a.lembrete ? ` Ainda não está em vigor: começa ${falta === 1 ? 'amanhã' : `em ${falta} dias`}.` : '';
  return {
    topic: `${CANAL}-${canal}`,
    title: a.lembrete ? `Começa ${falta ? 'amanhã' : 'hoje'}: ${a.titulo} (${a.nome})` : `${a.nome}: ${a.titulo}`,
    message: `José Bonifácio, ${quando}.${espera} ${a.texto} Automático, não oficial.`,
    click: `${ENDERECO}#previsao`,
    priority: a.nivel + 1, // do 2, discreto, ao 5, urgente
  };
}

/** @returns {Promise<boolean>} se foi */
async function mandar(corpo) {
  for (const espera of [0, 20e3, 60e3, 120e3]) {
    await pausa(espera);
    const r = await fetch(SERVIDOR, {
      method: 'POST',
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(20e3),
    }).catch((e) => ({ status: e.message }));
    console.log(`${corpo.topic}: ${r.ok ? 'enviado' : r.status}`);
    if (r.ok) return true;
  }
  aviso(`${corpo.title}: não consegui mandar para o canal ${corpo.topic}`);
  return false;
}

async function enviar() {
  for (const a of await lerJson(FILA, []))
    for (let canal = 1; canal <= a.nivel; canal++) if (!(await mandar(mensagem(a, canal, hoje())))) return; // ntfy fora do ar
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await { separar, enviar }[process.argv[2]]();
