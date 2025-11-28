import { IsString, IsOptional, IsNotEmpty, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateConversationDto {
  @ApiPropertyOptional({ description: 'Conversation title', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  title?: string;

  @ApiPropertyOptional({ description: 'LangGraph assistant ID to use' })
  @IsOptional()
  @IsString()
  assistantId?: string;
}

export class UpdateConversationDto {
  @ApiPropertyOptional({ description: 'New conversation title', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  title?: string;
}

export class SendMessageDto {
  @ApiProperty({ description: 'Message content to send to the AI' })
  @IsString()
  @IsNotEmpty()
  content: string;

  @ApiPropertyOptional({ description: 'Override assistant ID for this message' })
  @IsOptional()
  @IsString()
  assistantId?: string;
}

export class MessageFeedbackDto {
  @ApiProperty({ description: 'Feedback type', enum: ['positive', 'negative'] })
  @IsString()
  @IsNotEmpty()
  feedback: 'positive' | 'negative';
}
