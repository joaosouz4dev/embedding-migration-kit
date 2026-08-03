import { createHash } from 'node:crypto';

// A versao do embedding e derivada de tudo que muda o vetor resultante.
// Se algum desses campos mudar, o vetor gerado deixa de ser comparavel com os
// anteriores, entao a versao precisa mudar junto para os dois espacos nao se
// misturarem no mesmo indice.
export function embeddingVersion(config) {
  const canonical = JSON.stringify({
    model: config.model,
    dimensions: config.dimensions,
    normalized: Boolean(config.normalized),
    queryPrefix: config.queryPrefix ?? '',
    documentPrefix: config.documentPrefix ?? '',
  });

  const digest = createHash('sha256').update(canonical).digest('hex').slice(0, 8);
  return `${config.model}@${digest}`;
}
