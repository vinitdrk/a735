// Lê do arquivo anual do INMET só o CSV da estação, sem baixar o ZIP inteiro (são mais de 100 MB com todas as estações).
import { inflateRawSync } from 'node:zlib';
import { ESTACAO } from '../site/js/config.js';
import { espera } from './util.mjs';

const endereco = (ano) => `https://portal.inmet.gov.br/uploads/dadoshistoricos/${ano}.zip`;

async function pedir(url, opcoes = {}) {
  for (let t = 1; ; t++) {
    try {
      const r = await fetch(url, { ...opcoes, signal: AbortSignal.timeout(180e3) });
      if (r.status < 500 || t > 3) return r;
    } catch (e) {
      if (t > 3) throw e;
    }
    await espera(4e3 * t);
  }
}

/** Tamanho e data do arquivo, para saber se mudou. */
export async function situacaoAno(ano) {
  const r = await pedir(endereco(ano), { method: 'HEAD' });
  if (!r.ok) throw Error(`INMET respondeu ${r.status} para ${ano}`);
  return { tam: Number(r.headers.get('content-length')) || 0, data: r.headers.get('last-modified') || '' };
}

const FIM_DO_INDICE = Buffer.from([0x50, 0x4b, 5, 6]);
const ENTRADA = 0x02014b50;

/** O ZIP guarda o índice no fim: lê o índice, acha a estação e pede só o trecho dela. */
export async function csvDoAno(ano, { tam }) {
  const url = endereco(ano);
  let inteiro = null;
  const trecho = async (a, b) => {
    if (inteiro) return inteiro.subarray(a, b);
    const r = await pedir(url, { headers: { range: `bytes=${a}-${b - 1}` } });
    if (!r.ok) throw Error(`INMET respondeu ${r.status} para ${ano}`);
    const bytes = Buffer.from(await r.arrayBuffer());
    if (r.status === 206) return bytes;
    inteiro = bytes; // servidor sem leitura parcial: veio o arquivo todo
    return bytes.subarray(a, b);
  };

  const fim = await trecho(Math.max(0, tam - 66000), tam);
  const p = fim.lastIndexOf(FIM_DO_INDICE);
  if (p < 0) throw Error(`ZIP de ${ano} sem índice`);
  const inicioIndice = fim.readUInt32LE(p + 16);
  const indice = await trecho(inicioIndice, inicioIndice + fim.readUInt32LE(p + 12));

  for (let i = 0; i + 46 <= indice.length && indice.readUInt32LE(i) === ENTRADA;) {
    const tamNome = indice.readUInt16LE(i + 28);
    const nome = indice.toString('latin1', i + 46, i + 46 + tamNome);
    if (nome.toUpperCase().includes(`_${ESTACAO.codigo}_`)) {
      const comprimido = indice.readUInt16LE(i + 10) === 8;
      const tamDados = indice.readUInt32LE(i + 20);
      const inicio = indice.readUInt32LE(i + 42);
      const bloco = await trecho(inicio, Math.min(tam, inicio + 30 + tamNome + 1024 + tamDados));
      const pulo = 30 + bloco.readUInt16LE(26) + bloco.readUInt16LE(28);
      const dados = bloco.subarray(pulo, pulo + tamDados);
      return { nome, texto: new TextDecoder('windows-1252').decode(comprimido ? inflateRawSync(dados) : dados) };
    }
    i += 46 + tamNome + indice.readUInt16LE(i + 30) + indice.readUInt16LE(i + 32);
  }
  return { nome: null, texto: '' };
}
