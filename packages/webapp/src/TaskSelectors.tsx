import { memo, useId, useMemo, useState } from "react";
import { ButtonBase, Menu, MenuItem } from "@mui/material";
import { styled } from "@mui/material/styles";
import Person from "@mui/icons-material/PersonOutlineRounded";
import Group from "@mui/icons-material/PeopleOutlineRounded";
import Checked from "@mui/icons-material/CheckBoxRounded";
import Unchecked from "@mui/icons-material/CheckBoxOutlineBlankRounded";
import Bot from "@mui/icons-material/SmartToyOutlined";
import Expand from "@mui/icons-material/KeyboardArrowDownRounded";
import type { Actor, TaskProgress } from "@open-accounting/cloud";
import { api, type Scope } from "./state.js";
import { taskStates } from "./TaskTable.js";
import { border, theme } from "./theme.js";

type Props = {
  scope: Scope;
  disabled: boolean;
  status: TaskProgress | "review";
  assignees: Actor[] | string[];
  onStatus: (value: TaskProgress) => void;
  onAssignees: (users: string[]) => void;
};

export const TaskSelectors = memo(function TaskSelectors({
  scope,
  disabled,
  status,
  assignees,
  onStatus,
  onAssignees,
}: Props) {
  const menuId = useId();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const close = () => setAnchor(null);
  const { currentData: members, isError } = api.useTaskMembersQuery(scope, { refetchOnMountOrArgChange: true });
  const options = useMemo(() => {
    const sorted = members?.slice().sort((a, b) => a.name.localeCompare(b.name, "cs"));
    return new Map(sorted?.map(({ id, name }) => [id, name] as const));
  }, [members]);
  const { icon: StatusIcon, color } = taskStates[status];
  const selected = new Set<string>();
  const names: string[] = [];
  const agents: Actor[] = [];
  for (const actor of assignees) {
    if (typeof actor !== "string" && actor.type !== "user") {
      agents.push(actor);
      names.push("Agent · " + actor.name);
    } else {
      const id = typeof actor === "string" ? actor : actor.id;
      selected.add(id);
      names.push(options.get(id) ?? (typeof actor === "string" ? "Nedostupný uživatel" : actor.name));
    }
  }
  const PeopleIcon = names.length > 1 ? Group : agents.length ? Bot : Person;
  const placeholder = members ? "Bez řešitele" : isError ? "Nelze načíst řešitele" : "Načítám…";
  const summary = names.length ? names.join(", ") : placeholder;
  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onAssignees([...next]);
  }
  return (
    <Fields className="task-fields">
      <label>
        <span>Stav</span>
        <span className="choice">
          <StatusIcon style={{ color }} />
          <select
            name="taskStatus"
            aria-label="Stav úkolu"
            disabled={disabled || status === "review"}
            value={status}
            onChange={(e) => {
              const value = e.target.value;
              if (value === "open" || value === "working") onStatus(value);
            }}
          >
            <option value="open">{taskStates.open.label}</option>
            <option value="working">{taskStates.working.label}</option>
            {status === "review" && <option value="review">{taskStates.review.label}</option>}
          </select>
          <Expand />
        </span>
      </label>
      <label>
        <span>Řešitelé</span>
        <ButtonBase
          type="button"
          name="taskAssignees"
          className="picker"
          title={summary}
          aria-label={`Řešitelé úkolu: ${summary}`}
          aria-haspopup="menu"
          aria-expanded={!!anchor}
          aria-controls={anchor ? menuId : undefined}
          disabled={disabled || !members}
          onClick={(event) => setAnchor(event.currentTarget)}
        >
          <PeopleIcon />
          <span className="name">{names[0] ?? placeholder}</span>
          {names.length > 1 && <span className="count">+{names.length - 1}</span>}
          <Expand />
        </ButtonBase>
      </label>
      <PeopleMenu
        open={!!anchor}
        anchorEl={anchor}
        onClose={close}
        variant="menu"
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ list: { id: menuId, "aria-label": "Řešitelé úkolu" } }}
      >
        {Array.from(options, ([id, name]) => (
          <MenuItem
            key={id}
            role="menuitemcheckbox"
            aria-checked={selected.has(id)}
            disabled={disabled}
            onClick={() => toggle(id)}
          >
            {selected.has(id) ? <Checked /> : <Unchecked />}
            {name}
          </MenuItem>
        ))}
        {agents.map((agent) => (
          <MenuItem key={agent.id} className="agent" disabled>
            <Bot /> Agent · {agent.name}
          </MenuItem>
        ))}
        <MenuItem className="clear" disabled={disabled || !selected.size} onClick={() => onAssignees([])}>
          Zrušit výběr
        </MenuItem>
        <MenuItem className="done" onClick={close}>
          Hotovo
        </MenuItem>
      </PeopleMenu>
    </Fields>
  );
});

const Fields = styled("div")({
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr)",
  gap: 14,
  minWidth: 0,
  "& label": { minWidth: 0 },
  "& label > span:first-child": { display: "block", fontSize: 13, fontWeight: 600, marginBottom: 5 },
  "& .choice": { position: "relative", display: "flex", alignItems: "center" },
  "& svg": { fontSize: 18, color: "#62708d", pointerEvents: "none" },
  "& .choice svg": { position: "absolute", left: 10 },
  "& .choice svg:last-child": { left: "auto", right: 7 },
  "& select, & .picker": {
    appearance: "none",
    border,
    borderRadius: 8,
    background: "white",
    width: "100%",
    height: 38,
    minWidth: 0,
    padding: "0 28px 0 34px",
    font: "inherit",
    fontSize: 14,
    fontWeight: 500,
    color: "#35425e",
    textOverflow: "ellipsis",
    cursor: "pointer",
  },
  "& .picker": { gap: 6, paddingInline: "10px 7px", textAlign: "left" },
  ".controls & .picker": { fontSize: 13, height: 36 },
  "& .name": { flex: 1, whiteSpace: "nowrap", textOverflow: "ellipsis", overflow: "hidden" },
  "& .count": { padding: "2px 6px", borderRadius: 12, fontSize: 12, background: "#ebe9ff", color: "#5146c6" },
  "& :is(select,.picker):enabled:hover": { background: "#f8f9ff", borderColor: "#aca7ed" },
  "& :is(select,.picker):focus-visible": { outline: "2px solid #5549d6", outlineOffset: 1 },
  "& :is(select,.picker):disabled": { cursor: "default", background: "#f8f9fc" },
});

const PeopleMenu = styled(Menu)({
  "& .MuiMenu-paper": {
    width: 280,
    maxHeight: "min(360px, calc(100dvh - 32px))",
    border,
    borderRadius: 12,
    boxShadow: "0 8px 26px #1922371a",
  },
  "& .MuiMenu-list": { display: "grid", gridTemplateColumns: "1fr auto", gap: 3, padding: 6 },
  "& .MuiMenuItem-root": {
    minHeight: 40,
    padding: "8px 10px",
    gap: 10,
    fontSize: 14,
    borderRadius: 8,
    whiteSpace: "normal",
    overflowWrap: "anywhere",
  },
  '& [role="menuitemcheckbox"], & .agent': { gridColumn: "1/-1" },
  "& svg": { fontSize: 20, color: theme.palette.text.secondary },
  '& [aria-checked="true"]': { color: "#493ec2", background: "#f0efff", fontWeight: 600 },
  '& [aria-checked="true"] svg': { color: theme.palette.primary.main },
  "& .MuiMenuItem-root.Mui-focusVisible": { outline: "2px solid #5549d6", outlineOffset: -2 },
  "& .clear, & .done": { fontSize: 13, marginTop: 4, color: theme.palette.text.secondary },
  "& .done": { color: theme.palette.primary.main, fontWeight: 650 },
});
