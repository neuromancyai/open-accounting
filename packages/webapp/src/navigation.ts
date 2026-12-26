import { createContext, useContext } from "react";
import { useLocation, type NavigateFunction } from "react-router";

// Absolute links and history steps need no current route. Share the router's stable
// function so a location change does not subscribe the session or every table row.
export const NavigationContext = createContext<NavigateFunction | null>(null);
export const useAbsoluteNavigate = () => useContext(NavigationContext)!;

// A direct link has no in-app background entry. Closing it must stay in the app.
export function useCloseOverlay(fallback: string) {
  const navigate = useAbsoluteNavigate();
  const { state } = useLocation();
  return () => (state?.overlay ? navigate(-1) : navigate(fallback, { replace: true }));
}
