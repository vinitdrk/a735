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
  const chave = ev.request.mode === 'navigate' ? self.registration.scope : ev.request.url;
  // o GitHub manda guardar tudo por 10 minutos; "no-cache" pergunta sempre se mudou, e a resposta costuma ser só "não"
  const rede = fetch(ev.request, { cache: 'no-cache' }).then(async (resposta) => {
    if (resposta.ok) await caixa.put(chave, resposta.clone());
    return resposta;
  });
  ev.waitUntil(rede.catch(() => {}));
  const copia = await caixa.match(chave);
  if (!copia) return rede;
  const demora = new Promise((resolver) => setTimeout(() => resolver(copia), PACIENCIA));
  return Promise.race([rede.catch(() => copia), demora]);
}
