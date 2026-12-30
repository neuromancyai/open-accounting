import type { Ref } from "react";
import { Button, IconButton } from "@mui/material";
import Add from "@mui/icons-material/AddRounded";
import Delete from "@mui/icons-material/DeleteOutlineRounded";
import People from "@mui/icons-material/PeopleOutlineRounded";
import { Controller, useFieldArray, type Control } from "react-hook-form";
import type { ContactInput } from "@open-accounting/ontology";
import { DetailTable, TableInput } from "./DetailTable.js";
import type { SectionHandle } from "./EvidenceSection.js";
import { validationText } from "./messages.js";

const inputs = [
  { name: "name", label: "Jméno", type: "text", maxLength: 160 },
  { name: "email", label: "E-mail", type: "email", maxLength: 254 },
  { name: "phone", label: "Telefon", type: "tel", maxLength: 50 },
] as const;

export function personText(person: NonNullable<ContactInput["people"]>[number]) {
  return [person.name, person.email, person.phone].filter(Boolean).join(" · ");
}

type Props = {
  control: Control<ContactInput>;
  sectionRef: Ref<SectionHandle>;
  disabled: boolean;
  readOnly: boolean;
};

export function ContactPeople({ control, sectionRef, disabled, readOnly }: Props) {
  const { fields, append, remove } = useFieldArray({ control, name: "people", keyName: "rowKey" });
  if (readOnly && !fields.length) return null;
  return (
    <DetailTable
      sectionRef={sectionRef}
      title="Kontaktní osoby"
      icon={<People />}
      count={fields.length}
      columns={inputs.map(({ label, name }) => label + (name === "name" && !readOnly ? " *" : ""))}
      actions={readOnly ? 0 : 1}
      footer={!readOnly && (
        <Button
          type="button"
          size="small"
          fullWidth
          startIcon={<Add />}
          disabled={disabled || fields.length >= 100}
          onClick={() => append({ id: crypto.randomUUID(), name: "", email: "", phone: "" })}
        >
          Přidat osobu
        </Button>
      )}
    >
      {fields.map(({ rowKey }, index) => (
        <tr key={rowKey}>
          {inputs.map(({ name, label, type, maxLength }) => (
            <td key={name} data-label={label}>
              <Controller
                control={control}
                name={`people.${index}.${name}`}
                render={({ field, fieldState, formState }) => (
                  <TableInput
                    {...field}
                    value={field.value ?? ""}
                    type={type}
                    maxLength={maxLength}
                    aria-label={label + " · kontaktní osoba " + (index + 1)}
                    required={name === "name"}
                    disabled={disabled || readOnly}
                    message={fieldState.isTouched || formState.isSubmitted ? validationText(fieldState.error?.message) : undefined}
                  />
                )}
              />
            </td>
          ))}
          {!readOnly && (
            <td className="action">
              <IconButton
                size="small"
                type="button"
                title="Odebrat osobu"
                aria-label={"Odebrat osobu " + (index + 1)}
                disabled={disabled}
                onClick={() => remove(index)}
              >
                <Delete fontSize="small" />
              </IconButton>
            </td>
          )}
        </tr>
      ))}
    </DetailTable>
  );
}
