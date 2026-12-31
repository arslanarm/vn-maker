import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { I18nProvider } from "./I18nProvider";
import "./styles.css";
import "./notABrowser.js";
import { initInputModality } from "./inputModality";
import { BreakHere } from "./broken/breakHere";
import { BrokenBoundary, CloseWarning, QuestionBoundary } from "./broken/Broken";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { watchWindow } from "./windowEvents";

initInputModality();
watchWindow();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <I18nProvider>
      <BrokenBoundary place="editor">
        <App />
      </BrokenBoundary>
      {/* Beside the editor: a broken one still asks about unsaved edits. */}
      <QuestionBoundary>
        <BreakHere place="question" />
        <ConfirmDialog />
      </QuestionBoundary>
      <CloseWarning />
    </I18nProvider>
  </React.StrictMode>,
);
