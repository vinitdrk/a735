"""Gera site/documentacao.pdf. Precisa de Python com Playwright e do Chromium:  python3 documentacao/gerar.py
Os números do texto são da data escrita nele. Os do gráfico e das tabelas saem do último site montado (node robo/robo.mjs --so-montar)."""
import glob, json, pathlib
from decimal import ROUND_HALF_UP, Decimal
from playwright.sync_api import sync_playwright

raiz = pathlib.Path(__file__).resolve().parent.parent
ler = lambda nome: json.load(open(glob.glob(f'{raiz}/_site/dados/{nome}.*.json')[0]))
erro, episodios, longa = ler('previsao')['erro'], ler('estacao')['episodios'], ler('longa')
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
    placar = [('Subida', 62, 56, 40, 32), ('Queda', 47, 42, 38, 31), ('Ar seco', 24, 21, 36, 19), ('Frio', 55, 44, 40, 32), ('Calor', 26, 19, 26, 18), ('Chuva forte', 34, 16, 37, 18), ('Temporal', 28, 9, 31, 9), ('Geada', 5, 4, 4, 2)]
    pct = lambda a, c: f'{c} de {a} ({round(100 * c / a)}%)' if a >= 10 else f'{c} de {a}'
    return tabela(['Alerta', '1 dia antes', '5 dias antes'], [[n, pct(a, b), pct(c, d)] for n, a, b, c, d in placar]) + '<p>A chuva acumulada foi medida à parte: das 172 rodadas com alerta, 100 se confirmaram (58%).</p>'


def ondas():
    pico = lambda o: f'≈ {br(o["valor"], 0)} °C' if o.get('estimado') else br(o['valor']) + ' °C'
    linhas = [[f'{data(o["de"])} a {data(o["ate"])}' + (' (em curso)' if o.get('emCurso') else ''), o['dias'], pico(o), '+' + br(o['desvio']) + ' °C', o['doEra'] or '–'] for o in episodios['calor'][:6]]
    return '<h3>As maiores ondas de calor</h3>' + tabela(['Período', 'Dias', 'Maior máxima', 'Desvio médio', 'Dias do ERA5'], linhas)


def anomalias():
    anos, t, x0, largura, y0, altura = longa['anos'], longa['tendencia']['med'], 34, 596, 10, 150
    alto, baixo, de, n = 2, -3, longa['de'], t['futuro'][-1][0] - longa['de'] + 1
    x = lambda ano: x0 + largura * (ano - de + .5) / n
    y = lambda v: y0 + altura * (alto - v) / (alto - baixo)
    partes = [f'<path d="M{x0} {y(v):.1f}h{largura}" stroke="{"#59626a" if v == 0 else "#dfe3e5"}"/><text class="s" x="{x0 - 7}" y="{y(v) + 4:.1f}" font-size="11" text-anchor="end">{br(v, 0)}</text>' for v in range(baixo, alto + 1)]
    partes += [f'<text class="s" x="{x(a):.1f}" y="{y0 + altura + 16}" font-size="11" text-anchor="middle">{a}</text>' for a in range(1940, 2041, 10)]
    faixa = [(x(a), y(c)) for a, _, _, c in t['futuro']] + [(x(a), y(b)) for a, _, b, _ in reversed(t['futuro'])]
    partes.append(f'<path d="M{" L".join(f"{a:.1f} {b:.1f}" for a, b in faixa)}Z" fill="#15181b" opacity=".13"/>')
    for ano, A in anos.items():
        v = A['med']
        partes.append(f'<rect x="{x(int(ano)) - 2.2:.1f}" y="{min(y(0), y(v)):.1f}" width="4.4" height="{max(.6, abs(y(v) - y(0))):.1f}" fill="{"#d95a17" if v >= 0 else "#1f6fcb"}" opacity="{.35 if A.get("parcial") else 1 if A["fonte"] == "a735" else .55}"/>')
    partes.append(f'<path d="M{x(t["desde"]):.1f} {y(t["linha"][0]):.1f}L{x(t["ate"]):.1f} {y(t["linha"][1]):.1f}" stroke="#15181b" stroke-width="2"/>')
    partes.append(f'<path d="M{x(t["ate"]):.1f} {y(t["linha"][1]):.1f}L{x(t["futuro"][-1][0]):.1f} {y(t["futuro"][-1][1]):.1f}" stroke="#15181b" stroke-width="2" stroke-dasharray="4 3"/>')
    return f'<svg viewBox="0 0 640 182" role="img" aria-label="Desvio da temperatura média de cada ano desde 1940, com a tendência e a projeção até 2040">{"".join(partes)}</svg>'


def decadas():
    linhas = []
    for d in range(1940, 2030, 10):
        lista = [A for a, A in longa['anos'].items() if d <= int(a) < d + 10 and not A.get('parcial')]
        m = lambda v: sum(A[v] for A in lista) / len(lista)
        linhas.append([str(d) if len(lista) == 10 else f'{d} a {d + len(lista) - 1}', br(longa['normal'][0] + m('max')) + ' °C', br(longa['normal'][1] + m('min')) + ' °C', f'{round(m("mm")):,}'.replace(',', '.') + ' mm', round(m('quentes')), round(m('frias')), round(m('frentes'))])
    return tabela(['Década', 'Máxima', 'Mínima', 'Chuva no ano', 'Dias ≥ 35 °C', 'Madrugadas ≤ 10 °C', 'Frentes'], linhas)


sinal = lambda x, casas=1: ('' if br(x, casas).startswith('−') or float(br(x, casas).replace(',', '.')) == 0 else '+') + br(x, casas).replace('−0,0', '0,0')


def seculo():
    S, (mx, mn, _) = longa['seculo'], longa['normal']
    milhar = lambda x: f'{x:,}'.replace(',', '.')
    linhas = []
    for nome, v, base in (('Temperatura média (°C)', 'med', (mx + mn) / 2), ('Máxima (°C)', 'max', mx), ('Mínima (°C)', 'min', mn)):
        t = [float(br(base + x).replace(',', '.')) for x in S[v]]
        linhas.append([nome, *map(br, t[:3]), f'{br(t[3])} a {br(t[4])}', sinal(t[2] - t[0])])
        if v == 'med':
            linhas.append(['Anomalia da média (°C)', *(sinal(x, 2) for x in S[v][:3]), f'{sinal(S[v][3], 2)} a {sinal(S[v][4], 2)}', sinal(S[v][2] - S[v][0], 2)])
    for nome, v in (('Dias ≥ 35 °C', 'quentes'), ('Madrugadas ≤ 10 °C', 'frias'), ('Chuva (mm)', 'mm')):
        t = S[v]
        linhas.append([nome, *map(milhar, t[:3]), f'{milhar(t[3])} a {milhar(t[4])}', sinal(t[2] - t[0], 0)])
    return tabela(['Por ano', 'Anos 1940', f'{S["anos"][2]} a {S["anos"][3]}', str(S['anos'][4]), '8 de cada 10 anos', 'Diferença'], linhas)


def enso():
    nomes = {1: 'El Niño fraco', 2: 'El Niño moderado', 3: 'El Niño intenso', 0: 'Neutro', -1: 'La Niña fraca', -2: 'La Niña moderada', -3: 'La Niña intensa'}
    linhas = []
    for tipo, nome in nomes.items():
        anos = [a for a in longa['enso']['anos'] if a['tipo'] == tipo]
        m = lambda v: sum(a[v] for a in anos) / len(anos)
        linhas.append([nome, len(anos), sinal(m('max')) + ' °C', sinal(m('min')) + ' °C', sinal(m('mm'), 0) + '%', sinal(m('inverno'), 0) + '%'])
    return tabela(['Tipo de ano', 'Anos', 'Máxima', 'Mínima', 'Chuva no ano', 'De julho a setembro'], linhas)


html = (raiz / 'documentacao/documentacao.html').read_text()
for marca, conteudo in (('GRAFICO', grafico()), ('TABELA_ERRO', erros()), ('TABELA_ALERTAS', alertas()), ('TABELA_EPISODIOS', ondas()), ('GRAFICO_ANOS', anomalias()), ('TABELA_DECADAS', decadas()), ('TABELA_SECULO', seculo()), ('TABELA_ENSO', enso())):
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
