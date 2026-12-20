import "./i18n/initializeI18n";
import { DOM_REPLAY_ROOT_ID, domReplayRequest } from "@t3tools/shared/filePreview";
import { T } from "gt-react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./index.css";
import DomReplaySurface from "./components/media/DomReplaySurface";
import { I18nProvider } from "./i18n/I18nProvider";
import { startI18n, whenLocaleReady } from "./i18n/runtime";

const url = domReplayRequest(new URL(location.href));
const root = document.getElementById(DOM_REPLAY_ROOT_ID);
if (root) {
  // A player is dark in every theme, and loading the theme module applied the system's.
  document.documentElement.classList.add("dark");
  startI18n();
  void whenLocaleReady().then(() =>
    createRoot(root).render(
      <I18nProvider>
        <main className="flex h-dvh flex-col bg-black p-3 text-foreground">
          {url ? (
            <DomReplaySurface url={url} fill />
          ) : (
            <p className="text-sm">
              <T>The file is unavailable.</T>
            </p>
          )}
        </main>
      </I18nProvider>,
    ),
  );
}
