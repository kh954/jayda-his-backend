import { Injectable } from '@nestjs/common';
import { businessRule } from '../../common/errors/app.exception';
import { EchoRequestDto, EchoResponseDto } from './dto/echo.dto';

/** PATTERN ONLY. Business rules live in the service, never in the controller. Delete this module after you have copied the pattern. */
@Injectable()
export class ExampleService {
  echo(dto: EchoRequestDto): EchoResponseDto {
    if (dto.text.toLowerCase() === 'forbidden') {
      throw businessRule('INVALID_STATE', 'The text "forbidden" is not allowed');
    }
    return { text: dto.text, version: dto.version + 1, receivedAt: new Date().toISOString() };
  }
}
