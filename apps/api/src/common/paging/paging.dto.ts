import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Query of a list that comes in pages. */
export class PageDto {
  /** The page to return, starting at 1. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page: number = 1;

  /** Entries on a page, at most 100. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;
}

/** Query of a list that can also be searched. */
export class ListDto extends PageDto {
  /** Words that must all occur in the entry, in any order. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
