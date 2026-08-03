# embedding-migration-kit

Kit executável que demonstra como migrar de um modelo de embedding para outro sem reindexar o acervo inteiro de uma vez: versionamento do vetor, backfill retomável, escrita dupla na ingestão e um harness de paridade que decide a virada por medição em vez de sensação.

Artigo completo: https://joaovictorsouza.dev/blog/migrar-embeddings-sem-reindexar-tudo-de-uma-vez

## O problema

Um vetor não é propriedade do texto, é função do par texto e modelo. No instante em que a aplicação passa a embutir a pergunta com o modelo novo contra um índice que ainda tem os vetores antigos, o retrieval não degrada aos poucos: ele vira ruído, sem erro, sem exceção e sem log. Reindexar tudo antes de trocar resolve o problema errado, porque o acervo não fica parado esperando o backfill terminar.

## O que o kit faz

- Deriva a versão do embedding de tudo que muda o vetor: modelo, dimensão, normalização e prefixos de consulta e documento.
- Guarda a versão como parte da chave do store, de modo que dois espaços vetoriais convivem sem se misturar.
- Recusa qualquer busca sem versão explícita, porque uma única consulta esquecida devolve o índice misto.
- Roda o backfill em lotes com checkpoint durável, retomável e idempotente na escrita, priorizando os chunks de maior tráfego.
- Escreve nas duas versões durante a migração, com a primária abortando a operação em caso de falha e a secundária apenas reenfileirando.
- Mede paridade em sombra sobre um conjunto congelado de consultas reais e bloqueia a promoção quando a cobertura ponderada, a sobreposição do top-k ou as regressões anotadas não passam do limiar.

## Requisitos

Node.js 20 ou superior. O kit não tem dependências e não faz chamada de rede: o embedder é determinístico e roda offline, então não é preciso chave de API para executar nada aqui.

## Instalação e execução

```bash
git clone https://github.com/joaosouz4dev/embedding-migration-kit.git
cd embedding-migration-kit
npm run demo
```

Para rodar os testes:

```bash
npm test
```

## O que a demo mostra

A demo percorre a migração inteira em dez passos, sobre um acervo de atendimento com doze chunks e oito consultas reais anotadas:

1. As duas versões derivadas da configuração de cada modelo.
2. O acervo indexado apenas na versão antiga.
3. A consulta embutida pelo modelo novo comparada contra o índice antigo, que devolve resultados diferentes sem levantar erro, e a busca sem versão explícita sendo recusada.
4. O backfill parando no meio, com checkpoint gravado e cobertura ponderada por tráfego já em 90 por cento enquanto a cobertura bruta está em 67 por cento.
5. Um documento novo entrando durante a migração e sendo escrito nas duas versões.
6. O backfill retomando do checkpoint e concluindo, inclusive o documento que chegou depois.
7. O reprocessamento de um lote já migrado sobrescrevendo a mesma linha em vez de duplicar.
8. A paridade medida em sombra, com a sobreposição do top-k e a mudança de posição do trecho correto por consulta.
9. O gate de promoção barrando a virada e listando as consultas mais divergentes para revisão manual.
10. O índice antigo intacto, mostrando que o rollback custa uma mudança de ponteiro e não uma reindexação.

O embedder incluído é um hash determinístico, não um modelo treinado, então o passo 8 termina com regressões e o gate bloqueia a promoção. Esse é o comportamento correto do harness: ele existe justamente para barrar a virada quando o retrieval da versão nova piora, e o exemplo exercita esse caminho em vez do caminho feliz. Trocando o embedder por chamadas a um provedor real, o mesmo fluxo mede paridade de verdade.

## Estrutura

```text
src/
  version.js        derivacao da versao a partir da configuracao do modelo
  embedder.js       embedder deterministico offline e similaridade de cosseno
  store.js          store vetorial com versao na chave e checkpoints
  backfill.js       backfill em lotes retomavel e calculo de cobertura
  dual-write.js     escrita dupla com primaria obrigatoria e secundaria tolerada
  parity.js         harness de paridade e gate de promocao
  corpus.js         acervo e conjunto congelado de consultas de exemplo
  demo.js           migracao ponta a ponta em dez passos
  migration.test.js testes das invariantes da migracao
```

## Adaptando para um provedor real

Substitua `createEmbedder` por um cliente do seu provedor mantendo a mesma interface (`version`, `embedDocument`, `embedDocuments`, `embedQuery`) e troque `createVectorStore` pelo seu banco vetorial, garantindo que o filtro por `version` seja obrigatório na camada de acesso. O restante do fluxo, incluindo backfill, escrita dupla, paridade e gate, continua valendo sem alteração.

## Licença

MIT. Veja o arquivo [LICENSE](LICENSE).
