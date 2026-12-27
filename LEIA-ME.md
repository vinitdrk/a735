# Validação A735

Site que compara previsões do Open-Meteo com as medições da estação A735 do INMET (José Bonifácio, SP), mostra uma previsão própria que combina os modelos e a climatologia da estação. Um robô no GitHub Actions coleta os dados às 2h23, 8h23, 14h23 e 20h23 de Brasília e publica o site sozinho. O horário pode atrasar algumas horas quando o GitHub está cheio.

## No dia a dia

- **Histórico da estação:** nada a fazer. O robô lê os [arquivos anuais do INMET](https://portal.inmet.gov.br/dadoshistoricos) desde 2007 e confere todo dia se o do ano atual mudou. O INMET costuma acrescentar o mês fechado no começo do mês seguinte.
- **Mês atual:** o arquivo anual ainda não tem esses dias. Para vê-los antes, baixe o CSV na [tabela da A735](https://tempo.inmet.gov.br/TabelaEstacoes/A735) e envie para a pasta `inmet`. Depois que o robô ler, pode apagar. O arquivo oficial, quando sai, corrige o que veio dos CSVs.
- **Buracos da estação:** o robô baixa o ERA5 todo dia, ajusta à A735 e completa as horas sem medição, com uns 6 dias de atraso. Quando a medição aparece, toma o lugar do ERA5. No site, a chave Completar com ERA5 desliga isso.
- **Previsões:** nada a fazer. Para forçar uma coleta, abra Actions, Atualizar site, Run workflow.
- **Previsão combinada:** a cada execução o robô junta os modelos numa previsão de máxima e mínima para 7 dias e anota em `dados/emitidas.json` o que publicou, para o site medir o acerto real dela. Modelo com rodada de mais de 36 horas fica de fora até se atualizar.
- **WeatherNext 3:** o Open-Meteo guarda só a rodada mais recente. O robô salva cada uma, e assim as antecedências de 1 a 7 dias vão se formando.

## Se algo falhar

- **Apareceu a faixa laranja no site:** faz mais de 12 horas que o robô não consegue coletar previsões. Abra Actions, veja o erro da última execução e tente Run workflow.
- **O passo Testar o código falhou:** alguma mudança em `site` ou `robo` quebrou uma conta. O site no ar continua o anterior.
- **O passo deploy-pages falhou:** confira se o Pages está ligado (Settings, Pages, Source: GitHub Actions) e rode de novo.
- **O passo que guarda os dados falhou por permissão:** em Settings, Actions, General, Workflow permissions, escolha Read and write permissions.
- **"está estragado":** um arquivo de `dados` ficou ilegível. Recupere a versão anterior dele no histórico do repositório.
- **O robô parou:** o GitHub desliga tarefas agendadas de repositórios públicos após 60 dias sem atividade. Como o robô grava dados todo dia, isso não deve acontecer. Se acontecer, religue em Actions.

## O que tem aqui

| Pasta | O que é |
| --- | --- |
| `site/` | A página: `index.html`, `estilo.css` e um arquivo em `js/` para cada parte (`validacao`, `previsao`, `climatologia`, `contas`, `dados`…). `config.js` tem a estação, os modelos e as variáveis, e vale para o robô também. |
| `robo/` | A coleta (`previsoes`, `observacoes`, `historico`, `era5`), a combinação dos modelos (`combina`, `propria`), a climatologia e a montagem do site (`montar`). `robo.mjs` é o programa principal. |
| `testes/` | Testes das contas, do leitor do INMET e do robô inteiro. |
| `dados/` | O que o robô guardou: medições por ano (`obs`), ERA5 por ano (`era5`) e previsões por dia (`dias`). Não apague. |
| `inmet/` | Porta de entrada dos seus CSVs. |

## Mexer no código

Precisa só do Node 22 ou mais novo, sem instalar nada:

```bash
npm test                            # roda os testes
node robo/robo.mjs --so-montar      # monta o site em _site/ com os dados já guardados, sem internet
python3 -m http.server -d _site     # abre em http://localhost:8000
```

Para trocar ou acrescentar um modelo, edite `MODELOS` em `site/js/config.js`. O robô passa a coletá-lo dali em diante; os dias já guardados não são refeitos.

## Publicar em outra conta

1. Crie um repositório público e envie estes arquivos.
2. Em Settings, Pages, escolha **GitHub Actions** no campo Source.
3. Em Actions, abra Atualizar site e clique em Run workflow.

Medições do [INMET](https://portal.inmet.gov.br/). Previsões e ERA5 do [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). Fonte Barlow, licença SIL OFL.
