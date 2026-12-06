import { Module } from '@nestjs/common';
import { RelatedPersonsController } from './related-persons.controller';
import { RelatedPersonsService } from './related-persons.service';

@Module({ controllers: [RelatedPersonsController], providers: [RelatedPersonsService] })
export class RelatedPersonsModule {}
