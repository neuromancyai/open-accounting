import File from "@mui/icons-material/InsertDriveFileOutlined";
import Order from "@mui/icons-material/AssignmentOutlined";
import Confirmation from "@mui/icons-material/AssignmentTurnedInOutlined";
import Delivery from "@mui/icons-material/LocalShippingOutlined";
import Invoice from "@mui/icons-material/ReceiptLongOutlined";
import Advance from "@mui/icons-material/PendingActionsOutlined";
import AdvanceTax from "@mui/icons-material/PaymentsOutlined";
import FinalInvoice from "@mui/icons-material/CalculateOutlined";
import Correction from "@mui/icons-material/DriveFileRenameOutline";
import Receipt from "@mui/icons-material/ReceiptOutlined";
import Other from "@mui/icons-material/DescriptionOutlined";
import type { EvidenceKind } from "@open-accounting/ontology";

export const documentIcons = {
  unknown: File,
  order: Order,
  "order-confirmation": Confirmation,
  "delivery-note": Delivery,
  invoice: Invoice,
  advance: Advance,
  "advance-tax": AdvanceTax,
  final: FinalInvoice,
  correction: Correction,
  receipt: Receipt,
  other: Other,
} satisfies Record<EvidenceKind, typeof File>;
