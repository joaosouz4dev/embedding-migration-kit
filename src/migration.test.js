import assert from 'node:assert/strict';
import test from 'node:test';

import { coverage, runBackfill } from './backfill.js';
import { chunks, queries } from './corpus.js';
import { createDualWriter } from './dual-write.js';
import { cosine, createEmbedder } from './embedder.js';
import { measureParity, promotionGate } from './parity.js';
import { createCheckpointStore, createVectorStore } from './store.js';
import { embeddingVersion } from './version.js';

const makeV1 = () => createEmbedder({ model: 'legacy-embed-v1', dimensions: 64, normalized: true });
const makeV2 = () =>
  createEmbedder({
    model: 'next-embed-v2',
    dimensions: 64,
    normalized: true,
    queryPrefix: 'consulta: ',
    documentPrefix: 'documento: ',
  });

const seedV1 = (store, embedder, corpus) =>
  store.upsertMany(
    corpus.map((chunk) => ({
      chunkId: chunk.id,
      documentId: chunk.documentId,
      vector: embedder.embedDocument(chunk.text),
      version: embedder.version,
    })),
  );

test('a versao muda quando qualquer parametro que altera o vetor muda', () => {
  const base = { model: 'embed', dimensions: 64, normalized: true };

  assert.equal(embeddingVersion(base), embeddingVersion({ ...base }));
  assert.notEqual(embeddingVersion(base), embeddingVersion({ ...base, dimensions: 128 }));
  assert.notEqual(embeddingVersion(base), embeddingVersion({ ...base, normalized: false }));
  assert.notEqual(embeddingVersion(base), embeddingVersion({ ...base, queryPrefix: 'q: ' }));
  assert.notEqual(embeddingVersion(base), embeddingVersion({ ...base, model: 'outro' }));
});

test('modelos diferentes produzem espacos diferentes para o mesmo texto', () => {
  const v1 = makeV1();
  const v2 = makeV2();
  const text = chunks[0].text;

  const sameModel = cosine(v1.embedDocument(text), v1.embedDocument(text));
  const crossModel = cosine(v1.embedDocument(text), v2.embedDocument(text));

  assert.ok(sameModel > 0.999, 'o mesmo modelo e deterministico para o mesmo texto');
  assert.ok(
    Math.abs(crossModel) < 0.5,
    `cosseno entre espacos diferentes nao deveria indicar similaridade, obteve ${crossModel}`,
  );
});

test('a busca exige versao explicita', () => {
  const store = createVectorStore();
  const v1 = makeV1();
  seedV1(store, v1, chunks);

  assert.throws(() => store.query({ vector: v1.embedQuery('reembolso'), topK: 3 }), /version/);
});

test('a busca filtrada nunca devolve vetor de outra versao', () => {
  const store = createVectorStore();
  const v1 = makeV1();
  const v2 = makeV2();

  seedV1(store, v1, chunks);
  store.upsertMany(
    chunks.map((chunk) => ({
      chunkId: chunk.id,
      documentId: chunk.documentId,
      vector: v2.embedDocument(chunk.text),
      version: v2.version,
    })),
  );

  assert.equal(store.countByVersion(v1.version), chunks.length);
  assert.equal(store.countByVersion(v2.version), chunks.length);

  const hits = store.query({ vector: v2.embedQuery('reembolso'), version: v2.version, topK: 20 });
  assert.equal(hits.length, Math.min(20, chunks.length));
});

test('o backfill retoma do checkpoint sem pular nem duplicar chunk', async () => {
  const store = createVectorStore();
  const checkpoints = createCheckpointStore();
  const v2 = makeV2();

  const first = await runBackfill({
    chunks,
    embedder: v2,
    store,
    checkpoints,
    batchSize: 3,
    maxBatches: 2,
  });

  assert.equal(first.done, false);
  assert.equal(first.migrated, 6);
  assert.equal(store.countByVersion(v2.version), 6);

  const resumed = await runBackfill({ chunks, embedder: v2, store, checkpoints, batchSize: 3 });

  assert.equal(resumed.done, true);
  assert.equal(store.countByVersion(v2.version), chunks.length);
  assert.equal(first.migrated + resumed.migrated, chunks.length);
});

test('reprocessar um lote ja migrado sobrescreve em vez de duplicar', async () => {
  const store = createVectorStore();
  const checkpoints = createCheckpointStore();
  const v2 = makeV2();

  await runBackfill({ chunks, embedder: v2, store, checkpoints, batchSize: 4 });
  const total = store.countByVersion(v2.version);

  store.upsertMany(
    chunks.slice(0, 4).map((chunk) => ({
      chunkId: chunk.id,
      documentId: chunk.documentId,
      vector: v2.embedDocument(chunk.text),
      version: v2.version,
    })),
  );

  assert.equal(store.countByVersion(v2.version), total);
});

test('o backfill prioriza os chunks de maior trafego', async () => {
  const store = createVectorStore();
  const checkpoints = createCheckpointStore();
  const v2 = makeV2();

  await runBackfill({ chunks, embedder: v2, store, checkpoints, batchSize: 3, maxBatches: 1 });

  const partial = coverage(chunks, store, v2.version);
  assert.ok(
    partial.weighted > partial.raw,
    `cobertura ponderada (${partial.weighted}) deveria superar a bruta (${partial.raw})`,
  );
});

test('a escrita dupla grava o chunk novo nas duas versoes', () => {
  const store = createVectorStore();
  const v1 = makeV1();
  const v2 = makeV2();
  const writer = createDualWriter({ primary: v1, secondary: v2, store });

  const result = writer.ingest({ id: 'novo', documentId: 'doc', traffic: 1, text: 'texto novo' });

  assert.deepEqual(result, { primary: 'written', secondary: 'written' });
  assert.ok(store.hasChunk('novo', v1.version));
  assert.ok(store.hasChunk('novo', v2.version));
});

test('falha na secundaria reenfileira sem abortar a ingestao', () => {
  const store = createVectorStore();
  const v1 = makeV1();
  const brokenSecondary = {
    version: 'quebrada@0000',
    embedDocument: () => {
      throw new Error('provedor indisponivel');
    },
  };
  const writer = createDualWriter({ primary: v1, secondary: brokenSecondary, store });

  const result = writer.ingest({ id: 'novo', documentId: 'doc', traffic: 1, text: 'texto novo' });

  assert.deepEqual(result, { primary: 'written', secondary: 'requeued' });
  assert.ok(store.hasChunk('novo', v1.version), 'a versao primaria precisa ter sido gravada');
  assert.equal(writer.pendingSecondary().length, 1);
});

test('paridade contra a propria versao e perfeita e sem regressao', async () => {
  const store = createVectorStore();
  const checkpoints = createCheckpointStore();
  const v1 = makeV1();

  seedV1(store, v1, chunks);
  await runBackfill({ chunks, embedder: v1, store, checkpoints, batchSize: 4 });

  const parity = measureParity({ queries, from: v1, to: v1, store, k: 5 });

  assert.equal(parity.meanOverlap, 1);
  assert.equal(parity.regressions.length, 0);
});

test('o gate bloqueia quando a cobertura ponderada esta baixa', () => {
  const gate = promotionGate({
    parity: { meanOverlap: 0.9, regressions: [] },
    coverage: { raw: 0.4, weighted: 0.5 },
  });

  assert.equal(gate.promote, false);
  assert.match(gate.reasons.join(' '), /cobertura ponderada/);
});

test('o gate bloqueia quando existe regressao anotada', () => {
  const gate = promotionGate({
    parity: { meanOverlap: 0.95, regressions: [{ queryId: 'q1' }] },
    coverage: { raw: 1, weighted: 1 },
  });

  assert.equal(gate.promote, false);
  assert.match(gate.reasons.join(' '), /regressao/);
});

test('o gate libera quando cobertura e paridade passam sem regressao', () => {
  const gate = promotionGate({
    parity: { meanOverlap: 0.82, regressions: [] },
    coverage: { raw: 0.97, weighted: 0.99 },
  });

  assert.deepEqual(gate, { promote: true, reasons: [] });
});

test('descartar a versao antiga remove apenas os vetores dela', async () => {
  const store = createVectorStore();
  const checkpoints = createCheckpointStore();
  const v1 = makeV1();
  const v2 = makeV2();

  seedV1(store, v1, chunks);
  await runBackfill({ chunks, embedder: v2, store, checkpoints, batchSize: 4 });

  const removed = store.deleteVersion(v1.version);

  assert.equal(removed, chunks.length);
  assert.equal(store.countByVersion(v1.version), 0);
  assert.equal(store.countByVersion(v2.version), chunks.length);
});
