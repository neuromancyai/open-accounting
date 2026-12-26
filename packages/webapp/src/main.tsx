import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setupListeners } from "@reduxjs/toolkit/query";
import { Provider } from "react-redux";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { CacheProvider } from "@emotion/react";
import createCache from "@emotion/cache";
import { RouterProvider } from "react-router/dom";
import { createBrowserRouter } from "react-router";
import { NavigationContext } from "./navigation.js";
import { routes } from "./routes.js";
import { store } from "./state.js";
import { theme } from "./theme.js";

setupListeners(store.dispatch);
const router = createBrowserRouter(routes);
const nonce = document.querySelector<HTMLMetaElement>('meta[name="style-nonce"]')!.content;
const cache = createCache({ key: "oa", nonce, prepend: true });
createRoot(document.getElementById("app")!).render(
  <StrictMode>
    <Provider store={store}>
      <CacheProvider value={cache}>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <NavigationContext.Provider value={router.navigate}>
            <RouterProvider router={router} />
          </NavigationContext.Provider>
        </ThemeProvider>
      </CacheProvider>
    </Provider>
  </StrictMode>,
);
