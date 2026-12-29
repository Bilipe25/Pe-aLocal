// =============================================================================
// Erros de Domínio — PedidoLocal
// =============================================================================
// Erros estruturados para uso em services, actions e route handlers.
// Nunca retorne exceções brutas ao cliente — use estes erros tipados.
// =============================================================================

import { ACCESS_DENIED_DIGEST } from '@/lib/access-denied';

/**
 * Erro base de domínio. Todos os erros específicos estendem esta classe.
 */
export abstract class DomainError extends Error {
  abstract readonly statusCode: number;
  abstract readonly code: string;
  readonly details: Record<string, unknown>[];

  constructor(message: string, details: Record<string, unknown>[] = []) {
    super(message);
    this.name = this.constructor.name;
    this.details = details;
  }

  /**
   * Converte para formato seguro de resposta HTTP.
   * Nunca inclui stack trace, SQL ou dados internos.
   */
  toJSON() {
    return {
      statusCode: this.statusCode,
      code: this.code,
      message: this.message,
      details: this.details,
    };
  }
}

/**
 * 400 — Dados de entrada inválidos.
 */
export class ValidationError extends DomainError {
  readonly statusCode = 400;
  readonly code = 'VALIDATION_ERROR';

  constructor(
    message = 'Os dados enviados são inválidos.',
    details: Record<string, unknown>[] = [],
  ) {
    super(message, details);
  }
}

/**
 * 401 — Usuário não autenticado.
 */
export class AuthenticationError extends DomainError {
  readonly statusCode = 401;
  readonly code = 'AUTHENTICATION_ERROR';

  constructor(message = 'Autenticação necessária.') {
    super(message);
  }
}

/**
 * 403 — Usuário sem permissão.
 */
export class AuthorizationError extends DomainError {
  readonly statusCode = 403;
  readonly code = 'AUTHORIZATION_ERROR';
  readonly digest = ACCESS_DENIED_DIGEST;

  constructor(message = 'Você não tem permissão para realizar esta ação.') {
    super(message);
  }
}

/**
 * 403 — Acesso a tenant não autorizado.
 */
export class TenantAccessError extends DomainError {
  readonly statusCode = 403;
  readonly code = 'TENANT_ACCESS_ERROR';

  constructor(message = 'Acesso não autorizado a este estabelecimento.') {
    super(message);
  }
}

/**
 * 404 — Recurso não encontrado.
 */
export class NotFoundError extends DomainError {
  readonly statusCode = 404;
  readonly code = 'NOT_FOUND';

  constructor(resource = 'Recurso', identifier?: string) {
    const msg = identifier
      ? `${resource} "${identifier}" não encontrado.`
      : `${resource} não encontrado.`;
    super(msg);
  }
}

/**
 * 409 — Conflito (ex.: slug duplicado, pedido já existe).
 */
export class ConflictError extends DomainError {
  readonly statusCode = 409;
  readonly code = 'CONFLICT';

  constructor(message = 'Este recurso já existe.') {
    super(message);
  }
}

/**
 * 409 — Conflito de concorrência otimista.
 * Ocorre quando dois usuários editam o mesmo recurso simultaneamente.
 * O cliente deve recarregar o recurso e re-aplicar as alterações.
 */
export class ConcurrencyError extends DomainError {
  readonly statusCode = 409;
  readonly code = 'CONCURRENCY_CONFLICT';

  /** `feminine` concorda o texto com nomes como "Oferta" e "Promoção". */
  constructor(resource = 'Recurso', gender: 'masculine' | 'feminine' = 'masculine') {
    super(
      `${resource} foi ${gender === 'feminine' ? 'alterada' : 'alterado'} por outro usuário. Recarregue a página e tente novamente.`,
    );
  }
}

/**
 * 422 — Regra de negócio violada (ex.: loja fechada, pedido mínimo).
 */
export class BusinessRuleError extends DomainError {
  readonly statusCode = 422;
  readonly code = 'BUSINESS_RULE_ERROR';

  constructor(message: string, details: Record<string, unknown>[] = []) {
    super(message, details);
  }
}

export class OrderPaymentConsistencyError extends DomainError {
  readonly statusCode = 422;
  readonly code = 'ORDER_PAYMENT_INCONSISTENT';

  constructor() {
    super('Os dados de pagamento deste pedido estão inconsistentes. A operação foi bloqueada.');
  }
}

export class OrderUndoNotAllowedError extends DomainError {
  readonly statusCode = 422;
  readonly code = 'ORDER_UNDO_NOT_ALLOWED';

  constructor() {
    super('Esta alteração não pode mais ser desfeita. Atualize a central e revise o pedido.');
  }
}

/**
 * 429 — Muitas requisições.
 */
export class RateLimitError extends DomainError {
  readonly statusCode = 429;
  readonly code = 'RATE_LIMITED';

  constructor(message = 'Muitas tentativas. Aguarde antes de tentar novamente.') {
    super(message);
  }
}

export class CheckoutError extends DomainError {
  readonly statusCode: number;
  readonly code: string;

  constructor(
    code:
      | 'CART_INVALID'
      | 'OPTION_UNAVAILABLE'
      | 'PRODUCT_UNAVAILABLE'
      | 'OUTSIDE_DELIVERY_AREA'
      | 'DELIVERY_ZONE_REQUIRED'
      | 'SAVED_ADDRESS_UNAVAILABLE'
      | 'COUPON_INVALID'
      | 'PAYMENT_CREATION_FAILED'
      | 'STORE_UNAVAILABLE'
      | 'DINING_TABLE_CHANGED'
      | 'SCHEDULE_UNAVAILABLE',
    message: string,
    statusCode: 400 | 409 | 413 | 422 = 422,
    details: Record<string, unknown>[] = [],
  ) {
    super(message, details);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class QuoteChangedError extends DomainError {
  readonly statusCode = 409;
  readonly code = 'QUOTE_CHANGED';

  constructor(
    quote: Record<string, unknown>,
    message = 'Os valores, o prazo ou a disponibilidade do pedido mudaram. Revise a nova cotação.',
  ) {
    super(message, [{ quote }]);
  }
}

export class PublicTokenExpiredError extends DomainError {
  readonly statusCode = 410;
  readonly code = 'TOKEN_EXPIRED';

  constructor() {
    super('O link público deste pedido expirou.');
  }
}

type UnexpectedErrorKind =
  | 'error'
  | 'non_error'
  | 'type_error'
  | 'range_error'
  | 'syntax_error'
  | 'reference_error'
  | 'uri_error'
  | 'database_known_error'
  | 'database_unknown_error'
  | 'database_initialization_error'
  | 'database_validation_error';

const SAFE_UNEXPECTED_ERROR_KINDS = new Map<string, UnexpectedErrorKind>([
  ['TypeError', 'type_error'],
  ['RangeError', 'range_error'],
  ['SyntaxError', 'syntax_error'],
  ['ReferenceError', 'reference_error'],
  ['URIError', 'uri_error'],
  ['PrismaClientKnownRequestError', 'database_known_error'],
  ['PrismaClientUnknownRequestError', 'database_unknown_error'],
  ['PrismaClientInitializationError', 'database_initialization_error'],
  ['PrismaClientValidationError', 'database_validation_error'],
]);

/**
 * Registra somente metadados de uma allowlist fixa.
 *
 * Mensagem, stack, cause e propriedades arbitrárias do erro podem conter SQL,
 * tokens ou PII e, portanto, nunca são enviados ao logger.
 */
function logUnexpectedError(scope: '[UNEXPECTED_ERROR]' | '[ACTION_ERROR]', error: unknown) {
  let kind: UnexpectedErrorKind = 'non_error';
  let databaseCode: string | undefined;

  if (error instanceof Error) {
    kind = 'error';
    try {
      kind = SAFE_UNEXPECTED_ERROR_KINDS.get(error.name) ?? kind;
      const code = Reflect.get(error, 'code');
      if (kind === 'database_known_error' && typeof code === 'string' && /^P\d{4}$/u.test(code)) {
        databaseCode = code;
      }
    } catch {
      // Um Error customizado pode expor `name` ou `code` por getter. Não os serializamos.
    }
  }

  console.error(scope, databaseCode ? { kind, databaseCode } : { kind });
}

/**
 * Banco momentaneamente sem folga: a transação não começou ou estourou o tempo
 * (P2028) ou não havia conexão livre no pool (P2024). Nada foi gravado, então o
 * cliente pode simplesmente tentar de novo.
 */
const DATABASE_BUSY_CODES = new Set(['P2024', 'P2028']);
const DATABASE_BUSY_MESSAGE = 'Estamos com muito movimento agora. Tente de novo em instantes.';

export function isDatabaseBusyError(error: unknown) {
  if (!(error instanceof Error) || error.name !== 'PrismaClientKnownRequestError') return false;
  try {
    const code = Reflect.get(error, 'code');
    return typeof code === 'string' && DATABASE_BUSY_CODES.has(code);
  } catch {
    return false;
  }
}

// =============================================================================
// Helper para converter DomainError em Response
// =============================================================================

/**
 * Converte um erro de domínio em NextResponse JSON.
 * Para uso em Route Handlers.
 */
export function errorToResponse(error: unknown): Response {
  const responseInit = {
    headers: { 'Cache-Control': 'private, no-store, max-age=0' },
  } as const;

  if (error instanceof DomainError) {
    return Response.json(error.toJSON(), { ...responseInit, status: error.statusCode });
  }

  // Erro inesperado — log interno, resposta genérica
  logUnexpectedError('[UNEXPECTED_ERROR]', error);

  if (isDatabaseBusyError(error)) {
    return Response.json(
      { statusCode: 503, code: 'SERVICE_BUSY', message: DATABASE_BUSY_MESSAGE, details: [] },
      { ...responseInit, status: 503, headers: { ...responseInit.headers, 'Retry-After': '2' } },
    );
  }

  return Response.json(
    {
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Ocorreu um erro interno. Tente novamente mais tarde.',
      details: [],
    },
    { ...responseInit, status: 500 },
  );
}

/**
 * Resultado tipado para Server Actions.
 * Evita lançar exceções — retorna resultado explícito.
 */
export type ActionResult<T = void> =
  | { success: true; data: T }
  | {
      success: false;
      error: { code: string; message: string; details?: Record<string, unknown>[] };
    };

/**
 * Cria um resultado de sucesso para Server Action.
 */
export function actionSuccess<T = void>(data?: T): ActionResult<T> {
  return { success: true, data: data as T };
}

/**
 * Cria um resultado de erro para Server Action.
 */
export function actionError(error: unknown): ActionResult<never> {
  if (error instanceof DomainError) {
    return {
      success: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
      },
    };
  }

  logUnexpectedError('[ACTION_ERROR]', error);

  if (isDatabaseBusyError(error)) {
    return { success: false, error: { code: 'SERVICE_BUSY', message: DATABASE_BUSY_MESSAGE } };
  }

  return {
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Ocorreu um erro interno. Tente novamente mais tarde.',
    },
  };
}
