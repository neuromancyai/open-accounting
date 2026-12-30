import classic from "../themes/classic/template.json" with { type: "json" };
import modern from "../themes/modern/template.json" with { type: "json" };

export const layouts = ["classic", "modern"] as const;
export type InvoiceLayout = typeof layouts[number];
export const builtinThemes = layouts.map(id => ({ id, name: { classic, modern }[id].name }));
export const isBuiltin = (id: string): id is InvoiceLayout => layouts.some(layout => layout === id);
