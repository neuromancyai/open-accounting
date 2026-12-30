export function money(value: string) {
  const [whole, fraction = ""] = value.split(/[.,]/);
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0") + "," + fraction.padEnd(2, "0");
}
