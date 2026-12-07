/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "extension" for the Chrome Web Store build; unset for the default build. */
  readonly VITE_TARGET?: "extension";
}
