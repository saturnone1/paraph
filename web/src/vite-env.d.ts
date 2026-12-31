/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_LIG_ARTWORK?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
