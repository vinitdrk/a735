// Pequenas ferramentas para montar a página.

export const $ = (id) => document.getElementById(id);

/** cria('p', { className: 'nota' }, 'texto', outroElemento) */
export function cria(nome, props = {}, ...filhos) {
  const e = document.createElement(nome);
  for (const [k, x] of Object.entries(props)) {
    if (k === 'cor') e.style.setProperty('--cor', x);
    else if (k in e) e[k] = x;
    else e.setAttribute(k, x);
  }
  e.append(...filhos);
  return e;
}

const SVG = 'http://www.w3.org/2000/svg';
export function svg(nome, atributos = {}, texto) {
  const e = document.createElementNS(SVG, nome);
  for (const [k, x] of Object.entries(atributos)) e.setAttribute(k, x);
  if (texto != null) e.textContent = texto;
  return e;
}

/**
 * Preenche uma tabela. Cada célula é um texto ou { texto, classe }; a primeira de cada linha é o cabeçalho dela.
 * @param {{ classe?: string, celulas: (string|{texto:string,classe?:string})[] }[]} linhas
 */
export function preencherTabela(tabela, cabecalho, linhas) {
  const como = (x) => (typeof x === 'object' && !(x instanceof Node) ? x : { texto: x });
  const celula = (tag, x, extra) => {
    const { texto, classe } = como(x);
    return cria(tag, { className: classe || '', ...extra }, texto);
  };
  tabela.tHead.replaceChildren(cria('tr', {}, ...cabecalho.map((x) => celula('th', x, { scope: 'col' }))));
  tabela.tBodies[0].replaceChildren(
    ...linhas.map(({ classe, celulas }) =>
      cria(
        'tr',
        { className: classe || '' },
        ...celulas.map((x, i) => (i ? celula('td', x) : celula('th', x, { scope: 'row' }))),
      ),
    ),
  );
}

/** Área que rola de lado precisa receber foco, para quem usa o teclado conseguir rolar. */
export function rolagemAcessivel() {
  const ajustar = (area) => {
    const rola = area.scrollWidth > area.clientWidth + 1;
    const nome = `Tabela: ${area.closest('.modulo, dialog').querySelector('h2, h3')?.textContent || 'dados'}, role para o lado`;
    for (const [atributo, valor] of [
      ['tabindex', '0'],
      ['role', 'region'],
      ['aria-label', nome],
    ]) {
      if (rola) area.setAttribute(atributo, valor);
      else area.removeAttribute(atributo);
    }
  };
  const observador = new ResizeObserver((entradas) => entradas.forEach((e) => ajustar(e.target.closest('.rola'))));
  document.querySelectorAll('.rola').forEach((area) => {
    observador.observe(area);
    observador.observe(area.firstElementChild);
  });
}

/** Troca o texto do botão por um instante, para a pessoa saber o que aconteceu. */
export function responder(botao, texto) {
  botao.dataset.texto ??= botao.textContent;
  botao.textContent = texto;
  clearTimeout(botao.espera);
  botao.espera = setTimeout(() => (botao.textContent = botao.dataset.texto), 1800);
}
export async function copiar(botao, texto) {
  try {
    await navigator.clipboard.writeText(texto);
    responder(botao, 'Copiado');
  } catch {
    responder(botao, 'O navegador não deixou copiar');
  }
}
/** Baixa um CSV, dado como texto, ou outro arquivo já pronto. O começo invisível (BOM) faz o Excel reconhecer os acentos. */
export function baixar(nome, conteudo) {
  const csv = () => new Blob(['\ufeff', conteudo], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(conteudo instanceof Blob ? conteudo : csv());
  cria('a', { href: url, download: nome }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10e3);
}
