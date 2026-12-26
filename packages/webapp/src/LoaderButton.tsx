import { Button, type ButtonProps } from "@mui/material";

export function LoaderButton({ loading, ...props }: ButtonProps & { loading: boolean }) {
  return <Button type="submit" variant="contained" {...props} aria-busy={loading} loading={loading} />;
}
