import { Checkbox, Dialog, FormControlLabel, IconButton, TableCell, Tooltip } from "@mui/material";
import { styled } from "@mui/material/styles";
import Delete from "@mui/icons-material/DeleteOutlineRounded";
import Star from "@mui/icons-material/StarRounded";
import StarOutline from "@mui/icons-material/StarBorderRounded";
import { RegisterPanel } from "./Agendas.styles.js";
import { border, theme } from "./theme.js";

export const SettingsPanel = styled(RegisterPanel)({
  containerType: "inline-size",
  "&&, && > .MuiTableContainer-root": { flex: "0 1 auto" },
  "& tbody td:not(.empty)": { height: 70, paddingBlock: 9 },
  "& tbody tr:last-child td": { borderBottom: 0 },
  "& strong": { fontWeight: 600 },
  "& small": { display: "block", marginTop: 4, fontSize: 12, color: theme.palette.text.secondary },
  "& .MuiChip-root": { height: 23, fontSize: 12, fontWeight: 500, backgroundColor: "#f0efff", color: "#5146af" },
  "& .MuiChip-label": { paddingInline: 7 },
});

export function DeleteCell({ title, item, onClick }: { title: string; item: string; onClick: () => void }) {
  return (
    <TableCell className="row-actions">
      <Tooltip title={title} arrow>
        <IconButton size="small" aria-label={title + " " + item} sx={{ "&:hover": { color: "error.main" } }}
          onClick={onClick}>
          <Delete fontSize="small" />
        </IconButton>
      </Tooltip>
    </TableCell>
  );
}

export const SettingsDialog = styled(Dialog)({
  "& .MuiDialog-paper": { borderRadius: 16 },
  "& .MuiDialogTitle-root": { fontSize: 19, fontWeight: 650 },
  "& form": { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6, paddingTop: 8, fontSize: 14 },
  "& .MuiFormHelperText-root": { paddingBottom: 4 },
  "& .MuiFormControlLabel-label": { fontSize: 14 },
  "& .MuiFormControlLabel-root": { justifySelf: "start", margin: "0 0 0 -7px" },
  "& .MuiFormControlLabel-root .MuiCheckbox-root": { padding: 7, "&:hover": { color: theme.palette.primary.main } },
  "& .MuiDialogActions-root": { borderTop: border, padding: "14px 24px" },
  "@media(max-width: 540px)": {
    "& .MuiDialogTitle-root, & .MuiDialogContent-root, & .MuiDialogActions-root": { paddingInline: 16 },
  },
});

export function DefaultCheckbox({ label, checked, onChange, disabled }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <FormControlLabel label={label} disabled={disabled} control={
      <Checkbox icon={<StarOutline />} checkedIcon={<Star />} checked={checked} onChange={(_, value) => onChange(value)} />
    } />
  );
}
