import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ImportDto {
  /** The content of the file. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(1_000_000, { message: 'The file is larger than 1 MB' })
  csv: string;
}
