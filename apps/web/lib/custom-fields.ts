import { useMemo } from "react";

import { useErpData } from "@/lib/use-erp-data";

export type CustomFieldEntity = "CUSTOMER" | "PRODUCT" | "EMPLOYEE";
export type CustomFieldType = "TEXT" | "NUMBER" | "DATE" | "BOOLEAN" | "SELECT";
export type CustomFieldValue = string | number | boolean;
/** By field ID. */
export type CustomFieldValues = Record<string, CustomFieldValue>;

export interface CustomField {
  id: string;
  entity: CustomFieldEntity;
  name: string;
  type: CustomFieldType;
  options: string[];
  isRequired: boolean;
  isActive: boolean;
}

/** The fields in use for a kind of record. Empty until they are loaded. */
export function useCustomFields(entity: CustomFieldEntity): CustomField[] {
  const { data } = useErpData<CustomField[]>(`custom-fields?entity=${entity}`);
  return useMemo(() => data?.filter(({ isActive }) => isActive) ?? [], [data]);
}

/** Form fields hold text; the API expects the type of the field. */
export function toCustomFieldValues(
  fields: CustomField[],
  input: Record<string, string>,
): Record<string, CustomFieldValue | null> {
  const convert = (type: CustomFieldType, text: string) => {
    if (text.trim() === "") return null;
    if (type === "NUMBER") return Number(text);
    if (type === "BOOLEAN") return text === "true";
    return text;
  };
  return Object.fromEntries(
    fields
      .filter(({ id }) => id in input)
      .map(({ id, type }) => [id, convert(type, input[id])]),
  );
}
