import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rolldownOptions: {
      onwarn(warning, report) {
        // This is a client-only SPA. React Server Component boundaries do not apply.
        if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.message.includes("use client")) return;
        report(warning);
      },
      output: {
        codeSplitting: { groups: [
          { name: "material", test: /node_modules[\\/](@mui|@emotion)[\\/]/ },
          { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
        ] },
      },
    },
  },
});
