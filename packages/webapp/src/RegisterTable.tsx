import type { ReactNode } from "react";
import { TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TableSortLabel, Typography } from "@mui/material";
import { CompactTable, RegisterFooter } from "./Agendas.styles.js";
import { tableHeaderBackground } from "./theme.js";

export type RegisterSort<K extends string> = { key: K; direction: "asc" | "desc" };
export type RegisterColumn<K extends string> = readonly [key: K, label: string, width: number | string, align?: "right"];
type RegisterSorting<K extends string> =
  | { sort: RegisterSort<K>; onSort: (sort: RegisterSort<K>) => void }
  | { sort?: never; onSort?: never };

export function RegisterTable<K extends string>({
  label, columns, minWidth = 980, actionWidth, sort, onSort, empty, children,
}: RegisterSorting<K> & {
  label: string;
  columns: readonly RegisterColumn<K>[];
  minWidth?: number;
  actionWidth?: number;
  empty?: string;
  children: ReactNode;
}) {
  return (
    <TableContainer sx={{ display: "flex", flexDirection: "column" }}>
      <CompactTable aria-label={label} sx={{ minWidth, flexShrink: 0 }}>
        <colgroup>
          {columns.map(([key, , width]) => <col key={key} style={{ width }} />)}
          {actionWidth && <col style={{ width: actionWidth }} />}
        </colgroup>
        <TableHead>
          <TableRow>
            {columns.map(([key, label, , align]) => {
              if (!sort || !onSort) return <TableCell key={key} align={align}>{label}</TableCell>;
              const active = sort.key === key;
              const direction = active ? sort.direction : "asc";
              return (
                <TableCell key={key} align={align} sortDirection={active && direction}>
                  <TableSortLabel
                    active={active}
                    direction={direction}
                    onClick={() => onSort({ key, direction: active && direction === "asc" ? "desc" : "asc" })}
                  >
                    {label}
                  </TableSortLabel>
                </TableCell>
              );
            })}
            {actionWidth && <TableCell className="row-actions" aria-label="Akce" />}
          </TableRow>
        </TableHead>
        <TableBody>{children}</TableBody>
      </CompactTable>
      {empty && (
        <Typography
          role="status"
          variant="body2"
          color="text.secondary"
          sx={{ flex: 1, minHeight: 64, display: "grid", placeItems: "center", position: "sticky", left: 0 }}
        >
          {empty}
        </Typography>
      )}
    </TableContainer>
  );
}

export function RegisterRow({ children, onOpen, "aria-label": label }: {
  children: ReactNode;
  onOpen: () => void;
  "aria-label"?: string;
}) {
  return (
    <TableRow
      hover
      tabIndex={0}
      aria-label={label}
      sx={{
        cursor: "pointer",
        "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -2 },
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && event.key === "Enter") onOpen();
      }}
      onClick={(event) => {
        const target = event.target as Element;
        // Dialog clicks can bubble through React portals to the row that opened them.
        if (!event.currentTarget.contains(target) || target.closest("button")) return;
        if (!event.ctrlKey && !event.metaKey) onOpen();
      }}
    >
      {children}
    </TableRow>
  );
}

const pageLabels = { first: "První stránka", previous: "Předchozí stránka", next: "Další stránka", last: "Poslední stránka" };
export function RegisterPagination({ count, total, page, rowsPerPage, onChange }: {
  count: number;
  total: number;
  page: number;
  rowsPerPage: number;
  onChange: (page: number, rowsPerPage: number) => void;
}) {
  return (
    <RegisterFooter sx={{ bgcolor: tableHeaderBackground }}>
      <TablePagination
        component="div"
        count={count}
        page={page}
        rowsPerPage={rowsPerPage}
        rowsPerPageOptions={[10, 25, 50, 100]}
        labelRowsPerPage="Řádků na stránku"
        labelDisplayedRows={({ from, to, count }) => (
          <>
            {from}–{to} z <b>{count}</b>
            {count !== total && ` · Celkem ${total}`}
          </>
        )}
        showFirstButton
        showLastButton
        getItemAriaLabel={(type) => pageLabels[type]}
        onPageChange={(_, next) => onChange(next, rowsPerPage)}
        onRowsPerPageChange={(e) => onChange(0, Number(e.target.value))}
      />
    </RegisterFooter>
  );
}
