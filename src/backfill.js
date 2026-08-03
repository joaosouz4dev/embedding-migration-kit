// Backfill em lotes, retomavel por checkpoint durável e idempotente na escrita.
// Reprocessar a fronteira do ultimo checkpoint e o caso normal, nao a excecao,
// entao a escrita precisa sobrescrever a mesma linha em vez de duplicar.
export async function runBackfill({
  chunks,
  embedder,
  store,
  checkpoints,
  batchSize = 32,
  onProgress = () => {},
  maxBatches = Infinity,
}) {
  const version = embedder.version;
  const job = `backfill:${version}`;
  let cursor = checkpoints.read(job);
  let migrated = 0;
  let batches = 0;

  for (;;) {
    if (batches >= maxBatches) {
      return { migrated, cursor, done: false };
    }

    const batch = listPending(chunks, store, version, cursor, batchSize);
    if (batch.length === 0) {
      return { migrated, cursor, done: true };
    }

    const vectors = embedder.embedDocuments(batch.map((chunk) => chunk.text));

    store.upsertMany(
      batch.map((chunk, i) => ({
        chunkId: chunk.id,
        documentId: chunk.documentId,
        vector: vectors[i],
        version,
      })),
    );

    cursor = batch[batch.length - 1].id;
    migrated += batch.length;
    batches += 1;

    // Checkpoint depois da escrita: se o processo cair antes daqui, o pior caso
    // e reprocessar o ultimo lote, nunca pular um chunk em silencio.
    checkpoints.write(job, cursor);
    onProgress({ migrated, cursor });
  }
}

// Ordena por prioridade de trafego primeiro: a maior parte das consultas reais
// fica coberta pela versao nova bem antes do backfill terminar, e e isso que
// permite comecar a medir paridade cedo.
function listPending(chunks, store, version, cursor, limit) {
  const ordered = [...chunks].sort((a, b) => {
    if (b.traffic !== a.traffic) return b.traffic - a.traffic;
    return a.id.localeCompare(b.id);
  });

  const startIndex = cursor === null ? 0 : ordered.findIndex((chunk) => chunk.id === cursor) + 1;

  return ordered
    .slice(startIndex)
    .filter((chunk) => !store.hasChunk(chunk.id, version))
    .slice(0, limit);
}

export function coverage(chunks, store, version) {
  const migrated = chunks.filter((chunk) => store.hasChunk(chunk.id, version));
  const totalTraffic = chunks.reduce((sum, chunk) => sum + chunk.traffic, 0);
  const migratedTraffic = migrated.reduce((sum, chunk) => sum + chunk.traffic, 0);

  return {
    raw: chunks.length === 0 ? 1 : migrated.length / chunks.length,
    // Cobertura ponderada por trafego: e ela que diz se ja da para avaliar a
    // virada, porque a cobertura bruta trata igual o documento que ninguem abre.
    weighted: totalTraffic === 0 ? 1 : migratedTraffic / totalTraffic,
  };
}
