import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('completions')
export class Completion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('varchar', { length: 255 })
  @Index()
  userId: string; // Keycloak user ID

  @Column('varchar', { length: 100 })
  assistantId: string;

  @Column('text')
  input: string; // User's message/query

  @Column('text', { nullable: true })
  output: string | null; // Assistant's response

  @Column('varchar', { length: 100, nullable: true })
  model: string | null;

  // Token usage
  @Column('integer', { nullable: true })
  promptTokens: number | null;

  @Column('integer', { nullable: true })
  completionTokens: number | null;

  @Column('integer', { nullable: true })
  totalTokens: number | null;

  // Performance
  @Column('integer', { nullable: true })
  latencyMs: number | null;

  // Status
  @Column('varchar', { length: 20, default: 'completed' })
  status: 'pending' | 'completed' | 'error';

  @Column('text', { nullable: true })
  error: string | null; // Error message if failed

  // Streaming flag
  @Column('boolean', { default: false })
  isStreaming: boolean;

  // Optional metadata (config, raw response, etc.)
  @Column('text', { nullable: true })
  metadata: string | null;

  @CreateDateColumn()
  @Index()
  createdAt: Date;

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
