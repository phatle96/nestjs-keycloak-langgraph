import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompletionsController } from './completions.controller';
import { CompletionsService } from './completions.service';
import { Completion } from './entities/completion.entity';
import { LanggraphModule } from '../langgraph/langgraph.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Completion]),
    LanggraphModule, // Import to use LanggraphService
  ],
  controllers: [CompletionsController],
  providers: [CompletionsService],
  exports: [CompletionsService],
})
export class CompletionsModule {}
