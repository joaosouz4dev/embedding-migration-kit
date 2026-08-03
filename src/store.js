import { cosine } from './embedder.js';

// Store vetorial em memoria com a versao do embedding fazendo parte da chave.
// O mesmo chunk pode ter uma linha por versao, e as duas convivem sem se
// atrapalhar porque toda busca e obrigada a filtrar por uma versao so.
export function createVectorStore() {
  const rows = new Map();

  return {
    upsertMany(entries) {
      for (const entry of entries) {
        // Chave composta: reprocessar o mesmo lote sobrescreve em vez de duplicar.
        rows.set(`${entry.chunkId}::${entry.version}`, { ...entry });
      }
      return entries.length;
    },

    deleteVersion(version) {
      let removed = 0;
      for (const [key, row] of rows) {
        if (row.version === version) {
          rows.delete(key);
          removed += 1;
        }
      }
      return removed;
    },

    countByVersion(version) {
      let total = 0;
      for (const row of rows.values()) {
        if (row.version === version) total += 1;
      }
      return total;
    },

    hasChunk(chunkId, version) {
      return rows.has(`${chunkId}::${version}`);
    },

    // A versao e argumento obrigatorio e nao tem valor padrao: sem esse guarda,
    // uma unica consulta esquecida compara vetores de espacos diferentes e
    // devolve ruido sem levantar erro nenhum.
    query({ vector, version, topK = 8 }) {
      if (!version) {
        throw new Error('query requer version explicita do embedding');
      }

      const candidates = [];
      for (const row of rows.values()) {
        if (row.version !== version) continue;
        candidates.push({
          chunkId: row.chunkId,
          documentId: row.documentId,
          score: cosine(vector, row.vector),
        });
      }

      return candidates.sort((a, b) => b.score - a.score).slice(0, topK);
    },
  };
}

// Checkpoints em memoria. Em producao isso e uma tabela, nao um Map, porque o
// progresso precisa sobreviver ao processo morrer no meio do backfill.
export function createCheckpointStore() {
  const checkpoints = new Map();

  return {
    read(job) {
      return checkpoints.get(job) ?? null;
    },
    write(job, cursor) {
      checkpoints.set(job, cursor);
    },
    clear(job) {
      checkpoints.delete(job);
    },
  };
}
