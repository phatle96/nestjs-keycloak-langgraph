import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Completion } from './entities/completion.entity';

@Injectable()
export class CompletionsService {
  constructor(
    @InjectRepository(Completion)
    private readonly completionRepository: Repository<Completion>,
  ) {}

  /**
   * Create a new completion record
   */
  async create(data: {
    userId: string;
    assistantId: string;
    input: string;
    isStreaming?: boolean;
    config?: Record<string, unknown>;
  }): Promise<Completion> {
    const completion = this.completionRepository.create({
      userId: data.userId,
      assistantId: data.assistantId,
      input: data.input,
      isStreaming: data.isStreaming || false,
      status: 'pending',
      metadata: data.config ? JSON.stringify({ config: data.config }) : null,
    });
    return this.completionRepository.save(completion);
  }

  /**
   * Update a completion with the result
   */
  async complete(
    completionId: string,
    data: {
      output: string;
      model?: string | null;
      promptTokens?: number | null;
      completionTokens?: number | null;
      totalTokens?: number | null;
      latencyMs?: number | null;
      metadata?: Record<string, unknown>;
    },
  ): Promise<Completion> {
    const completion = await this.completionRepository.findOneOrFail({
      where: { id: completionId },
    });

    completion.status = 'completed';
    completion.output = data.output;
    completion.model = data.model || null;
    completion.promptTokens = data.promptTokens || null;
    completion.completionTokens = data.completionTokens || null;
    completion.totalTokens = data.totalTokens || null;
    completion.latencyMs = data.latencyMs || null;

    if (data.metadata) {
      const existingMeta = completion.getMetadata();
      completion.setMetadata({ ...existingMeta, ...data.metadata });
    }

    return this.completionRepository.save(completion);
  }

  /**
   * Mark a completion as failed
   */
  async fail(
    completionId: string,
    error: string,
    latencyMs?: number,
  ): Promise<Completion> {
    const completion = await this.completionRepository.findOneOrFail({
      where: { id: completionId },
    });

    completion.status = 'error';
    completion.error = error;
    if (latencyMs) {
      completion.latencyMs = latencyMs;
    }

    return this.completionRepository.save(completion);
  }

  /**
   * Get a completion by ID
   */
  async findOne(completionId: string): Promise<Completion | null> {
    return this.completionRepository.findOne({
      where: { id: completionId },
    });
  }

  /**
   * Get completions for a user with pagination
   */
  async findByUser(
    userId: string,
    options?: {
      limit?: number;
      offset?: number;
      status?: 'pending' | 'completed' | 'error';
    },
  ): Promise<{ completions: Completion[]; total: number }> {
    const query = this.completionRepository
      .createQueryBuilder('completion')
      .where('completion.userId = :userId', { userId })
      .orderBy('completion.createdAt', 'DESC');

    if (options?.status) {
      query.andWhere('completion.status = :status', { status: options.status });
    }

    const total = await query.getCount();

    if (options?.limit) {
      query.limit(options.limit);
    }
    if (options?.offset) {
      query.offset(options.offset);
    }

    const completions = await query.getMany();

    return { completions, total };
  }

  /**
   * Get aggregated stats for a user
   */
  async getUserStats(userId: string): Promise<{
    totalCompletions: number;
    successfulCompletions: number;
    failedCompletions: number;
    totalTokens: number;
    totalPromptTokens: number;
    totalCompletionTokens: number;
    avgLatencyMs: number;
  }> {
    const result = await this.completionRepository
      .createQueryBuilder('completion')
      .select('COUNT(*)', 'totalCompletions')
      .addSelect('SUM(CASE WHEN completion.status = :completed THEN 1 ELSE 0 END)', 'successfulCompletions')
      .addSelect('SUM(CASE WHEN completion.status = :error THEN 1 ELSE 0 END)', 'failedCompletions')
      .addSelect('COALESCE(SUM(completion.totalTokens), 0)', 'totalTokens')
      .addSelect('COALESCE(SUM(completion.promptTokens), 0)', 'totalPromptTokens')
      .addSelect('COALESCE(SUM(completion.completionTokens), 0)', 'totalCompletionTokens')
      .addSelect('COALESCE(AVG(completion.latencyMs), 0)', 'avgLatencyMs')
      .where('completion.userId = :userId', { userId })
      .setParameters({ completed: 'completed', error: 'error' })
      .getRawOne();

    return {
      totalCompletions: parseInt(result.totalCompletions) || 0,
      successfulCompletions: parseInt(result.successfulCompletions) || 0,
      failedCompletions: parseInt(result.failedCompletions) || 0,
      totalTokens: parseInt(result.totalTokens) || 0,
      totalPromptTokens: parseInt(result.totalPromptTokens) || 0,
      totalCompletionTokens: parseInt(result.totalCompletionTokens) || 0,
      avgLatencyMs: parseFloat(result.avgLatencyMs) || 0,
    };
  }
}
