import { memo } from "react";
import { IconButton } from "@mui/material";
import { styled } from "@mui/material/styles";
import Close from "@mui/icons-material/CloseRounded";
import Document from "@mui/icons-material/DescriptionOutlined";
import Pdf from "@mui/icons-material/PictureAsPdfOutlined";
import Image from "@mui/icons-material/ImageOutlined";
import Sheet from "@mui/icons-material/TableChartOutlined";
import type { EvidenceState } from "@open-accounting/ontology";
import { docLabel } from "./EvidenceView.js";
import { border } from "./theme.js";

const decimal = new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: 1 });
export function fileSize(bytes: number) {
  if (bytes < 1000) return bytes + " B";
  return bytes < 1_000_000 ? decimal.format(bytes / 1000) + " kB" : decimal.format(bytes / 1_000_000) + " MB";
}

function extension(name: string) {
  return /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toUpperCase() ?? "";
}

export function AttachmentIcon({ name }: { name: string }) {
  const format = extension(name);
  if (format === "PDF") return <Pdf />;
  if (/^(JPE?G|PNG|HEIC|WEBP|GIF|TIFF?)$/.test(format)) return <Image />;
  if (/^(XLSX?|CSV|ODS)$/.test(format)) return <Sheet />;
  return <Document />;
}

function Attachment({
  name,
  size,
  detail,
  disabled,
  remove,
}: {
  name: string;
  size?: number;
  detail?: string;
  disabled: boolean;
  remove: () => void;
}) {
  const meta = [detail || extension(name), size !== undefined && fileSize(size)].filter(Boolean).join(" · ");
  // Keep the distinguishing document number and extension visible on long names.
  const suffix = name.length > 16 ? Array.from(name).slice(-8).join("") : "";
  return (
    <li>
      <span className="file-icon">
        <AttachmentIcon name={name} />
      </span>
      <div title={name}>
        <strong>
          <span>{name.slice(0, name.length - suffix.length)}</span>
          {suffix}
        </strong>
        <small>{meta}</small>
      </div>
      <IconButton
        type="button"
        size="small"
        disabled={disabled}
        onClick={remove}
        aria-label={"Odebrat přílohu " + name}
      >
        <Close fontSize="small" />
      </IconButton>
    </li>
  );
}

export const TaskAttachments = memo(function TaskAttachments({
  sources,
  files,
  evidence,
  disabled,
  removeSource,
  removeFile,
}: {
  sources: string[];
  files: File[];
  evidence?: EvidenceState;
  disabled: boolean;
  removeSource: (id: string) => void;
  removeFile: (index: number) => void;
}) {
  if (!sources.length && !files.length) return null;
  return (
    <Cards aria-label="Přílohy">
      {sources.map((id) => {
        const doc = evidence?.documents.find((d) => d.id === id);
        const file = doc?.files.length ? evidence?.artifacts.find((f) => f.id === doc.files[0]) : undefined;
        const label = doc && evidence ? docLabel(doc, evidence) : "Podklad · " + id.slice(0, 8);
        const count = doc?.files.length ?? 0;
        const detail =
          count > 1
            ? count + (count < 5 ? " soubory" : " souborů")
            : !file || file.name === label
              ? "Z podkladů"
              : label;
        return (
          <Attachment
            key={id}
            name={file?.name ?? label}
            size={count > 1 ? undefined : file?.size}
            detail={detail}
            disabled={disabled}
            remove={() => removeSource(id)}
          />
        );
      })}
      {files.map((file, index) => (
        <Attachment
          key={index}
          name={file.name}
          size={file.size}
          disabled={disabled}
          remove={() => removeFile(index)}
        />
      ))}
    </Cards>
  );
});

const Cards = styled("ul")({
  display: "flex",
  flexWrap: "wrap",
  gap: 10,
  margin: 0,
  padding: 0,
  listStyle: "none",
  maxHeight: 212,
  overflowY: "auto",
  "& li": {
    flex: "0 1 270px",
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "38px minmax(0,1fr) auto",
    alignItems: "center",
    gap: 10,
    background: "#f8f9fd",
    border,
    borderRadius: 11,
    padding: "10px 8px 10px 11px",
  },
  "& .file-icon": {
    display: "grid",
    placeItems: "center",
    height: 42,
    borderRadius: 8,
    background: "#eceaff",
    color: "#5549d6",
  },
  "& strong": {
    display: "flex",
    fontSize: 14,
    fontWeight: 600,
    overflow: "hidden",
    whiteSpace: "nowrap",
  },
  "& strong span": { overflow: "hidden", textOverflow: "ellipsis" },
  "&& small": { marginTop: 1, fontSize: 12 },
  "& button": { color: "#69748b" },
  "& button:hover, & button:focus-visible": { background: "#e9edf7", color: "#20293d" },
  "@container (max-width: 549px)": { "& li": { flexBasis: "100%" } },
});
