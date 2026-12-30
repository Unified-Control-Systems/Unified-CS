import { IsIn, IsOptional } from 'class-validator';

import { ListDto } from '../../../common/paging/paging.dto.js';

export const USER_STATES = [
  'ACTIVE',
  'INVITED',
  'SUSPENDED',
  'DEACTIVATED',
] as const;

export class ListUsersDto extends ListDto {
  @IsOptional()
  @IsIn(USER_STATES)
  status?: (typeof USER_STATES)[number];
}
