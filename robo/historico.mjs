// Lê do arquivo anual do INMET só o CSV da A735, sem baixar o ZIP inteiro.
import { inflateRawSync } from 'node:zlib';

export const enderecoAno = ano => `https://portal.inmet.gov.br/uploads/dadoshistoricos/${ano}.zip`;
const espera = ms => new Promise(r => setTimeout(r, ms));

async function pedir(url, opcoes = {}) {
  for (let t = 0; ; t++) try {
    const r = await fetch(url, { ...opcoes, signal: AbortSignal.timeout(180e3) });
    if (r.status < 500 || t >= 3) return r; await espera(4e3 * (t + 1));
  } catch (e) { if (t >= 3) throw e; await espera(4e3 * (t + 1)) }
}
export async function situacaoAno(ano) { // tamanho e data, para saber se mudou
  const r = await pedir(enderecoAno(ano), { method: 'HEAD' });
  if (!r.ok) throw Error(`INMET respondeu ${r.status} para ${ano}`);
  return { tam: +r.headers.get('content-length') || 0, data: r.headers.get('last-modified') || '' };
}
export async function csvDoAno(ano, estacao = 'A735') {
  const url = enderecoAno(ano), { tam } = await situacaoAno(ano); let inteiro = null, lido = 0;
  const trecho = async (a, b) => {
    if (inteiro) return inteiro.subarray(a, b);
    const r = await pedir(url, { headers: { range: `bytes=${a}-${b - 1}` } });
    const x = Buffer.from(await r.arrayBuffer()); lido += x.length;
    if (r.status === 206) return x; if (!r.ok) throw Error(`INMET respondeu ${r.status} para ${ano}`);
    inteiro = x; return x.subarray(a, b); // servidor sem leitura parcial: veio o arquivo todo
  };
  const fim = await trecho(Math.max(0, tam - 66000), tam), p = fim.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (p < 0) throw Error(`ZIP de ${ano} sem índice`);
  const dir = await trecho(fim.readUInt32LE(p + 16), fim.readUInt32LE(p + 16) + fim.readUInt32LE(p + 12));
  for (let i = 0; i + 46 <= dir.length && dir.readUInt32LE(i) === 0x02014b50;) {
    const nl = dir.readUInt16LE(i + 28), nome = dir.toString('latin1', i + 46, i + 46 + nl);
    if (nome.toUpperCase().includes(`_${estacao}_`)) {
      const met = dir.readUInt16LE(i + 10), comp = dir.readUInt32LE(i + 20), ini = dir.readUInt32LE(i + 42);
      const b = await trecho(ini, Math.min(tam, ini + 30 + nl + 1024 + comp)), d = 30 + b.readUInt16LE(26) + b.readUInt16LE(28);
      const dados = b.subarray(d, d + comp);
      return { nome, lido, texto: new TextDecoder('windows-1252').decode(met === 8 ? inflateRawSync(dados) : dados) };
    }
    i += 46 + nl + dir.readUInt16LE(i + 30) + dir.readUInt16LE(i + 32);
  }
  return { nome: null, lido, texto: '' };
}
