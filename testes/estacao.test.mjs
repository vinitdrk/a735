import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { lerBufr } from '../site/js/bufr.js';
import { COL } from '../site/js/config.js';
import { leituraDaMensagem, leiturasTransmitidas } from '../site/js/estacao.js';
import { DA_A735, DE_OUTRA, comData } from './mensagens.mjs';

const HORA = Date.UTC(2026, 11, 27, 16) / 36e5;

test('a mensagem transmitida dá os mesmos valores da tabela do INMET', () => {
  assert.deepEqual(leituraDaMensagem(DA_A735), [HORA, [34.9, 35.2, 33.5, 49, 22.5, 965.3, 1.8, 278, 4.1, null, null]]);
});

test('lê a chuva quando o sensor funciona', () => {
  const chuva = lerBufr(DE_OUTRA).find(([descritor]) => descritor === 13011);
  assert.equal(chuva[1], 5.3);
});

test('recusa outra estação, mensagem cortada e o que não é BUFR', () => {
  assert.throws(() => leituraDaMensagem(DE_OUTRA), /outra estação/);
  assert.throws(() => lerBufr(DA_A735.subarray(0, 200)), /cortado/);
  assert.throws(() => lerBufr(Buffer.from('<html>erro</html>')), /não é uma mensagem/);
});

test('busca só as horas que interessam e fica com o último envio de cada uma', async () => {
  const pedidos = [];
  const servidor = createServer((pedido, resposta) => {
    const url = new URL(pedido.url, 'http://x');
    if (url.searchParams.has('list-type')) {
      const prefixo = url.searchParams.get('prefix');
      const entrada = (nome, envio) =>
        `<Contents><Key>${prefixo}${nome}.bufr4</Key><LastModified>${envio}</LastModified><Size>271</Size></Contents>`;
      const entradas = [
        entrada('20261227T140000', '2026-12-27T14:28:15.000Z'),
        entrada('20261227T150000', '2026-12-27T15:28:19.000Z'),
        entrada('20261227T160000', '2026-12-27T16:28:31.000Z'),
        entrada('20261227T160000-1', '2026-12-27T17:10:00.000Z'),
      ];
      return resposta.end(`<ListBucketResult>${entradas.join('')}</ListBucketResult>`);
    }
    pedidos.push(url.pathname.split('_').at(-1));
    if (url.pathname.includes('T150000')) resposta.statusCode = 503;
    resposta.end(comData(DA_A735, HORA));
  }).listen(0);
  try {
    const nuvem = `http://127.0.0.1:${servidor.address().port}`;
    const { leituras, falhas } = await leiturasTransmitidas((hora) => hora > HORA - 2, nuvem);
    assert.deepEqual(pedidos.sort(), ['20261227T150000.bufr4', '20261227T160000-1.bufr4']);
    assert.equal(leituras.length, 1);
    assert.equal(leituras[0][1][COL.temp], 34.9);
    assert.equal(falhas, 1);
  } finally {
    servidor.close();
  }
});
