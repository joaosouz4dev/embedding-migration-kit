import { runBackfill, coverage } from './backfill.js';
import { chunks, queries } from './corpus.js';
import { createDualWriter } from './dual-write.js';
import { createEmbedder } from './embedder.js';
import { measureParity, promotionGate } from './parity.js';
import { createCheckpointStore, createVectorStore } from './store.js';

const line = (title) => console.log(`\n${title}\n${'-'.repeat(title.length)}`);
const pct = (value) => `${(value * 100).toFixed(1)}%`;

const v1 = createEmbedder({ model: 'legacy-embed-v1', dimensions: 64, normalized: true });
const v2 = createEmbedder({
  model: 'next-embed-v2',
  dimensions: 64,
  normalized: true,
  queryPrefix: 'consulta: ',
  documentPrefix: 'documento: ',
});

const store = createVectorStore();
const checkpoints = createCheckpointStore();
const corpus = [...chunks];

line('1. Versoes derivadas da configuracao');
console.log(`v1: ${v1.version}`);
console.log(`v2: ${v2.version}`);

line('2. Estado inicial: acervo indexado apenas na v1');
store.upsertMany(
  corpus.map((chunk) => ({
    chunkId: chunk.id,
    documentId: chunk.documentId,
    vector: v1.embedDocument(chunk.text),
    version: v1.version,
  })),
);
console.log(`vetores na v1: ${store.countByVersion(v1.version)}`);
console.log(`vetores na v2: ${store.countByVersion(v2.version)}`);

line('3. O erro que a versao na chave evita');
// Consulta embutida pela v2 comparada contra o indice da v1: a conta roda,
// nao levanta erro, e o resultado nao tem relacao com similaridade semantica.
const misroutedQuery = queries[0];
const misrouted = store.query({
  vector: v2.embedQuery(misroutedQuery.text),
  version: v1.version,
  topK: 3,
});
const correct = store.query({
  vector: v1.embedQuery(misroutedQuery.text),
  version: v1.version,
  topK: 3,
});
console.log(`consulta: "${misroutedQuery.text}"`);
console.log(`  v1 contra indice v1: ${correct.map((hit) => hit.chunkId).join(', ')}`);
console.log(`  v2 contra indice v1: ${misrouted.map((hit) => hit.chunkId).join(', ')}  <- ruido silencioso`);

try {
  store.query({ vector: v2.embedQuery(misroutedQuery.text), topK: 3 });
} catch (error) {
  console.log(`  busca sem versao explicita: ${error.message}`);
}

line('4. Backfill retomavel: primeira janela, dois lotes de quatro');
const first = await runBackfill({
  chunks: corpus,
  embedder: v2,
  store,
  checkpoints,
  batchSize: 4,
  maxBatches: 2,
  onProgress: ({ migrated, cursor }) => console.log(`  lote gravado, migrados=${migrated}, cursor=${cursor}`),
});
console.log(`parcial: ${first.migrated} chunks, concluido=${first.done}`);
console.log(
  `cobertura bruta=${pct(coverage(corpus, store, v2.version).raw)} ` +
    `ponderada por trafego=${pct(coverage(corpus, store, v2.version).weighted)}`,
);

line('5. Escrita dupla durante a migracao');
const dualWriter = createDualWriter({ primary: v1, secondary: v2, store });
const arriving = {
  id: 'c013',
  documentId: 'politica-reembolso',
  traffic: 70,
  text: 'O estorno no cartao de credito aparece na fatura em ate duas faturas seguintes conforme a operadora do cartao.',
};
corpus.push(arriving);
console.log(`documento novo ${arriving.id}: ${JSON.stringify(dualWriter.ingest(arriving))}`);
console.log(`v1=${store.countByVersion(v1.version)} v2=${store.countByVersion(v2.version)}`);

line('6. Backfill retomado do checkpoint ate o fim');
const resumed = await runBackfill({
  chunks: corpus,
  embedder: v2,
  store,
  checkpoints,
  batchSize: 4,
});
console.log(`migrados nesta janela: ${resumed.migrated}, concluido=${resumed.done}`);
const finalCoverage = coverage(corpus, store, v2.version);
console.log(`cobertura bruta=${pct(finalCoverage.raw)} ponderada=${pct(finalCoverage.weighted)}`);

line('7. Idempotencia: reprocessar sem duplicar');
const before = store.countByVersion(v2.version);
store.upsertMany(
  corpus.slice(0, 4).map((chunk) => ({
    chunkId: chunk.id,
    documentId: chunk.documentId,
    vector: v2.embedDocument(chunk.text),
    version: v2.version,
  })),
);
console.log(`vetores antes=${before} depois de reprocessar quatro=${store.countByVersion(v2.version)}`);

line('8. Paridade em sombra sobre o conjunto congelado');
const parity = measureParity({ queries, from: v1, to: v2, store, k: 5 });
console.log(`sobreposicao media do top-5: ${pct(parity.meanOverlap)}`);
for (const row of parity.rows) {
  console.log(
    `  ${row.queryId} sobreposicao=${pct(row.overlap)} ` +
      `posicao ${row.rankBefore ?? '-'} -> ${row.rankAfter ?? 'fora do top-k'}`,
  );
}
console.log(`regressoes anotadas: ${parity.regressions.length}`);

line('9. Gate de promocao');
const gate = promotionGate({ parity, coverage: finalCoverage });
console.log(`promover: ${gate.promote}`);
if (!gate.promote) {
  for (const reason of gate.reasons) console.log(`  bloqueio: ${reason}`);
  console.log('  a virada fica barrada ate a revisao manual das consultas mais divergentes:');
  for (const row of parity.mostDivergent) {
    console.log(`    ${row.queryId} sobreposicao=${pct(row.overlap)}`);
  }
}

line('10. Rollback continua disponivel');
console.log(
  `indice v1 intacto com ${store.countByVersion(v1.version)} vetores: ` +
    'voltar a leitura para a v1 custa uma mudanca de ponteiro, nao uma reindexacao.',
);
