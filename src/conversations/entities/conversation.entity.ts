import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Message } from './message.entity';

@Entity('conversations')
export class Conversation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('varchar', { length: 255 })
  userId: string;

  @Column('varchar', { length: 255 })
  threadId: string; // LangGraph thread ID

  @Column('varchar', { length: 255, nullable: true })
  assistantId: string; // LangGraph assistant ID

  @Column('varchar', { length: 500, default: 'New Conversation' })
  title: string;

  // Aggregated token usage
  @Column('integer', { default: 0 })
  totalPromptTokens: number;

  @Column('integer', { default: 0 })
  totalCompletionTokens: number;

  @Column('integer', { default: 0 })
  totalTokens: number;

  @Column('integer', { default: 0 })
  messageCount: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @ManyToOne(() => User, (user) => user.conversations, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @OneToMany(() => Message, (message) => message.conversation)
  messages: Message[];
}
