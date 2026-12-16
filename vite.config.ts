import {defineConfig} from "vite"; import react from "@vitejs/plugin-react";
export default defineConfig({base:"./",publicDir:false,build:{outDir:"web-dist"},plugins:[react()]})