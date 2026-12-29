# Validação A735

Site que compara previsões do Open-Meteo com as medições da estação A735 do INMET (José Bonifácio, SP), mostra uma previsão própria que combina os modelos, com alertas, e a climatologia do lugar desde 1940. Um robô no GitHub Actions coleta os dados e publica o site sozinho. Ele é chamado de hora em hora, no minuto 42, mas o GitHub atrasa ou pula várias dessas chamadas. O repositório só guarda dados novos a cada 5 horas, para não crescer à toa.

## No dia a dia

- **Medições:** nada a fazer. O INMET transmite as leituras da A735 de hora em hora pela rede da Organização Meteorológica Mundial (WIS2), e o robô busca as novas na [cópia aberta dela](https://registry.opendata.aws/wis2-global-cache/). São os mesmos valores da tabela do INMET, menos a radiação, que não é transmitida.
- **Arquivo oficial:** o robô também lê os [arquivos anuais do INMET](https://portal.inmet.gov.br/dadoshistoricos) desde 2007 e confere todo dia se o do ano atual mudou. O mês fechado costuma sair no começo do mês seguinte, e então corrige e completa o que veio antes.
- **Se faltarem horas:** cada leitura transmitida só fica disponível por um ou dois dias. Se o robô perder alguma e você não quiser esperar o arquivo oficial, baixe o CSV na [tabela da A735](https://tempo.inmet.gov.br/TabelaEstacoes/A735) e envie para a pasta `inmet`. Depois que o robô ler, pode apagar.
- **Buracos da estação:** quando a própria estação não mede, o robô baixa o ERA5 todo dia, ajusta à A735 e completa as horas sem medição, com uns 6 dias de atraso. Quando a medição aparece, toma o lugar do ERA5. No site, a chave Completar com ERA5 desliga isso.
- **Previsões:** nada a fazer. Para forçar uma coleta, abra Actions, Atualizar site, Run workflow.
- **Previsão combinada:** a cada execução o robô junta os modelos numa previsão de máxima e mínima para 7 dias, ajusta pelo que ela costuma errar em dias com tempo parecido e anota em `dados/emitidas.json` o que publicou, para o site medir o acerto real dela. A de hoje ainda é corrigida com o que a estação já mediu, no robô e na página. Modelo com rodada de mais de 36 horas fica de fora até se atualizar.
- **Alertas:** o robô anota em `dados/alertas.json` os que publica em cada dia, para a lista de alertas passados. Alerta novo, ou que sobe de nível, vai também para os canais abertos `a735-jose-bonifacio-1` a `-4` do [ntfy.sh](https://ntfy.sh/), um por nível. Não há senha nem conta. Para parar de publicar lá, apague o passo Publicar alerta novo no ntfy em `.github/workflows/robo.yml`.
- **WeatherNext 3:** o Open-Meteo guarda só a rodada mais recente. O robô salva cada uma, e assim as antecedências de 1 a 7 dias vão se formando.

## Se algo falhar

- **Apareceu a faixa laranja no site:** faz mais de 12 horas que o robô não consegue coletar previsões. Abra Actions, veja o erro da última execução e tente Run workflow.
- **O passo Testar o código falhou:** alguma mudança em `site` ou `robo` quebrou uma conta. O site no ar continua o anterior.
- **O passo deploy-pages falhou:** confira se o Pages está ligado (Settings, Pages, Source: GitHub Actions) e rode de novo.
- **O passo que guarda os dados falhou por permissão:** em Settings, Actions, General, Workflow permissions, escolha Read and write permissions.
- **A última medição parou no tempo:** ou a estação está fora do ar, o que é comum, ou a rede da OMM mudou de endereço. Na tabela do INMET dá para ver qual dos dois: se lá houver leituras novas, o problema é o robô.
- **"está estragado":** um arquivo de `dados` ficou ilegível. Recupere a versão anterior dele no histórico do repositório.
- **O robô parou:** o GitHub desliga tarefas agendadas de repositórios públicos após 60 dias sem atividade. Como o robô grava dados todo dia, isso não deve acontecer. Se acontecer, religue em Actions.

## O que tem aqui

| Pasta | O que é |
| --- | --- |
| `site/` | A página: `index.html`, `estilo.css` e um arquivo em `js/` para cada parte (`validacao`, `previsao`, `climatologia`, `contas`, `dados`…). O robô usa alguns deles: `config` tem a estação, os modelos e as variáveis; `dodia` corrige a previsão de hoje com as medições; `estacao` e `bufr` leem as leituras transmitidas; `inmet` lê os CSVs. |
| `robo/` | A coleta (`previsoes`, `observacoes`, `historico`, `era5`), a previsão combinada (`propria`, `combina`, `memoria`, `ajuste`, `margem`, `dodia`, `chuva`, `estendida`), os alertas (`avisos`, `passados`, `notificar`), a climatologia (`clima`, `episodios`, `longa`, `enso`) e a montagem do site (`montar`). `robo.mjs` é o programa principal. |
| `testes/` | Testes das contas, do leitor do INMET e do robô inteiro. |
| `dados/` | O que o robô guardou: medições por ano (`obs`), ERA5 por ano (`era5`), a série antiga desde 1940 (`longa`, com os pluviômetros da SP Águas lidos em 29/12/2026, o índice do El Niño e os modelos de clima), previsões por dia (`dias`) e alertas publicados (`alertas.json`). Não apague. |
| `inmet/` | Porta de entrada para CSVs do INMET, se faltarem horas. |

## Mexer no código

Precisa só do Node 22 ou mais novo, sem instalar nada:

```bash
npm test                            # roda os testes
node robo/robo.mjs --so-montar      # monta o site em _site/ com os dados já guardados, sem internet
python3 -m http.server -d _site     # abre em http://localhost:8000
```

Para trocar ou acrescentar um modelo, edite `MODELOS` em `site/js/config.js`. O robô passa a coletá-lo e, na primeira vez, busca também as previsões antigas que o Open-Meteo tiver dele (`dados/modelos.json` anota quem já passou por isso).

## Publicar em outra conta

1. Crie um repositório público e envie estes arquivos.
2. Em Settings, Pages, escolha **GitHub Actions** no campo Source.
3. Em Actions, abra Atualizar site e clique em Run workflow.

Medições do [INMET](https://portal.inmet.gov.br/), pela rede WIS2 da OMM. Previsões e ERA5 do [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). Fonte Barlow, licença SIL OFL.
