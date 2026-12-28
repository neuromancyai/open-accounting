import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import type { Task, TaskDecision, TaskOutcome } from "@open-accounting/cloud";
import { proposalLabel, proposalSize } from "./TaskTimeline.js";

type Props = {
  task: Task;
  root: string;
  outcome: TaskOutcome;
  busy: boolean;
  onClose: () => void;
  onConfirm: (decisions: TaskDecision[]) => void;
};

// A poll must never replace a proposal someone is currently deciding on.
export function TaskCompletion({ task, root, outcome, busy, onClose, onConfirm }: Props) {
  const [snapshot] = useState(task);
  const [selected, select] = useState<string[]>([]);
  const cancel = outcome === "cancelled";
  const [confirming, confirm] = useState(cancel);
  const stale = snapshot.revision !== task.revision;
  const proposals = snapshot.changes.filter((c) => c.phase !== "committed" && c.phase !== "discarded");
  const declined = proposals.length - selected.length;
  const decisions = proposals.map(({ id, revision }) => ({ id, revision, accept: selected.includes(id) }));
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={busy ? undefined : onClose} aria-labelledby="completion-title">
      <DialogTitle id="completion-title">
        {cancel ? "Uzavřít bez dokončení?" : confirming ? "Potvrdit dokončení úkolu?" : "Které návrhy přijmout?"}
      </DialogTitle>
      <DialogContent>
        <Typography sx={{ mb: 2, overflowWrap: "anywhere", fontWeight: 600 }}>{snapshot.title}</Typography>
        <Stack spacing={1}>
          {proposals.map((work, index) => {
            const accepted = decisions[index].accept;
            const label = proposalLabel(work);
            return (
              <Box
                key={work.id}
                sx={{
                  display: "flex",
                  gap: 1,
                  alignItems: "center",
                  p: 1.5,
                  border: "1px solid",
                  borderColor: accepted ? "#aaa4ef" : "#dde3f0",
                  borderRadius: 2,
                  bgcolor: accepted ? "#f8f7ff" : "white",
                }}
              >
                {!confirming && (
                  <Checkbox
                    disabled={busy || stale || !work.count}
                    checked={accepted}
                    onChange={(_, checked) =>
                      select(checked ? [...selected, work.id] : selected.filter((id) => id !== work.id))
                    }
                    slotProps={{ input: { "aria-label": "Přijmout " + label } }}
                  />
                )}
                <Box sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                  <Link
                    href={root + "/task/changes/" + work.id + "?revision=" + work.revision}
                    target="_blank"
                    rel="noopener"
                    underline="hover"
                    sx={{ fontWeight: 600, fontSize: 14 }}
                  >
                    {label}
                  </Link>
                  <Typography variant="body2" color="text.secondary">
                    {work.actor.name} · v{work.revision} · {work.count ? proposalSize(work) : "Prázdný návrh"}
                  </Typography>
                </Box>
                {confirming && (
                  <Typography variant="body2" color={accepted ? "success.main" : "error.main"} fontWeight={600}>
                    {accepted ? "Přijmout" : "Odmítnout"}
                  </Typography>
                )}
              </Box>
            );
          })}
          {stale ? (
            <Alert severity="warning">Úkol se mezitím změnil. Zavřete okno a znovu zkontrolujte aktuální návrhy.</Alert>
          ) : (
            <Alert severity={confirming && declined ? "warning" : "info"}>
              {confirming ? (
                <>
                  {cancel
                    ? "Všechny návrhy odmítnete."
                    : !selected.length
                      ? "Dokončíte úkol bez přijetí změn."
                      : "Přijaté změny se uloží společně s dokončením úkolu."}
                  {declined > 0 && " Odmítnuté návrhy zůstanou v historii bez provedení změn."}
                </>
              ) : (
                "Vyberte návrhy, které chcete provést. Nevybrané návrhy se po potvrzení odmítnou. Kliknutím na název otevřete náhled."
              )}
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: "wrap", gap: 1 }}>
        <Button onClick={onClose} disabled={busy}>
          Zrušit
        </Button>
        {confirming && !cancel && (
          <Button disabled={busy} onClick={() => confirm(false)}>
            Zpět
          </Button>
        )}
        {confirming ? (
          <Button
            variant="contained"
            color={selected.length ? "primary" : "error"}
            disabled={busy || stale}
            onClick={() => onConfirm(decisions)}
          >
            {cancel ? "Odmítnout vše a uzavřít" : selected.length ? "Potvrdit a dokončit" : "Odmítnout vše a dokončit"}
          </Button>
        ) : (
          <Button variant="contained" disabled={busy || stale} onClick={() => confirm(true)}>
            Zkontrolovat výběr
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
