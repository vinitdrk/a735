// Faz o site abrir sem internet e economizar dados.
// Página e índice: primeiro a rede, para nunca mostrar previsão velha a quem está conectado; sem rede, a última cópia.
// Todo o resto tem a impressão do conteúdo no nome, então nunca muda: uma vez baixado, vale para sempre.
const CAIXA = 'a735';
/** Rede ruim demora mais que isso: melhor mostrar a última cópia, que a página depois se atualiza sozinha. */
const PACIENCIA = 5000;

const imutavel = ({ pathname }) => /\/a\/[0-9a-f]{8}\/|\.[0-9a-f]{8}\.json$/.test(pathname);

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (ev) => ev.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || url.origin !== location.origin) return;
  ev.respondWith(imutavel(url) ? guardado(ev.request) : daRede(ev));
});

async function guardado(pedido) {
  const caixa = await caches.open(CAIXA);
  const copia = await caixa.match(pedido.url);
  if (copia) return copia;
  const resposta = await fetch(pedido);
  if (resposta.ok) await caixa.put(pedido.url, resposta.clone());
  return resposta;
}

async function daRede(ev) {
  const caixa = await caches.open(CAIXA);
  // o índice vai com a hora no endereço, para o GitHub não responder com a cópia dele
  const chave = ev.request.mode === 'navigate' ? self.registration.scope : ev.request.url.split('?')[0];
  // o GitHub manda guardar tudo por 10 minutos; "no-cache" pergunta sempre se mudou, e a resposta costuma ser só "não"
  const rede = fetch(ev.request, { cache: 'no-cache' }).then(async (resposta) => {
    if (resposta.ok) await caixa.put(chave, resposta.clone());
    return resposta;
  });
  ev.waitUntil(rede.catch(() => {}));
  const copia = await caixa.match(chave);
  if (!copia) return rede;
  let mostrouCopia = false;
  const demora = new Promise((resolver) =>
    setTimeout(() => {
      mostrouCopia = true;
      resolver(copia);
    }, PACIENCIA),
  );
  // a resposta que chegou tarde já está guardada: a página aberta com a cópia velha precisa saber
  const avisar = rede.then(async (resposta) => {
    // só se mudou: em rede lenta, avisar sempre faria a página perguntar sem parar
    if (!mostrouCopia || resposta.headers.get('etag') === copia.headers.get('etag')) return;
    for (const janela of await self.clients.matchAll({ type: 'window' })) janela.postMessage('chegou');
  });
  ev.waitUntil(avisar.catch(() => {}));
  return Promise.race([rede.catch(() => copia), demora]);
}

/* ---------- notificações de alerta ---------- */
/** Os mesmos de js/notificacoes.js. Estado: { nivel, vistos: { tipo: { ate, nivel, lembrar } } } */
const NOTIFICACOES = 'a735-notificacoes';
const ESTADO = 'estado.json';
const TAREFA = 'alertas';
/** Alerta mais distante que isso ainda pode mudar bastante. O robô usa o mesmo número. */
const ATE_DIAS_ANTES = 3;
/** O lembrete da véspera espera amanhecer. O robô usa a mesma hora. */
const LEMBRETE_DESDE = 6;

const lerEstado = async () => (await (await caches.open(NOTIFICACOES)).match(ESTADO))?.json() ?? null;
const gravarEstado = async (x) => (await caches.open(NOTIFICACOES)).put(ESTADO, new Response(JSON.stringify(x)));

const mostrar = (titulo, texto, mais = {}) =>
  self.registration.showNotification(titulo, {
    body: texto,
    icon: 'icones/icone-192.png',
    lang: 'pt-BR',
    data: { url: `${self.registration.scope}#previsao` },
    ...mais,
  });

async function alertasDeAgora() {
  const r = await fetch('previsao.json', { cache: 'no-cache' });
  if (!r.ok) throw Error(r.status);
  return (await r.json()).avisos;
}
const emDias = (texto) => Date.parse(`${texto}T00:00Z`) / 864e5;
const horaDeBrasilia = () => (Math.floor(Date.now() / 36e5) + 21) % 24;
const diaDeHoje = () => Math.floor((Date.now() / 36e5 - 3) / 24);
/** A chuva de um dia pode virar chuva acumulada na rodada seguinte: é o mesmo alerta. */
const familia = (tipo) => (tipo === 'acumulado' ? 'chuva' : tipo);

/**
 * Os que a pessoa ainda não viu: de outro período, ou que subiram de nível. O que foi mostrado com 2 dias ou mais volta uma vez, na
 * véspera, como lembrete. Já deixa anotado.
 */
function novidades(alertas, estado) {
  const novos = [];
  for (const a of [...alertas].sort((x, y) => emDias(x.de) - emDias(y.de))) {
    if (a.nivel < estado.nivel || emDias(a.ate) < diaDeHoje() || emDias(a.de) > diaDeHoje() + ATE_DIAS_ANTES) continue;
    const visto = estado.vistos[familia(a.tipo)];
    const mesmo = visto && emDias(a.de) <= emDias(visto.ate) + 1;
    const novo = !mesmo || a.nivel > visto.nivel;
    const falta = emDias(a.de) - diaDeHoje();
    const lembrete = !novo && visto.lembrar && falta >= 0 && falta <= 1 && horaDeBrasilia() >= LEMBRETE_DESDE;
    if (novo) novos.push(a);
    else if (lembrete) novos.push({ ...a, lembrete });
    estado.vistos[familia(a.tipo)] = {
      ate: mesmo && visto.ate > a.ate ? visto.ate : a.ate,
      nivel: mesmo ? Math.max(visto.nivel, a.nivel) : a.nivel,
      lembrar: mesmo ? Boolean(visto.lembrar) && !lembrete && falta >= 0 && !(novo && falta <= 1) : falta >= 2,
    };
  }
  return novos;
}

function mostrarAlerta(a) {
  const curta = (d) => `${+d.slice(8)}/${+d.slice(5, 7)}`;
  const quando = a.de === a.ate ? curta(a.de) : `${curta(a.de)} a ${curta(a.ate)}`;
  const falta = emDias(a.de) - diaDeHoje();
  const espera =
    falta > 0 && !a.lembrete ? ` Ainda não está em vigor: começa ${falta === 1 ? 'amanhã' : `em ${falta} dias`}.` : '';
  const titulo = a.lembrete ? `Começa ${falta ? 'amanhã' : 'hoje'}: ${a.titulo} (${a.nome})` : `${a.nome}: ${a.titulo}`;
  return mostrar(titulo, `${quando}.${espera} ${a.texto} Automático, não oficial.`, {
    tag: `a735-${familia(a.tipo)}`,
    renotify: true,
  });
}

/** Vê se há alerta novo e mostra. Sem internet, fica para a próxima vez. */
async function conferir() {
  const estado = await lerEstado();
  if (!estado) return;
  const novos = novidades(await alertasDeAgora(), estado);
  await gravarEstado(estado);
  await Promise.all(novos.map(mostrarAlerta));
}

/** Ativou agora: os alertas de hoje a pessoa acabou de ver na página. */
async function comecar() {
  const estado = await lerEstado();
  novidades(await alertasDeAgora().catch(() => []), estado);
  await gravarEstado(estado);
  await mostrar('Notificações ativadas', 'Os próximos alertas para José Bonifácio chegam assim.', { tag: 'a735' });
}

self.addEventListener('message', (ev) => {
  const acao = { comecar, conferir }[ev.data?.tipo];
  if (acao) ev.waitUntil(acao().catch(() => {}));
});
self.addEventListener('periodicsync', (ev) => {
  if (ev.tag === TAREFA) ev.waitUntil(conferir());
});
self.addEventListener('notificationclick', (ev) => {
  ev.notification.close();
  const { url } = ev.notification.data;
  ev.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(async ([janela]) => {
      if (!janela) return self.clients.openWindow(url);
      await janela.focus();
      return janela.navigate(url).catch(() => {}); // página ainda sem este sw.js: basta trazê-la para a frente
    }),
  );
});
