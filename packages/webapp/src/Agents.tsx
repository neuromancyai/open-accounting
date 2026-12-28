import { useState, type FormEvent } from "react";
import { useOutletContext } from "react-router";
import {
  Alert,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
} from "@mui/material";
import { api } from "./state.js";
import type { Context } from "./Workspace.js";
import { errorText } from "./messages.js";
export function Agents() {
  const { scope } = useOutletContext<Context>();
  const { currentData: agents, error } = api.useAgentsQuery(scope);
  const [policy, { isLoading, error: failure, reset }] = api.useAgentPolicyMutation();
  const [token, reveal] = useState("");
  const [pending, confirm] = useState<{ id: string; name: string } | null>(null);
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const { data } = await policy({ scope, data: { type: "create", name: String(new FormData(form).get("name")) } });
    if (data?.token) {
      reveal(data.token);
      reset();
      form.reset();
    }
  }
  return (
    <Stack spacing={2} sx={{ p: 2, maxWidth: 850 }}>
      <Typography variant="h6">Agenti</Typography>
      <Typography variant="body2">
        Agent může číst všechny úkoly a podklady tohoto subjektu včetně originálů, komentovat úkoly a navrhovat změny.
        Každý návrh musí před uložením změn schválit člověk.
      </Typography>
      <Stack component="form" onSubmit={create} direction={{ xs: "column", sm: "row" }} gap={1}>
        <TextField label="Název agenta" name="name" required slotProps={{ htmlInput: { maxLength: 80 } }} />
        <Button type="submit" variant="contained" disabled={isLoading}>
          Vytvořit přístup
        </Button>
      </Stack>
      {(error || failure) && <Alert severity="error">{errorText(error || failure)}</Alert>}
      {token && (
        <Alert severity="warning" onClose={() => reveal("")}>
          Uložte přístupový klíč. Zobrazí se pouze jednou.
          <TextField
            fullWidth
            sx={{ my: 1 }}
            label="Přístupový klíč"
            value={token}
            slotProps={{ input: { readOnly: true } }}
            onFocus={(e) => e.target.select()}
          />
        </Alert>
      )}
      {agents?.map((agent) => (
        <Paper variant="outlined" key={agent.id} sx={{ p: 2 }}>
          <strong>{agent.name}</strong>
          {agent.active ? (
            <Stack direction={{ xs: "column", sm: "row" }} alignItems="start" justifyContent="space-between">
              <Button color="error" disabled={isLoading} onClick={() => confirm({ id: agent.id, name: agent.name })}>
                Odebrat přístup
              </Button>
            </Stack>
          ) : (
            <Typography variant="body2">Přístup odebrán</Typography>
          )}
        </Paper>
      ))}
      <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
        API · {location.origin}/api/companies/{scope.company}/agent
      </Typography>
      <Dialog open={!!pending} onClose={() => confirm(null)}>
        <DialogTitle>{pending?.name}</DialogTitle>
        <DialogContent>Přístupový klíč přestane fungovat. Historie změn zůstane zachovaná.</DialogContent>
        <DialogActions>
          <Button onClick={() => confirm(null)}>Zrušit</Button>
          <Button
            color="error"
            onClick={async () => {
              if (!pending) return;
              const result = await policy({
                scope,
                data: { type: "revoke", id: pending.id },
              });
              if (result.data) {
                reveal("");
                confirm(null);
              }
            }}
            disabled={isLoading}
          >
            Odebrat přístup
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
