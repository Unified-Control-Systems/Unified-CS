import { MaxLength, MinLength, IsString } from 'class-validator';

import { Trim } from '../../common/validation/fields.js';

export class SearchDto {
  /** Words that must all occur in a record, in any order. */
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  q: string;
}
