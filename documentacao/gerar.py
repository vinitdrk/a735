"""Gera site/documentacao.pdf. Precisa de Python com Playwright e do Chromium:  python3 documentacao/gerar.py
Os números do texto são da data escrita nele. Os do gráfico e das tabelas saem do último site montado (node robo/robo.mjs --so-montar)."""
import glob, json, pathlib
from decimal import ROUND_HALF_UP, Decimal
from playwright.sync_api import sync_playwright

raiz = pathlib.Path(__file__).resolve().parent.parent
ler = lambda nome: json.load(open(glob.glob(f'{raiz}/_site/dados/{nome}.*.json')[0]))
erro, episodios = ler('previsao')['erro'], ler('estacao')['episodios']
# arredonda 1,15 para 1,2, como o site
br = lambda x, casas=1: str(Decimal(str(x)).quantize(Decimal(1).scaleb(-casas), ROUND_HALF_UP)).replace('.', ',').replace('-', '−')
data = lambda s: '/'.join(reversed(s.split('-')))


def grafico():
    partes = []
    for i, (v, nome) in enumerate((('max', 'Máxima'), ('min', 'Mínima'))):
        x0, largura, y0, altura, teto = 26 + i * 330, 262, 34, 116, 3
        x = lambda k: x0 + largura * k / 7
        y = lambda e: y0 + altura * (1 - e / teto)
        partes.append(f'<text x="{x0}" y="16" font-size="13" font-weight="600">{nome}: erro médio (°C)</text>')
        for e in range(teto + 1):
            partes.append(f'<path d="M{x0} {y(e):.1f}h{largura}" stroke="#dfe3e5"/><text class="s" x="{x0 - 7}" y="{y(e) + 4:.1f}" font-size="11" text-anchor="end">{e}</text>')
        for k in range(8):
            partes.append(f'<text class="s" x="{x(k):.1f}" y="{y0 + altura + 17}" font-size="11" text-anchor="middle">{k}</text>')
        partes.append(f'<text class="s" x="{x0 + largura / 2}" y="{y0 + altura + 33}" font-size="11" text-anchor="middle">dias de antecedência</text>')
        for chave, cor, rotulo, desloca in (('cru', '#59626a', 'Melhor modelo', -12), ('mae', '#1f6fcb', 'Combinada', 20)):
            pontos = [(x(k), y(e['cru'][1] if chave == 'cru' else e['mae'])) for k, e in enumerate(erro[v])]
            partes.append(f'<path d="M{" L".join(f"{a:.1f} {b:.1f}" for a, b in pontos)}" fill="none" stroke="{cor}" stroke-width="2.4" stroke-linejoin="round"/>')
            partes += [f'<circle cx="{a:.1f}" cy="{b:.1f}" r="3.2" fill="{cor}" stroke="#fff"/>' for a, b in pontos]
            a, b = pontos[4]
            partes.append(f'<text x="{a:.1f}" y="{b + desloca:.1f}" font-size="11.5" font-weight="600" text-anchor="middle" style="fill:{cor}">{rotulo}</text>')
    return f'<svg viewBox="0 0 640 188" role="img" aria-label="Erro médio da combinada e do melhor modelo, por antecedência">{"".join(partes)}</svg>'


def tabela(cabecalho, linhas, classe='n'):
    corpo = ''.join(f'<tr><th>{l[0]}</th>' + ''.join(f'<td>{c}</td>' for c in l[1:]) + '</tr>' for l in linhas)
    return f'<table class="{classe}"><thead><tr>{"".join(f"<th>{c}</th>" for c in cabecalho)}</tr></thead><tbody>{corpo}</tbody></table>'


def erros():
    linha = lambda k: [f'{k} dia' + 's' * (k > 1) if k else 'Próprio dia'] + [c for v in ('max', 'min') for c in (br(erro[v][k]['mae']) + ' °C', f'{erro[v][k]["ate2"]}%')]
    return tabela(['Antecedência', 'Erro na máxima', 'Até 2 °C', 'Erro na mínima', 'Até 2 °C'], [linha(k) for k in (0, 1, 3, 5, 7)])


def alertas():
    # avisos e confirmados com 1 e 5 dias de antecedência, da conferir() de robo/avisos.mjs, em 29/12/2026
    placar = [('Subida', 60, 56, 40, 32), ('Queda', 47, 42, 38, 30), ('Ar seco', 24, 21, 36, 19), ('Frio', 55, 43, 40, 31), ('Calor', 25, 18, 22, 16), ('Chuva forte', 34, 16, 37, 18), ('Temporal', 28, 9, 31, 9), ('Geada', 5, 4, 4, 2)]
    pct = lambda a, c: f'{c} de {a} ({round(100 * c / a)}%)' if a >= 10 else f'{c} de {a}'
    return tabela(['Alerta', '1 dia antes', '5 dias antes'], [[n, pct(a, b), pct(c, d)] for n, a, b, c, d in placar]) + '<p>A chuva acumulada foi medida à parte: das 172 rodadas com alerta, 100 se confirmaram (58%).</p>'


def ondas():
    linhas = [[f'{data(o["de"])} a {data(o["ate"])}' + (' (em curso)' if o.get('emCurso') else ''), o['dias'], br(o['valor']) + ' °C', '+' + br(o['desvio']) + ' °C', o['doEra'] or '–'] for o in episodios['calor'][:6]]
    return '<h3>As maiores ondas de calor</h3>' + tabela(['Período', 'Dias', 'Maior máxima', 'Desvio médio', 'Dias do ERA5'], linhas)


html = (raiz / 'documentacao/documentacao.html').read_text()
for marca, conteudo in (('GRAFICO', grafico()), ('TABELA_ERRO', erros()), ('TABELA_ALERTAS', alertas()), ('TABELA_EPISODIOS', ondas())):
    assert html.count(f'<!--{marca}-->') == 1
    html = html.replace(f'<!--{marca}-->', conteudo)
pronto = raiz / 'documentacao/pronto.html'
pronto.write_text(html)
rodape = '<div style="width:100%;margin:0 21mm;font:8.5pt Arial;color:#59626a;display:flex;justify-content:space-between"><span>A735: como o site funciona</span><span class="pageNumber"></span></div>'
with sync_playwright() as p:
    navegador = p.chromium.launch()
    pagina = navegador.new_page()
    pagina.goto(pronto.as_uri())
    pagina.evaluate('document.fonts.ready')
    pagina.pdf(path=raiz / 'site/documentacao.pdf', prefer_css_page_size=True, print_background=True, tagged=True, outline=True,
               display_header_footer=True, header_template='<span></span>', footer_template=rodape)
pronto.unlink()
