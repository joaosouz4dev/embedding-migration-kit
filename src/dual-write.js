// Escrita dupla na ingestao. Enquanto a migracao esta aberta, todo chunk novo
// ou alterado e embutido nas duas versoes: se a ingestao continuar gerando so a
// versao antiga, a fronteira de conteudo nao migrado se renova sozinha e o
// backfill nunca converge.
export function createDualWriter({ primary, secondary, store, pending = [] }) {
  return {
    // A versao primaria e a que serve a producao: falhar nela aborta a operacao
    // inteira. A secundaria falha de forma tolerada e volta para a fila de
    // pendentes, porque o proprio backfill recupera depois.
    ingest(chunk) {
      const primaryVector = primary.embedDocument(chunk.text);
      store.upsertMany([
        {
          chunkId: chunk.id,
          documentId: chunk.documentId,
          vector: primaryVector,
          version: primary.version,
        },
      ]);

      try {
        const secondaryVector = secondary.embedDocument(chunk.text);
        store.upsertMany([
          {
            chunkId: chunk.id,
            documentId: chunk.documentId,
            vector: secondaryVector,
            version: secondary.version,
          },
        ]);
        return { primary: 'written', secondary: 'written' };
      } catch (error) {
        pending.push({ chunkId: chunk.id, reason: error.message });
        return { primary: 'written', secondary: 'requeued' };
      }
    },

    pendingSecondary() {
      return [...pending];
    },
  };
}
