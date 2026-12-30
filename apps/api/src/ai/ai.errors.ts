import { BadGatewayException, HttpException, Logger, ServiceUnavailableException } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { AI_MESSAGES } from './ai.constants';

/**
 * Traduce un error del SDK de la Claude API a una excepción HTTP de Nest.
 * Nunca se reenvía al cliente el error crudo (puede traer detalles del proveedor); solo se registra el estado.
 */
export function mapClaudeError(e: unknown, logger: Logger, failedMessage: string = AI_MESSAGES.failed): HttpException {
  if (e instanceof HttpException) return e;
  if (e instanceof Anthropic.RateLimitError) {
    logger.warn('Claude API: 429 rate limit');
    return new ServiceUnavailableException(AI_MESSAGES.busy);
  }
  if (e instanceof Anthropic.AuthenticationError) {
    logger.error('Claude API: 401 autenticación (revisar ANTHROPIC_API_KEY)');
    return new ServiceUnavailableException(AI_MESSAGES.notConfigured);
  }
  if (e instanceof Anthropic.APIError) {
    logger.error(`Claude API: error ${e.status ?? 'de conexión'}`);
    return new BadGatewayException(failedMessage);
  }
  logger.error('Claude API: error inesperado');
  return new BadGatewayException(failedMessage);
}
