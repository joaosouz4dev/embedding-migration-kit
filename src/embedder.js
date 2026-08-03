import { createHash } from 'node:crypto';

import { embeddingVersion } from './version.js';

// Embedder deterministico e offline, para o kit rodar sem chave de API.
// Cada configuracao gera um espaco vetorial proprio: o hash do modelo entra na
// projecao de cada token, entao vetores de modelos diferentes nao sao
// comparaveis entre si, exatamente como acontece com provedores reais.
const tokenize = (text) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

const hashToUnit = (seed) => {
  const digest = createHash('sha256').update(seed).digest();
  // Le quatro bytes como inteiro sem sinal e mapeia para [-1, 1].
  return (digest.readUInt32BE(0) / 0xffffffff) * 2 - 1;
};

const normalize = (vector) => {
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (norm === 0) return vector;
  return vector.map((value) => value / norm);
};

export function createEmbedder(config) {
  const version = embeddingVersion(config);
  const { model, dimensions } = config;

  const embed = (text, prefix) => {
    const vector = new Array(dimensions).fill(0);
    const tokens = tokenize(`${prefix}${text}`);

    for (const token of tokens) {
      for (let i = 0; i < dimensions; i += 1) {
        // O nome do modelo entra na semente: mudar de modelo rotaciona o espaco.
        vector[i] += hashToUnit(`${model}:${token}:${i}`);
      }
    }

    return config.normalized === false ? vector : normalize(vector);
  };

  return {
    version,
    dimensions,
    embedDocument: (text) => embed(text, config.documentPrefix ?? ''),
    embedDocuments: (texts) => texts.map((text) => embed(text, config.documentPrefix ?? '')),
    embedQuery: (text) => embed(text, config.queryPrefix ?? ''),
  };
}

export function cosine(a, b) {
  if (a.length !== b.length) {
    throw new Error(
      `dimensoes incompativeis: ${a.length} contra ${b.length}. ` +
        'Vetores de modelos diferentes nao sao comparaveis.',
    );
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dot / denominator;
}
