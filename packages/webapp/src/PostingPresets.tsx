import { useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { Alert, Button, DialogActions, DialogContent, DialogTitle, TableCell } from "@mui/material";
import { styled } from "@mui/material/styles";
import Add from "@mui/icons-material/Add";
import { useOutletContext } from "react-router";
import type { PostingPresetChange } from "@open-accounting/cloud";
import {
  postingPresetInputForChart, vatPostingPair, type PostingPresetInput, type PostingPair, type PostingPreset,
} from "@open-accounting/ontology";
import { Content, PageHeading, PageTitle } from "./layout.js";
import { LedgerAccountField } from "./LedgerAccountField.js";
import { LoaderButton } from "./LoaderButton.js";
import { errorText } from "./messages.js";
import { RegisterRow, RegisterTable } from "./RegisterTable.js";
import { DeleteCell, SettingsDialog, SettingsPanel } from "./SettingsRegister.js";
import { actions, api, useAppDispatch } from "./state.js";
import { ValidationField } from "./ValidationField.js";
import type { Context } from "./Workspace.js";

const columns = [
  ["name", "Předkontace", "auto"],
  ["base", "Základ", "21%"],
  ["standard", "DPH 21 %", "21%"],
  ["reduced", "DPH 12 %", "21%"],
] as const;
const rates = ["standard", "reduced"] as const;
const directions = { issued: "Vydané faktury", received: "Přijaté faktury" };
type DialogState = { original?: PostingPreset; deleting?: boolean };

function pairText({ debit, credit }: PostingPair) {
  return debit + " / " + credit;
}

export function PostingPresets() {
  const { workspace: { documents: { postingPresets = [], postingDefaults } } } = useOutletContext<Context>();
  const [dialog, open] = useState<DialogState>();
  return (
    <Content>
      <PageHeading>
        <PageTitle>Předkontace</PageTitle>
        <Button variant="contained" startIcon={<Add />} onClick={() => open({})}>Přidat předkontaci</Button>
      </PageHeading>
      <SettingsPanel variant="outlined">
        <RegisterTable label="Předkontace" columns={columns} minWidth={620} actionWidth={52}
          empty={postingPresets.length ? undefined : "Žádné předkontace"}>
          {postingPresets.map((preset) => (
            <RegisterRow key={preset.id} onOpen={() => open({ original: preset })} aria-label={"Upravit předkontaci " + preset.name}>
              <TableCell>
                <strong className="truncate" title={preset.name}>{preset.name}</strong>
                <small>{directions[preset.direction]}</small>
              </TableCell>
              <TableCell>{pairText(preset.base)}<small>MD / Dal</small></TableCell>
              {rates.map((rate) => {
                const pair = preset.vat?.[rate];
                return (
                  <TableCell key={rate}>
                    {pairText(pair ?? vatPostingPair(preset.base, preset.direction, rate, postingDefaults))}
                    <small>{pair ? "MD / Dal" : "Automaticky"}</small>
                  </TableCell>
                );
              })}
              <DeleteCell title="Odstranit předkontaci" item={preset.name} onClick={() => open({ original: preset, deleting: true })} />
            </RegisterRow>
          ))}
        </RegisterTable>
      </SettingsPanel>
      {dialog && <PresetDialog {...dialog} close={() => open(undefined)} />}
    </Content>
  );
}

const PairFields = styled("fieldset")(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 12,
  minWidth: 0,
  margin: 0,
  padding: 0,
  border: 0,
  "& .MuiAutocomplete-root": { minWidth: 0 },
  "@media(max-width: 500px)": { gridTemplateColumns: "minmax(0, 1fr)", rowGap: 6 },
  "& legend": { padding: "0 0 12px", fontWeight: 600 },
  "& small": { marginLeft: 8, fontWeight: 400, color: theme.palette.text.secondary },
}));

type PresetFields = Omit<PostingPresetInput, "vat"> & { vat: Record<typeof rates[number], PostingPair> };
type PairPath = "base" | `vat.${typeof rates[number]}`;
type AccountPath = `${PairPath}.${keyof PostingPair}`;

function optionalPair(pair: PostingPair) {
  return pair.debit.trim() || pair.credit.trim() ? pair : undefined;
}

const formInput = z.transform(({ name, direction, base, vat }: PresetFields): z.input<typeof PostingPresetInput> => {
  const standard = optionalPair(vat.standard);
  const reduced = optionalPair(vat.reduced);
  return { name, direction, base, vat: standard || reduced ? { standard, reduced } : undefined };
});

function PresetDialog({ original, deleting, close }: DialogState & { close: () => void }) {
  const { scope, workspace: { documents: { chartOfAccounts: accounts, postingDefaults } } } = useOutletContext<Context>();
  const schema = useMemo(() => formInput.pipe(postingPresetInputForChart(accounts, postingDefaults)), [accounts, postingDefaults]);
  const [update, { isLoading, error }] = api.useUpdatePostingPresetMutation();
  const dispatch = useAppDispatch();
  const { register, control, getFieldState, watch, formState, handleSubmit } = useForm<PresetFields, unknown, PostingPresetInput>({
    defaultValues: {
      name: original?.name ?? "",
      direction: original?.direction ?? "issued",
      base: original?.base ?? { debit: "", credit: "" },
      vat: {
        standard: original?.vat?.standard ?? { debit: "", credit: "" },
        reduced: original?.vat?.reduced ?? { debit: "", credit: "" },
      },
    },
    mode: "onTouched",
    resolver: zodResolver(schema),
  });
  const { isDirty, isSubmitted, errors } = formState;
  const { ref: nameRef, ...name } = register("name");
  const direction = watch("direction");
  const received = direction === "received";
  const base = watch("base");
  const { ref: directionRef, ...directionInput } = register("direction", {
    deps: touched([
      "base.debit", "base.credit", "vat.standard.debit", "vat.standard.credit", "vat.reduced.debit", "vat.reduced.credit",
    ]),
  });
  function touched(peers: AccountPath[]) {
    return peers.filter((peer) => isSubmitted || getFieldState(peer, formState).isTouched);
  }
  function account(path: AccountPath, label: string, peers: AccountPath[], fallback?: string) {
    return (
      <Controller control={control} name={path} rules={{ deps: touched(peers) }}
        render={({ field: { ref, ...input }, fieldState }) => (
          <LedgerAccountField {...input} inputRef={ref} accounts={accounts} label={label}
            fallback={fallback} issue={fieldState.error?.message} />
        )}
      />
    );
  }
  function fields(path: PairPath, label: string, fallback?: PostingPair) {
    const automatic = fallback && !optionalPair(watch(path)) ? fallback : undefined;
    return (
      <PairFields>
        <legend>{label}{automatic && <small>Automaticky</small>}</legend>
        {account(`${path}.debit`, !received ? "MD · Pohledávky" : fallback ? "MD · DPH" : "MD · Náklady",
          path === "base" && !received ? ["base.credit", "vat.standard.credit", "vat.reduced.credit"] : [`${path}.credit`],
          automatic?.debit)}
        {account(`${path}.credit`, received ? "Dal · Závazky" : fallback ? "Dal · DPH" : "Dal · Výnosy",
          path === "base" && received ? ["base.debit", "vat.standard.debit", "vat.reduced.debit"] : [`${path}.debit`],
          automatic?.credit)}
      </PairFields>
    );
  }
  async function save(change: PostingPresetChange) {
    if (isLoading) return;
    const result = await update({ scope, change });
    if (!result.data) return;
    dispatch(actions.notify(deleting ? "Předkontace byla odstraněna." : "Předkontace byla uložena."));
    close();
  }
  return (
    <SettingsDialog open maxWidth="sm" onClose={isLoading ? undefined : close} aria-labelledby="preset-title">
      <DialogTitle id="preset-title">
        {deleting ? "Odstranit předkontaci?" : original ? "Upravit předkontaci" : "Nová předkontace"}
      </DialogTitle>
      <DialogContent>
        <form id="posting-preset-form" noValidate onSubmit={deleting && original ? (event) => {
          event.preventDefault();
          void save({ type: "retire", id: original.id, revision: original.revision });
        } : handleSubmit((data) => save(original
          ? { type: "update", id: original.id, revision: original.revision, data }
          : { type: "create", data }))}>
          {deleting ? (
            <div>Odstraníte předkontaci „{original?.name}“. Zaúčtování uložených faktur zůstane beze změny.</div>
          ) : (
            <>
              <ValidationField {...name} inputRef={nameRef} label="Název předkontace" required autoFocus
                issue={errors.name?.message} slotProps={{ htmlInput: { maxLength: 100 } }} />
              <ValidationField {...directionInput} inputRef={directionRef} value={direction} select label="Směr" disabled={!!original}
                issue={errors.direction?.message} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
                {Object.entries(directions).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </ValidationField>
              {fields("base", "Základ")}
              {fields("vat.standard", "DPH 21 %", vatPostingPair(base, direction, "standard", postingDefaults))}
              {fields("vat.reduced", "DPH 12 %", vatPostingPair(base, direction, "reduced", postingDefaults))}
            </>
          )}
          {error && <Alert severity="error">{errorText(error)}</Alert>}
        </form>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={isLoading}>Zrušit</Button>
        <LoaderButton form="posting-preset-form" loading={isLoading} color={deleting ? "error" : "primary"}
          disabled={!deleting && !!original && !isDirty}>
          {deleting ? "Odstranit" : original ? "Uložit změny" : "Přidat"}
        </LoaderButton>
      </DialogActions>
    </SettingsDialog>
  );
}
