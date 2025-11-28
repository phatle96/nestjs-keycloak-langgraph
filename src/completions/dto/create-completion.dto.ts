import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsOptional, IsObject } from 'class-validator';

export class CreateCompletionDto {
  @ApiProperty({
    description: 'The content/message to send to the assistant',
    example: 'What is the weather today?',
  })
  @IsString()
  @IsNotEmpty()
  content: string;

  @ApiPropertyOptional({
    description: 'Assistant ID to use (defaults to "agent")',
    example: 'agent',
  })
  @IsString()
  @IsOptional()
  assistantId?: string;

  @ApiPropertyOptional({
    description: 'Additional configuration for the run',
    example: { configurable: { model: 'gpt-4' } },
  })
  @IsObject()
  @IsOptional()
  config?: Record<string, unknown>;
}
