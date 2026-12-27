// Ferramentas do robô: arquivos, rede e avisos.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

/** Momento da execução. AGORA=2026-12-27T14:00Z simula outra data. */
export const AGORA = process.env.AGORA ? Date.parse(process.env.AGORA) : Date.now();
export const AGORA_H = Math.floor(AGORA / 36e5);

/** --so-montar: refaz o site com o que já está guardado, sem usar a internet. */
export const SO_MONTAR = process.argv.includes('--so-montar');

/** Depois disso o robô para de coletar e monta o site com o que tem, em vez de ser morto pelo limite do GitHub. */
const PRAZO = SO_MONTAR ? 0 : Date.now() + (Number(process.env.PRAZO_MIN) || 25) * 6e4;
export const semTempo = () => Date.now() > PRAZO;

export const espera = (ms) => new Promise((r) => setTimeout(r, process.env.SEM_ESPERA ? 0 : ms));
/** Aparece como aviso na página da execução, no GitHub. */
export const aviso = (texto) => console.log(`::warning::${texto}`);

/** Lê um JSON. Arquivo que não existe devolve o padrão; arquivo estragado é erro, para não ser sobrescrito sem ninguém ver. */
export async function lerJson(caminho, padrao) {
  let texto;
  try {
    texto = await readFile(caminho, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return padrao;
    throw e;
  }
  try {
    return JSON.parse(texto);
  } catch {
    throw Error(`${caminho} está estragado. Recupere a versão anterior dele no histórico do repositório.`);
  }
}

/** Grava só se o conteúdo mudou. Devolve se gravou. */
export async function gravar(caminho, texto) {
  const atual = await readFile(caminho, 'utf8').catch(() => null);
  if (atual === texto) return false;
  await writeFile(caminho, texto);
  return true;
}

export const impressao = (conteudo) => createHash('sha256').update(conteudo).digest('hex').slice(0, 8);

/**
 * Busca um JSON com novas tentativas. Respeita a pausa que o servidor pede.
 * @param {(j: any) => boolean} valido diz se a resposta tem o que se espera
 */
export async function buscarJson(url, { tentativas = 4, limite = 120e3, valido = Boolean } = {}) {
  for (let t = 1; ; t++) {
    if (semTempo()) throw Error('acabou o tempo de coleta desta execução');
    const ultima = t >= tentativas;
    let resposta;
    let json;
    try {
      resposta = await fetch(url, { signal: AbortSignal.timeout(limite) });
      json = await resposta.json().catch(() => null);
    } catch (e) {
      if (ultima) throw e;
      await espera(5e3 * t);
      continue;
    }
    if (resposta.ok && valido(json)) return { json, cabecalho: (nome) => Number(resposta.headers.get(nome)) };
    const passageiro = resposta.status >= 500 || resposta.status === 429;
    if (!passageiro || ultima) throw Error(json?.reason || `resposta ${resposta.status}`);
    await espera(Math.min(120e3, 1e3 * (Number(resposta.headers.get('retry-after')) || 30 * t)));
  }
}
