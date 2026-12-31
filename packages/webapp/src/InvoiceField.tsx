import { useEffect } from "react";
import { TextField, type TextFieldProps } from "@mui/material";
import { useController, useFormContext, type UseFormReturn } from "react-hook-form";
import {
  ConstantSymbol, DateOnly, DocumentBankAccount, DocumentReference, ItemizedSale, Party, Purchase, SpecificSymbol,
  isDiagnosticCode, type DiagnosticCode,
} from "@open-accounting/ontology";
import { ValidationField } from "./ValidationField.js";

const fields = {
  name: Party.shape.name,
  seat: Party.shape.seat,
  ico: Party.shape.ico,
  dic: Party.shape.dic,
  number: ItemizedSale.shape.number,
  document: Purchase.shape.document,
  issuedOn: DateOnly,
  suppliedOn: DateOnly,
  dueOn: DateOnly,
  receivedOn: DateOnly,
  accountingDate: DateOnly,
  vatControlStatementDate: DateOnly,
  variableSymbol: DocumentReference,
  specificSymbol: SpecificSymbol,
  constantSymbol: ConstantSymbol,
  bankAccount: DocumentBankAccount,
  postingPreset: undefined,
};

export type InvoiceFields = Record<keyof typeof fields, string> & {
  rows: Record<string, Record<"description" | "unitNet" | "quantity", string>>;
};
type Props = TextFieldProps & { name: string; issue?: DiagnosticCode; selectionError?: string };

export function invoiceField(name: string): name is keyof typeof fields {
  return Object.hasOwn(fields, name);
}

// These controls are also used by the standalone document and advance forms.
export function InvoiceField(props: Props) {
  const form = useFormContext<InvoiceFields>();
  const { issue, selectionError, ...input } = props;
  return form && invoiceField(input.name)
    ? <RegisteredField {...props} name={input.name} form={form} />
    : <TextField {...input} />;
}

function RegisteredField({ form, issue, selectionError, name, value, defaultValue, onChange, onBlur, ...props }:
  Props & { name: keyof typeof fields; form: UseFormReturn<InvoiceFields> }) {
  const { field, fieldState } = useController({
    control: form.control, name, defaultValue: String(value ?? defaultValue ?? ""),
    rules: {
      validate(raw) {
        if (issue || selectionError) return issue ?? selectionError;
        const text = raw.trim();
        if (!text) return props.required ? "required-text" : true;
        const result = fields[name]?.safeParse(text);
        return result && !result.success ? result.error.issues[0].message : true;
      },
    },
  });
  // A contact selection or a change to the invoice number can fill other fields.
  const { setValue, trigger } = form;
  useEffect(() => {
    if (value !== undefined && String(value) !== field.value)
      setValue(name, String(value), { shouldValidate: fieldState.invalid || fieldState.isTouched });
  }, [name, value, field.value, fieldState.invalid, fieldState.isTouched, setValue]);
  const message = issue ?? fieldState.error?.message;
  // Selecting the exact name already typed or switching off supplier VAT can
  // satisfy a requirement without changing the displayed text.
  useEffect(() => {
    if ((message === "required-text" && !props.required) || (message && !isDiagnosticCode(message) && !selectionError))
      void trigger(name);
  }, [message, props.required, selectionError, trigger, name]);
  return (
    <ValidationField {...props} name={name} inputRef={field.ref} value={value ?? field.value}
      issue={isDiagnosticCode(message) ? message : undefined}
      error={props.error || !!message} helperText={message ?? props.helperText}
      onBlur={(event) => { field.onBlur(); onBlur?.(event); }}
      onChange={(event) => { field.onChange(event); onChange?.(event); }} />
  );
}
