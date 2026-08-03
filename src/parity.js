// Harness de paridade: compara o retrieval das duas versoes sobre um conjunto
// congelado de consultas reais. Roda em sombra, nenhum cliente e exposto a
// versao nova nesta etapa.
const overlapAt = (a, b, k) => {
  const top = new Set(a.slice(0, k).map((hit) => hit.chunkId));
  const hits = b.slice(0, k).filter((hit) => top.has(hit.chunkId)).length;
  return hits / k;
};

const rankOf = (hits, expectedChunkId) => {
  const index = hits.findIndex((hit) => hit.chunkId === expectedChunkId);
  return index === -1 ? null : index + 1;
};

export function measureParity({ queries, from, to, store, k = 8 }) {
  const rows = queries.map((query) => {
    const oldHits = store.query({
      vector: from.embedQuery(query.text),
      version: from.version,
      topK: k,
    });
    const newHits = store.query({
      vector: to.embedQuery(query.text),
      version: to.version,
      topK: k,
    });

    return {
      queryId: query.id,
      overlap: overlapAt(oldHits, newHits, k),
      rankBefore: query.expectedChunkId ? rankOf(oldHits, query.expectedChunkId) : null,
      rankAfter: query.expectedChunkId ? rankOf(newHits, query.expectedChunkId) : null,
    };
  });

  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
  const annotated = rows.filter((row) => row.rankBefore !== null);

  return {
    rows,
    meanOverlap: mean(rows.map((row) => row.overlap)),
    // Regressao e o sinal que barra a virada: o trecho correto piorou de posicao
    // ou sumiu do top-k na versao nova.
    regressions: annotated.filter(
      (row) => row.rankAfter === null || row.rankAfter > row.rankBefore,
    ),
    // As maiores divergencias sao a fila de revisao manual, nao uma reprovacao:
    // o modelo novo pode ter recuperado trechos diferentes e melhores.
    mostDivergent: [...rows].sort((a, b) => a.overlap - b.overlap).slice(0, 5),
  };
}

// Gate de promocao: a virada so e liberada quando a cobertura ponderada por
// trafego e a paridade passam do limiar e nao existe regressao anotada.
export function promotionGate({ parity, coverage, minWeightedCoverage = 0.9, minOverlap = 0.6 }) {
  const reasons = [];

  if (coverage.weighted < minWeightedCoverage) {
    reasons.push(
      `cobertura ponderada ${coverage.weighted.toFixed(2)} abaixo de ${minWeightedCoverage}`,
    );
  }
  if (parity.meanOverlap < minOverlap) {
    reasons.push(`sobreposicao media ${parity.meanOverlap.toFixed(2)} abaixo de ${minOverlap}`);
  }
  if (parity.regressions.length > 0) {
    reasons.push(`${parity.regressions.length} regressao(oes) anotada(s)`);
  }

  return { promote: reasons.length === 0, reasons };
}
