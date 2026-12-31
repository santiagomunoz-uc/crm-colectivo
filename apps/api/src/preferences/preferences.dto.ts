import { IsIn, IsOptional } from 'class-validator';
import { AI_ENGINE_CHOICES, AiEngineChoice } from './ai-engines';

/** PUT /api/me/ai-engines: se puede enviar solo uno de los dos. */
export class UpdateAiEnginesDto {
  @IsOptional() @IsIn(AI_ENGINE_CHOICES) busqueda?: AiEngineChoice;
  @IsOptional() @IsIn(AI_ENGINE_CHOICES) mensaje?: AiEngineChoice;
}
