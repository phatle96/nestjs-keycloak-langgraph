import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Conversation } from './conversation.entity';

export enum MessageRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system',
  TOOL = 'tool',
}

export enum MessageFeedback {
  POSITIVE = 'positive',
  NEGATIVE = 'negative',
}

@Entity('messages')
export class Message {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('varchar', { length: 255 })
  conversationId: string;

  @Column({
    type: 'varchar',
    length: 50,
    default: MessageRole.USER,
  })
  role: MessageRole;

  @Column('text')
  content: string;

  // Token usage tracking
  @Column('integer', { nullable: true })
  promptTokens: number | null; // Tokens in the input/prompt

  @Column('integer', { nullable: true })
  completionTokens: number | null; // Tokens in the AI response

  @Column('integer', { nullable: true })
  totalTokens: number | null; // promptTokens + completionTokens

  @Column('varchar', { length: 100, nullable: true })
  model: string | null; // Model used (e.g., gpt-4o-mini, gpt-4)

  @Column('integer', { nullable: true })
  latencyMs: number | null; // Response time in milliseconds

  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  feedback: MessageFeedback | null; // User feedback on assistant messages

  @Column('text', { nullable: true })
  metadata: string; // JSON string for tool calls, model info, etc.

  @Column('varchar', { length: 255, nullable: true })
  runId: string; // LangGraph run ID for tracing

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => Conversation, (conversation) => conversation.messages, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'conversationId' })
  conversation: Conversation;

  // Helper to get/set metadata as object
  getMetadata(): Record<string, unknown> {
    if (!this.metadata) return {};
    try {
      return JSON.parse(this.metadata);
    } catch {
      return {};
    }
  }

  setMetadata(data: Record<string, unknown>): void {
    this.metadata = JSON.stringify(data);
  }
}
