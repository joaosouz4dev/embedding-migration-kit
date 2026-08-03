// Acervo de exemplo de uma base de atendimento. O campo traffic representa
// quantas vezes o chunk apareceu no log de retrieval dos ultimos trinta dias,
// e e ele que define a ordem do backfill.
export const chunks = [
  {
    id: 'c001',
    documentId: 'politica-reembolso',
    traffic: 480,
    text: 'O reembolso pode ser solicitado em ate trinta dias corridos a partir da data da compra, com o pedido feito pelo painel do cliente.',
  },
  {
    id: 'c002',
    documentId: 'politica-reembolso',
    traffic: 260,
    text: 'O reembolso nao se aplica a produto com sinal de uso, embalagem violada ou item personalizado sob encomenda.',
  },
  {
    id: 'c003',
    documentId: 'prazo-entrega',
    traffic: 390,
    text: 'O prazo de entrega padrao para capitais e de tres dias uteis e para o interior e de sete dias uteis apos a confirmacao do pagamento.',
  },
  {
    id: 'c004',
    documentId: 'prazo-entrega',
    traffic: 120,
    text: 'Pedidos confirmados apos as dezoito horas entram na separacao do dia util seguinte e o prazo de entrega comeca a contar desse dia.',
  },
  {
    id: 'c005',
    documentId: 'formas-pagamento',
    traffic: 210,
    text: 'Aceitamos cartao de credito em ate doze vezes, pix com confirmacao imediata e boleto bancario com compensacao em ate dois dias uteis.',
  },
  {
    id: 'c006',
    documentId: 'formas-pagamento',
    traffic: 95,
    text: 'O pagamento por boleto so libera a separacao do pedido apos a compensacao bancaria, o que pode levar dois dias uteis.',
  },
  {
    id: 'c007',
    documentId: 'troca-produto',
    traffic: 175,
    text: 'A troca por defeito de fabricacao pode ser solicitada em ate noventa dias e a coleta reversa e agendada sem custo para o cliente.',
  },
  {
    id: 'c008',
    documentId: 'troca-produto',
    traffic: 60,
    text: 'A troca por arrependimento segue o prazo de sete dias do codigo de defesa do consumidor e exige o produto sem uso.',
  },
  {
    id: 'c009',
    documentId: 'cadastro-conta',
    traffic: 40,
    text: 'Para alterar o endereco de entrega, acesse o painel do cliente, abra a secao de enderecos e edite antes do pedido entrar em separacao.',
  },
  {
    id: 'c010',
    documentId: 'cadastro-conta',
    traffic: 15,
    text: 'A recuperacao de senha e feita pelo link enviado ao e-mail cadastrado e o link expira em sessenta minutos por seguranca.',
  },
  {
    id: 'c011',
    documentId: 'nota-fiscal',
    traffic: 85,
    text: 'A nota fiscal eletronica e enviada ao e-mail cadastrado assim que o pedido e faturado e fica disponivel no painel do cliente.',
  },
  {
    id: 'c012',
    documentId: 'garantia',
    traffic: 130,
    text: 'A garantia legal do fabricante cobre defeito de fabricacao por doze meses contados a partir da data de emissao da nota fiscal.',
  },
];

// Consultas reais amostradas do log de producao, congeladas como conjunto de
// referencia. O expectedChunkId e a anotacao manual do trecho correto.
export const queries = [
  { id: 'q1', text: 'em quanto tempo posso pedir reembolso', expectedChunkId: 'c001' },
  { id: 'q2', text: 'produto usado tem direito a reembolso', expectedChunkId: 'c002' },
  { id: 'q3', text: 'qual o prazo de entrega para o interior', expectedChunkId: 'c003' },
  { id: 'q4', text: 'posso pagar com pix', expectedChunkId: 'c005' },
  { id: 'q5', text: 'boleto demora quanto para liberar o pedido', expectedChunkId: 'c006' },
  { id: 'q6', text: 'como faco a troca de um produto com defeito', expectedChunkId: 'c007' },
  { id: 'q7', text: 'quero mudar o endereco de entrega do pedido', expectedChunkId: 'c009' },
  { id: 'q8', text: 'quanto tempo dura a garantia', expectedChunkId: 'c012' },
];
