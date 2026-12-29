// Monta a pasta _site/, que vai para o GitHub Pages.
// Os dados saem divididos por mês e com uma impressão digital no nome: o navegador só baixa de novo o que mudou.
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { ANTECEDENCIAS, APIS, FORMATO, INICIO_PREVISOES, MODELOS, N_COLUNAS, VERSAO, WN3 } from '../site/js/config.js';
import { existe } from '../site/js/numeros.js';
import { compactar, escalaDe } from '../site/js/pacote.js';
import { deIso, diaDe, inicioDoDia, iso, mesDe, mesesEntre, primeiroDia } from '../site/js/tempo.js';
import { previsaoAberta } from './aberta.mjs';
import { climatologia } from './clima.mjs';
import { crivo } from './crivo.mjs';
import { episodios } from './episodios.mjs';
import { serieLonga } from './longa.mjs';
import { diasGuardados } from './previsoes.mjs';
import { previsaoPropria } from './propria.mjs';
import { AGORA, aviso, impressao, lerJson } from './util.mjs';

const SAIDA = '_site';
const NOSSOS = new Set(MODELOS.map((m) => m.id));

/** Grava um JSON com a impressão no nome e devolve a impressão. */
async function publicar(nome, objeto) {
  const texto = JSON.stringify(objeto);
  const marca = impressao(texto);
  await writeFile(`${SAIDA}/dados/${nome}.${marca}.json`, texto);
  return marca;
}

/* ---------- previsões ---------- */

/** Reúne os dias guardados em meses: { variável: { mês: { t0, d: { modelo: { antecedência: [...] } } } } } */
async function reunirMeses(futuras) {
  const meses = {};
  const inicioWN3 = {};
  const incluir = (dia, v) => {
    const mes = mesDe(dia);
    const dia1 = primeiroDia(mes);
    for (const [api, modelos] of Object.entries(v))
      for (const [modelo, antecedencias] of Object.entries(modelos)) {
        if (!NOSSOS.has(modelo)) continue; // os aposentados ficam guardados, mas fora do site
        for (const [l, cruas] of Object.entries(antecedencias)) {
          const horas = crivo(api, cruas);
          if (!horas) continue;
          const M = ((meses[api] ??= {})[mes] ??= { t0: inicioDoDia(dia1), d: {} });
          const serie = ((M.d[modelo] ??= {})[l] ??= []);
          horas.forEach((x, i) => {
            if (!existe(x)) return;
            serie[(dia - dia1) * 24 + i] = x;
            if (modelo === WN3 && api === 'temperature_2m')
              inicioWN3[l] = Math.min(inicioWN3[l] ?? Infinity, inicioDoDia(dia) + i);
          });
        }
      }
  };
  for await (const [dia, D] of diasGuardados()) incluir(dia, D.v);
  for (const [dia, v] of futuras) incluir(dia, v);
  return { meses, inicioWN3 };
}

/**
 * "1 dia antes" de quinta só existe na quarta. Até lá o Open-Meteo repete a previsão de agora em todas as antecedências,
 * menos no WeatherNext 3, que não tem rodadas antigas: aqui ele fica igual aos outros. Só muda o site, não os dados guardados.
 */
function completarFuturoDoWN3(meses, hoje) {
  for (const porMes of Object.values(meses))
    for (let dia = hoje + 2; dia <= hoje + 7; dia++) {
      const mes = mesDe(dia);
      const antecedencias = porMes[mes]?.d[WN3];
      if (!antecedencias?.[0]) continue;
      const inicio = (dia - primeiroDia(mes)) * 24;
      for (let l = 1; l < dia - hoje; l++) {
        const serie = (antecedencias[l] ??= []);
        for (let i = inicio; i < inicio + 24; i++)
          if (!existe(serie[i]) && existe(antecedencias[0][i])) serie[i] = antecedencias[0][i];
      }
    }
}

/**
 * Um arquivo por variável, mês e antecedência: a página baixa só a que está na tela.
 * Os 8 arquivos do mês levam a mesma impressão, o que deixa o índice pequeno.
 */
async function publicarPrevisoes(meses) {
  const marcas = {};
  for (const api of APIS) {
    marcas[api] = {};
    await mkdir(`${SAIDA}/dados/${api}`, { recursive: true });
    for (const [mes, { t0, d }] of Object.entries(meses[api] || {})) {
      const textos = ANTECEDENCIAS.map((l) => {
        const series = Object.fromEntries(
          Object.entries(d)
            .filter(([, ls]) => ls[l])
            .map(([modelo, ls]) => [modelo, ls[l]]),
        );
        const escala = escalaDe(Object.values(series));
        return JSON.stringify({
          t0,
          escala,
          d: Object.fromEntries(Object.entries(series).map(([modelo, x]) => [modelo, compactar(x, escala)])),
        });
      });
      const marca = impressao(textos.join());
      await Promise.all(textos.map((texto, l) => writeFile(`${SAIDA}/dados/${api}/${mes}-${l}.${marca}.json`, texto)));
      marcas[api][mes] = marca;
    }
  }
  return marcas;
}

/* ---------- medições ---------- */

/** Um arquivo por mês, em colunas: "medido" é a estação; "era5" só tem o que ela não mediu. */
async function publicarMedicoes(lista, horasEra) {
  await mkdir(`${SAIDA}/dados/obs`, { recursive: true });
  const inicio = primeiroDia(mesDe(deIso(INICIO_PREVISOES) - 10)); // um mês a mais, para a persistência dos primeiros dias
  const porMes = {};
  const incluir = (fonte, hora, r) => {
    const dia = diaDe(hora);
    if (dia < inicio) return;
    const mes = mesDe(dia);
    const M = (porMes[mes] ??= { t0: inicioDoDia(primeiroDia(mes)), medido: null, era5: null });
    M[fonte] ??= Array.from({ length: N_COLUNAS }, () => []);
    r.forEach((x, c) => {
      if (existe(x)) M[fonte][c][hora - M.t0] = x;
    });
  };
  for (const [hora, r] of lista) incluir('medido', hora, r);
  for (const [hora, r] of horasEra) incluir('era5', hora, r);
  const marcas = {};
  for (const [mes, { t0, medido, era5 }] of Object.entries(porMes)) {
    const pacote = (colunas) => colunas && colunas.map((c) => ({ e: escalaDe([c]), v: compactar(c, escalaDe([c])) }));
    marcas[mes] = await publicar(`obs/${mes}`, { t0, medido: pacote(medido), era5: pacote(era5) });
  }
  return marcas;
}

/** Última hora medida de cada coluna, para o site dizer desde quando um sensor está mudo. */
function ultimasMedidas(lista) {
  const ultimas = Array(N_COLUNAS).fill(null);
  for (const [hora, r] of lista)
    r.forEach((x, c) => {
      if (x !== null) ultimas[c] = hora;
    });
  return ultimas;
}

/* ---------- página ---------- */

/** Copia o código para uma pasta com a impressão do conteúdo: versões diferentes nunca se misturam no navegador. */
async function publicarCodigo() {
  const partes = ['estilo.css', 'js', 'fontes'];
  const soma = createHash('sha256');
  for (const nome of await arquivosDe('site', partes)) soma.update(nome).update(await readFile(`site/${nome}`));
  const pasta = `a/${soma.digest('hex').slice(0, 8)}`;
  for (const parte of partes) await cp(`site/${parte}`, `${SAIDA}/${pasta}/${parte}`, { recursive: true });
  for (const parte of ['icones', 'manifest.webmanifest', 'sw.js', 'documentacao.pdf'])
    await cp(`site/${parte}`, `${SAIDA}/${parte}`, { recursive: true });
  return pasta;
}
async function arquivosDe(raiz, partes) {
  const lista = [];
  for (const parte of partes) {
    if (parte.includes('.')) lista.push(parte);
    else for (const nome of (await readdir(`${raiz}/${parte}`)).sort()) lista.push(`${parte}/${nome}`);
  }
  return lista;
}

/** Aponta a página para a pasta do código e embute o índice dos dados, que economiza uma ida ao servidor. */
export function prepararPagina(html, pasta, indice) {
  const embutido = JSON.stringify(indice).replace(/</g, '\\u003c');
  return html
    .replace(/(href|src)="(estilo\.css|js\/|fontes\/)/g, `$1="${pasta}/$2`)
    .replace(/(<script id="indice"[^>]*>)[^<]*(<\/script>)/, (_, abre, fecha) => abre + embutido + fecha);
}

/* ---------- tudo junto ---------- */

export async function montar({ lista, hoje, eras, era5, normalEra, prox, longe, rodadas, futuras }) {
  await rm(SAIDA, { recursive: true, force: true });
  await mkdir(`${SAIDA}/dados`, { recursive: true });

  const { meses, inicioWN3 } = await reunirMeses(futuras);
  const clima = climatologia({ lista, extras: era5?.dias, eras, normalEra });
  // a combinação lê as séries antes de elas serem compactadas
  const arquivos = {};
  const normal = (clima.completa || clima.medida).normal;
  let onda = null; // quando começou a onda de calor em curso
  try {
    const { previsao, combinada, alertas } = await previsaoPropria({
      meses,
      lista,
      hoje,
      era5,
      prox,
      longe,
      rodadas,
      normal,
    });
    arquivos.previsao = await publicar('previsao', previsao);
    if (alertas) arquivos.alertas = await publicar('alertas', alertas);
    const calor = previsao.avisos?.find((a) => a.tipo === 'calor' && a.jaFaz >= 3);
    if (calor && previsao.hoje === iso(hoje)) onda = iso(hoje - calor.jaFaz);
    const aberta = previsaoAberta(previsao, normal);
    await writeFile(`${SAIDA}/previsao.json`, `${JSON.stringify(aberta, null, 1)}\n`);
    const compactas = Object.fromEntries(
      Object.entries(combinada.serie).map(([v, series]) => [v, series.map((s) => compactar(s, 10))]),
    );
    // para os próximos dias vale a previsão de agora: [dia, máxima, mínima]
    const proximos = previsao.prox.map((p) => [deIso(p.dia), p.max?.v ?? null, p.min?.v ?? null]);
    arquivos.combinada = await publicar('combinada', { d0: combinada.d0, escala: 10, serie: compactas, proximos });
  } catch (e) {
    aviso(`previsão combinada: ${e.message}`);
  }
  completarFuturoDoWN3(meses, hoje);
  Object.assign(arquivos, await publicarPrevisoes(meses));
  arquivos.obs = await publicarMedicoes(lista, era5?.horas || []);
  clima.episodios = episodios({ lista, extras: era5?.dias, eras, normal, hoje, onda });
  arquivos.estacao = await publicar('estacao', clima);
  try {
    const longa = await serieLonga({ lista, extras: era5?.dias, eras, completa: clima.completa, hoje });
    if (longa) arquivos.longa = await publicar('longa', longa);
  } catch (e) {
    aviso(`série desde 1940: ${e.message}`);
  }

  const codigo = await publicarCodigo();
  const indice = {
    formato: FORMATO,
    versao: VERSAO,
    codigo,
    geradoEm: AGORA,
    coletadoEm: (await lerJson('dados/estado.json', {})).coletadoEm || null,
    ate: hoje + (futuras.size ? 7 : 1),
    obsDe: lista[0]?.[0] ?? null,
    obsAte: lista.at(-1)?.[0] ?? null,
    ultimas: ultimasMedidas(lista),
    eraAte: era5?.ate ?? null,
    inicioWN3,
    repo: process.env.GITHUB_REPOSITORY || '',
    arquivos,
  };
  await writeFile(`${SAIDA}/dados/indice.json`, JSON.stringify(indice));
  await writeFile(`${SAIDA}/index.html`, prepararPagina(await readFile('site/index.html', 'utf8'), codigo, indice));
  const comPrevisao = mesesEntre(deIso(INICIO_PREVISOES), hoje).filter((m) => meses.temperature_2m?.[m]).length;
  console.log(
    `site montado: ${comPrevisao} meses de previsões, ${lista.length} horas medidas, ${era5?.horas.length ?? 0} completadas pelo ERA5`,
  );
}
