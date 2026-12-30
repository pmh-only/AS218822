import { defineConfig } from "astro/config";
import react from "@astrojs/react";

export default defineConfig({
  site: "https://bgp.pmh.codes",
  integrations: [react()],
  output: "static",
});
