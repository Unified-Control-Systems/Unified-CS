import { IsRequiredText } from '../../../common/validation/fields.js';

export class ReversePaymentDto {
  @IsRequiredText(300)
  reason!: string;
}
